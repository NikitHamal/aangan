//! The window: size, mouse, touch, keys, files and the clipboard. Everything inside it is in `app.rs`.
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() { eprintln!("Aangan is a Windows program. On this system the tests use it without a window: cargo test"); }
#[cfg(windows)]
fn main() { window::run() }

#[cfg(windows)]
mod window {
    use aangan::{app::{App, Shell}, ui::{canvas::Canvas, event, Cursor, Event, Key, Mods}};
    use std::{cell::RefCell, env, ffi::{c_void, OsString}, mem::{size_of, transmute, zeroed}, os::windows::ffi::{OsStrExt, OsStringExt}, path::PathBuf, ptr::{null, null_mut}, rc::Rc, sync::{atomic::{AtomicIsize, Ordering::Relaxed}, Arc}, time::Instant};
    use windows_sys::{core::GUID, Win32::{Foundation::*, Graphics::Gdi::*, System::{Com::*, DataExchange::*, LibraryLoader::*, Memory::*, Registry::*, Threading::*}, UI::{Controls::Dialogs::*, Input::{Ime::*, KeyboardAndMouse::*}, Shell::*, WindowsAndMessaging::*}}};

    static WINDOW: AtomicIsize = AtomicIsize::new(0);
    const WAKE: u32 = WM_APP;
    const BALLOON: u32 = WM_APP + 1;
    const RESIZING: usize = 1;

    struct Win { app: App, c: Canvas, scale: f32, start: Instant, high: u16, leaving: bool, woken: bool, menu: bool, dir: PathBuf }
    thread_local! { static WIN: RefCell<Option<Win>> = const { RefCell::new(None) } }
    /// Does something with the app, unless the app itself is what asked for this message.
    fn with<T>(f: impl FnOnce(&mut Win) -> T) -> Option<T> { WIN.with(|w| w.try_borrow_mut().ok().and_then(|mut w| w.as_mut().map(f))) }

    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }
    fn path(s: &[u16]) -> PathBuf { PathBuf::from(OsString::from_wide(&s[..s.iter().position(|c| *c == 0).unwrap_or(s.len())])) }
    /// A function that only newer Windows has.
    unsafe fn newer(dll: &str, name: &[u8]) -> Option<unsafe extern "system" fn() -> isize> { aangan::dll::proc(dll, name) }

    struct Desk;
    impl Shell for Desk {
        fn open_link(&self, url: &str) { if url.starts_with("https://") || url.starts_with("http://") { unsafe { ShellExecuteW(0, wide("open").as_ptr(), wide(url).as_ptr(), null(), null(), SW_SHOWNORMAL); } } }
        fn pick(&self, photo: bool) -> Vec<PathBuf> { dialog(if photo { "*.jpg;*.jpeg;*.png;*.webp" } else { "*.pdf;*.jpg;*.jpeg;*.png;*.webp;*.txt;*.md;*.html;*.htm" }, "", false) }
        fn save_as(&self, name: &str) -> Option<PathBuf> { dialog(&format!("*.{}", name.rsplit('.').next().unwrap_or("txt")), name, true).pop() }
        /// A balloon beside the clock, when the window is not the one in front.
        fn notify(&self, s: &str) {
            unsafe {
                let hwnd = WINDOW.load(Relaxed);
                if GetForegroundWindow() == hwnd { return }
                let mut n = beside(hwnd);
                n.uFlags = NIF_ICON | NIF_TIP | NIF_INFO | NIF_MESSAGE;
                n.uCallbackMessage = BALLOON; n.hIcon = LoadIconW(GetModuleHandleW(null()), 1 as *const u16);
                n.szTip = fixed("Aangan"); n.szInfoTitle = fixed("Aangan"); n.szInfo = fixed(s);
                n.dwInfoFlags = NIIF_USER;
                Shell_NotifyIconW(NIM_DELETE, &n);
                Shell_NotifyIconW(NIM_ADD, &n);
            }
        }
    }
    fn fixed<const N: usize>(s: &str) -> [u16; N] { let mut to = [0; N]; for (d, c) in to[..N - 1].iter_mut().zip(s.encode_utf16()) { *d = c } to }
    unsafe fn beside(hwnd: HWND) -> NOTIFYICONDATAW { let mut n: NOTIFYICONDATAW = zeroed(); n.cbSize = size_of::<NOTIFYICONDATAW>() as u32; n.hWnd = hwnd; n.uID = 1; n }

    /// Puts Aangan in the Start menu under its name, so that it can be searched for. Once for each place that the program is kept
    /// in: a shortcut that was deleted stays deleted.
    unsafe fn start_menu(dir: &std::path::Path) -> Option<()> {
        type P = *mut c_void;
        unsafe fn at(p: P, n: usize) -> *const c_void { *(*(p as *const *const *const c_void)).add(n) }
        let me = env::current_exe().ok()?;
        let (note, now) = (dir.join("start-menu"), me.to_string_lossy().into_owned());
        if std::fs::read_to_string(&note).is_ok_and(|s| s == now) { return Some(()) }
        let link = PathBuf::from(env::var_os("APPDATA")?).join("Microsoft\\Windows\\Start Menu\\Programs\\Aangan.lnk");
        const LINK: GUID = GUID { data1: 0x21401, data2: 0, data3: 0, data4: [0xC0, 0, 0, 0, 0, 0, 0, 0x46] };
        const SHELL_LINK: GUID = GUID { data1: 0x214F9, data2: 0, data3: 0, data4: [0xC0, 0, 0, 0, 0, 0, 0, 0x46] };
        const FILE: GUID = GUID { data1: 0x10B, data2: 0, data3: 0, data4: [0xC0, 0, 0, 0, 0, 0, 0, 0x46] };
        CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32);
        let (mut p, mut f): (P, P) = (null_mut(), null_mut());
        if CoCreateInstance(&LINK, null_mut(), CLSCTX_INPROC_SERVER, &SHELL_LINK, &mut p) < 0 || p.is_null() { return None }
        let text: unsafe extern "system" fn(P, *const u16) -> i32 = transmute(at(p, 20)); // SetPath
        let mut ok = text(p, wide(&now).as_ptr()) >= 0;
        let ask: unsafe extern "system" fn(P, *const GUID, *mut P) -> i32 = transmute(at(p, 0));
        if ok && ask(p, &FILE, &mut f) >= 0 {
            let save: unsafe extern "system" fn(P, *const u16, i32) -> i32 = transmute(at(f, 6));
            ok = save(f, wide(&link.to_string_lossy()).as_ptr(), 1) >= 0;
            let free: unsafe extern "system" fn(P) -> u32 = transmute(at(f, 2)); free(f);
        } else { ok = false }
        let free: unsafe extern "system" fn(P) -> u32 = transmute(at(p, 2)); free(p);
        if ok { let _ = std::fs::write(note, now); }
        Some(())
    }
    fn dialog(kinds: &str, name: &str, save: bool) -> Vec<PathBuf> {
        let filter = wide(&format!("{kinds}\0{kinds}\0"));
        let mut file = vec![0u16; 1 << 15];
        for (d, s) in file.iter_mut().take(200).zip(name.encode_utf16()) { *d = s }
        let ext = wide(if save { name.rsplit('.').next().unwrap_or("txt") } else { "txt" });
        unsafe {
            let mut o: OPENFILENAMEW = zeroed();
            o.lStructSize = size_of::<OPENFILENAMEW>() as u32; o.hwndOwner = WINDOW.load(Relaxed);
            o.lpstrFilter = filter.as_ptr(); o.lpstrFile = file.as_mut_ptr(); o.nMaxFile = file.len() as u32; o.lpstrDefExt = ext.as_ptr();
            o.Flags = OFN_NOCHANGEDIR | OFN_EXPLORER | OFN_PATHMUSTEXIST | if save { OFN_OVERWRITEPROMPT } else { OFN_FILEMUSTEXIST | OFN_ALLOWMULTISELECT };
            let ok = if save { GetSaveFileNameW(&mut o) } else { GetOpenFileNameW(&mut o) };
            if ok == 0 { return vec![] }
            // One file is a whole path. Several are the folder, and then their names.
            let mut all: Vec<PathBuf> = file.split(|c| *c == 0).take_while(|s| !s.is_empty()).map(path).collect();
            if save || all.len() < 2 { all.truncate(1); return all }
            let folder = all.remove(0);
            all.into_iter().map(|f| folder.join(f)).collect()
        }
    }

    fn clip_get() -> Option<String> {
        unsafe {
            if OpenClipboard(WINDOW.load(Relaxed)) == 0 { return None }
            let h = GetClipboardData(13); // Unicode text
            let p = if h == 0 { null() } else { GlobalLock(h as *mut c_void) as *const u16 };
            let s = (!p.is_null()).then(|| { let most = GlobalSize(h as *mut c_void) / 2; let all = std::slice::from_raw_parts(p, most); let s = String::from_utf16_lossy(&all[..all.iter().position(|c| *c == 0).unwrap_or(most)]); GlobalUnlock(h as *mut c_void); s });
            CloseClipboard();
            s
        }
    }
    fn clip_set(s: &str) {
        let w = wide(&s.replace('\n', "\r\n"));
        unsafe {
            if OpenClipboard(WINDOW.load(Relaxed)) == 0 { return }
            EmptyClipboard();
            let h = GlobalAlloc(GMEM_MOVEABLE, w.len() * 2);
            if !h.is_null() { let p = GlobalLock(h) as *mut u16; std::ptr::copy_nonoverlapping(w.as_ptr(), p, w.len()); GlobalUnlock(h); if SetClipboardData(13, h as isize) == 0 { GlobalFree(h); } }
            CloseClipboard();
        }
    }

    fn night() -> bool {
        let (mut v, mut n) = (1u32, 4u32);
        unsafe { RegGetValueW(HKEY_CURRENT_USER, wide("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize").as_ptr(), wide("AppsUseLightTheme").as_ptr(), RRF_RT_REG_DWORD, null_mut(), &mut v as *mut u32 as *mut c_void, &mut n) == 0 && v == 0 }
    }
    fn still() -> bool { let mut on = 1i32; unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &mut on as *mut i32 as *mut c_void, 0) != 0 && on == 0 } }
    fn dpi(hwnd: HWND) -> f32 {
        unsafe {
            if let Some(f) = newer("user32.dll", b"GetDpiForWindow\0") { let f: unsafe extern "system" fn(HWND) -> u32 = transmute(f); let d = f(hwnd); if d > 0 { return d as f32 / 96.0 } }
            let dc = GetDC(hwnd); let d = GetDeviceCaps(dc, LOGPIXELSX as i32); ReleaseDC(hwnd, dc); d as f32 / 96.0
        }
    }
    fn title_bar(hwnd: HWND, dark: bool) { unsafe { if let Some(f) = newer("dwmapi.dll", b"DwmSetWindowAttribute\0") { let f: unsafe extern "system" fn(HWND, u32, *const c_void, u32) -> i32 = transmute(f); let v = i32::from(dark); f(hwnd, 20, &v as *const i32 as *const c_void, 4); } } }

    fn size(hwnd: HWND) -> (usize, usize) {
        let mut r: RECT = unsafe { zeroed() };
        unsafe { GetClientRect(hwnd, &mut r); }
        (r.right.max(1) as usize, r.bottom.max(1) as usize)
    }
    fn cursor(c: Cursor) {
        unsafe { SetCursor(LoadCursorW(0, match c { Cursor::Arrow => IDC_ARROW, Cursor::Hand => IDC_HAND, Cursor::Text => IDC_IBEAM })); }
    }

    impl Win {
        fn now(&self) -> f64 { self.start.elapsed().as_secs_f64() * 1000.0 + 1.0 }
        fn render(&mut self, hwnd: HWND) {
            let (w, h) = size(hwnd);
            if (w, h) != (self.c.w, self.c.h) { self.c = Canvas::new(w, h) }
            let dark = self.app.ui.dark;
            let now = self.now();
            self.app.work(now);
            self.app.frame(&mut self.c, self.scale, now);
            if self.app.ui.dark != dark { title_bar(hwnd, self.app.ui.dark) }
        }
        fn present(&self, hwnd: HWND) {
            unsafe { let dc = GetDC(hwnd); self.show(dc); ReleaseDC(hwnd, dc); }
        }
        unsafe fn show(&self, dc: HDC) {
            let mut b: BITMAPINFO = zeroed();
            b.bmiHeader = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: self.c.w as i32, biHeight: -(self.c.h as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB, ..zeroed() };
            SetDIBitsToDevice(dc, 0, 0, self.c.w as u32, self.c.h as u32, 0, 0, 0, self.c.h as u32, self.c.px.as_ptr() as *const c_void, &b, DIB_RGB_COLORS);
        }
        fn on(&mut self, e: Event) { self.app.ui.now = self.now(); event(&mut self.app, e); }
    }
    fn send(e: Event) { with(|w| w.on(e)); }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        let at = || { let k = with(|w| w.scale).unwrap_or(1.0); ((lp as i16) as f32 / k, ((lp >> 16) as i16) as f32 / k) };
        match msg {
            WM_PAINT => {
                let mut p: PAINTSTRUCT = zeroed();
                let dc = BeginPaint(hwnd, &mut p);
                let (cw, ch) = size(hwnd);
                with(|w| { if (cw, ch) != (w.c.w, w.c.h) || w.app.ui.live { w.render(hwnd) } w.show(dc); });
                EndPaint(hwnd, &p);
                return 0;
            }
            WM_ERASEBKGND => return 1,
            WM_SIZE => { if wp == SIZE_MINIMIZED as usize { with(|w| w.app.hidden(true)); } else { with(|w| w.app.hidden(false)); InvalidateRect(hwnd, null(), 0); UpdateWindow(hwnd); } return 0 }
            // While the edge is dragged Windows runs its own loop, so a timer keeps the pictures moving
            WM_ENTERSIZEMOVE => { with(|w| w.app.ui.pics.hold = true); SetTimer(hwnd, RESIZING, 16, None); return 0 }
            WM_EXITSIZEMOVE => { with(|w| { w.app.ui.pics.hold = false; w.app.ui.live = true }); KillTimer(hwnd, RESIZING); return 0 }
            WM_TIMER => { if with(|w| w.app.ui.live).unwrap_or(false) { InvalidateRect(hwnd, null(), 0); } return 0 }
            WM_GETMINMAXINFO => { let k = dpi(hwnd); let m = &mut *(lp as *mut MINMAXINFO); m.ptMinTrackSize = POINT { x: (360.0 * k) as i32, y: (560.0 * k) as i32 }; return 0 }
            0x02E0 => { // WM_DPICHANGED
                with(|w| { w.scale = (wp & 0xFFFF) as f32 / 96.0; w.app.ui.live = true });
                let r = &*(lp as *const RECT);
                SetWindowPos(hwnd, 0, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
                return 0;
            }
            WM_SETTINGCHANGE => { with(|w| { w.app.night = night(); w.app.calm_here = still(); w.app.ui.still = w.app.calm_here || w.app.state.calm; w.app.ui.live = true }); }
            WM_MOUSEMOVE => {
                let (x, y) = at();
                if with(|w| !std::mem::replace(&mut w.leaving, true)).unwrap_or(false) { TrackMouseEvent(&mut TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: hwnd, dwHoverTime: 0 }); }
                if let Some(c) = with(|w| { let old = w.app.ui.cursor; w.on(Event::Move(x, y)); (w.app.ui.cursor != old).then_some(w.app.ui.cursor) }).flatten() { cursor(c); }
                return 0;
            }
            0x02A3 => { with(|w| w.leaving = false); send(Event::Leave); return 0 } // WM_MOUSELEAVE
            WM_LBUTTONDOWN => { let (x, y) = at(); SetCapture(hwnd); let touch = GetMessageExtraInfo() & 0xFFFF_FF00u32 as isize == 0xFF51_5700u32 as isize; send(Event::Down(x, y, touch)); return 0 }
            WM_LBUTTONUP => { let (x, y) = at(); ReleaseCapture(); send(Event::Up(x, y)); return 0 }
            // A right click, Shift+F10 or the menu key
            WM_CONTEXTMENU => {
                if lp == -1 { send(Event::Menu(None)); return 0 }
                let mut q = POINT { x: i32::from(lp as i16), y: i32::from((lp >> 16) as i16) };
                ScreenToClient(hwnd, &mut q);
                let k = with(|w| w.scale).unwrap_or(1.0);
                send(Event::Menu(Some((q.x as f32 / k, q.y as f32 / k))));
                return 0;
            }
            WM_XBUTTONUP => { if wp >> 16 & 1 == 1 { send(Event::Key(Key::Escape, Mods::default())) } return 1 }
            WM_MOUSEWHEEL | WM_MOUSEHWHEEL => { let d = ((wp >> 16) as i16) as f32 / 120.0 * 110.0; let flat = msg == WM_MOUSEHWHEEL; send(Event::Wheel(if flat { d } else { -d }, flat || wp & 4 != 0)); return 0 }
            0x02CC => return 1, // no press-and-hold ring under a finger
            WM_SETCURSOR if lp as u16 == HTCLIENT as u16 => { cursor(with(|w| w.app.ui.cursor).unwrap_or(Cursor::Arrow)); return 1 }
            WM_KEYDOWN => {
                let down = |k: VIRTUAL_KEY| GetKeyState(i32::from(k)) < 0;
                let mods = Mods { ctrl: down(VK_CONTROL) && !down(VK_MENU), shift: down(VK_SHIFT) };
                let k = match wp as u16 {
                    VK_LEFT => Key::Left, VK_RIGHT => Key::Right, VK_UP => Key::Up, VK_DOWN => Key::Down, VK_HOME => Key::Home, VK_END => Key::End, VK_PRIOR => Key::PageUp, VK_NEXT => Key::PageDown,
                    VK_RETURN => Key::Enter, VK_BACK => Key::Back, VK_DELETE => Key::Delete, VK_TAB => Key::Tab, VK_ESCAPE => Key::Escape, VK_SPACE => Key::Letter(' '),
                    c @ (0x30..=0x39 | 0x41..=0x5A) => Key::Letter(c as u8 as char), c @ 0x61..=0x69 => Key::Letter((c as u8 - 0x30) as char),
                    _ => return DefWindowProcW(hwnd, msg, wp, lp),
                };
                send(Event::Key(k, mods));
                return 0;
            }
            WM_CHAR => {
                let u = wp as u16;
                if (0xD800..0xDC00).contains(&u) { with(|w| w.high = u); return 0 }
                let high = with(|w| std::mem::take(&mut w.high)).unwrap_or(0);
                let units = if high != 0 { vec![high, u] } else { vec![u] };
                if GetKeyState(i32::from(VK_CONTROL)) >= 0 || GetKeyState(i32::from(VK_MENU)) < 0 { for c in char::decode_utf16(units).flatten() { send(Event::Char(c)) } }
                return 0;
            }
            WM_IME_STARTCOMPOSITION => {
                // The input method writes where the caret is
                if let Some(Some(r)) = with(|w| w.app.ui.caret) { let c = ImmGetContext(hwnd); if c != 0 { ImmSetCompositionWindow(c, &COMPOSITIONFORM { dwStyle: CFS_POINT, ptCurrentPos: POINT { x: r.x as i32, y: r.y as i32 }, rcArea: zeroed() }); ImmReleaseContext(hwnd, c); } }
            }
            WM_DROPFILES => {
                let n = DragQueryFileW(wp as HDROP, u32::MAX, null_mut(), 0);
                let all = (0..n).map(|i| { let mut b = [0u16; 2048]; DragQueryFileW(wp as HDROP, i, b.as_mut_ptr(), 2048); path(&b) }).collect();
                DragFinish(wp as HDROP);
                with(|w| w.app.open_files(all));
                return 0;
            }
            // 0x404: the balloon went away. 0x405: it was clicked.
            BALLOON => { if lp == 0x404 || lp == 0x405 || lp as u32 == WM_LBUTTONUP { Shell_NotifyIconW(NIM_DELETE, &beside(hwnd)); } if lp == 0x405 || lp as u32 == WM_LBUTTONUP { if IsIconic(hwnd) != 0 { ShowWindow(hwnd, SW_RESTORE); } SetForegroundWindow(hwnd); } return 0 }
            // A second start hands its file over to this one
            WM_COPYDATA => { let d = &*(lp as *const COPYDATASTRUCT); if d.dwData == 1 && !d.lpData.is_null() { let s = std::slice::from_raw_parts(d.lpData as *const u16, d.cbData as usize / 2); with(|w| w.app.open_files(vec![path(s)])); } return 1 }
            WAKE => { with(|w| w.woken = true); return 0 }
            WM_QUERYENDSESSION => { with(|w| w.app.hidden(true)); return 1 }
            WM_DESTROY => { Shell_NotifyIconW(NIM_DELETE, &beside(hwnd)); with(|w| w.app.hidden(true)); PostQuitMessage(0); return 0 }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, wp, lp)
    }

    pub fn run() {
        unsafe {
            aangan::dll::lock_search();
            let class = wide("AanganWindow");
            let file = env::args_os().nth(1).map(PathBuf::from).map(|p| p.canonicalize().unwrap_or(p));
            CreateMutexW(null(), 0, wide("np.aangan").as_ptr());
            if GetLastError() == ERROR_ALREADY_EXISTS {
                let other = FindWindowW(class.as_ptr(), null());
                if other != 0 {
                    if IsIconic(other) != 0 { ShowWindow(other, SW_RESTORE); }
                    SetForegroundWindow(other);
                    if let Some(f) = file { let s: Vec<u16> = f.as_os_str().encode_wide().chain([0]).collect(); let d = COPYDATASTRUCT { dwData: 1, cbData: (s.len() * 2) as u32, lpData: s.as_ptr() as *mut c_void }; SendMessageW(other, WM_COPYDATA, 0, &d as *const COPYDATASTRUCT as LPARAM); }
                    return;
                }
            }
            let dir = env::var_os("AANGAN_DATA").map(PathBuf::from).or_else(|| env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Aangan"))).unwrap_or_else(|| env::temp_dir().join("Aangan"));
            let _ = std::fs::create_dir_all(&dir);

            let me = GetModuleHandleW(null());
            let icon = LoadIconW(me, 1 as *const u16);
            RegisterClassExW(&WNDCLASSEXW { cbSize: size_of::<WNDCLASSEXW>() as u32, style: 0, lpfnWndProc: Some(proc), cbClsExtra: 0, cbWndExtra: 0, hInstance: me, hIcon: icon, hCursor: 0, hbrBackground: 0, lpszMenuName: null(), lpszClassName: class.as_ptr(), hIconSm: icon });
            let hwnd = CreateWindowExW(0, class.as_ptr(), wide("Aangan").as_ptr(), WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 1000, 700, 0, 0, me, null());
            if hwnd == 0 { return }
            WINDOW.store(hwnd, Relaxed);
            let scale = dpi(hwnd);

            // Most of the work area on a small screen, a comfortable window on a large one
            let mut info: MONITORINFO = zeroed();
            info.cbSize = size_of::<MONITORINFO>() as u32;
            GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut info);
            let a = info.rcWork;
            let (aw, ah) = (a.right - a.left, a.bottom - a.top);
            let (w, h) = (((1180.0 * scale) as i32).min(aw), ((800.0 * scale) as i32).min(ah));
            SetWindowPos(hwnd, 0, a.left + (aw - w) / 2, a.top + (ah - h) / 2, w, h, SWP_NOZORDER | SWP_NOACTIVATE);

            let mut app = App::new(&dir, Arc::new(|| { PostMessageW(WINDOW.load(Relaxed), WAKE, 0, 0); }), Rc::new(Desk));
            app.night = night(); app.calm_here = still(); app.ui.still = app.calm_here || app.state.calm;
            app.ui.clip_get = Box::new(clip_get); app.ui.clip_set = Box::new(clip_set);
            if let Some(f) = file { app.open_files(vec![f]) }
            WIN.with(|w| *w.borrow_mut() = Some(Win { app, c: Canvas::new(1, 1), scale, start: Instant::now(), high: 0, leaving: false, woken: true, menu: false, dir }));
            with(|w| { w.render(hwnd); w.present(hwnd); title_bar(hwnd, w.app.ui.dark) });
            DragAcceptFiles(hwnd, 1);
            ShowWindow(hwnd, if w >= aw || h >= ah { SW_SHOWMAXIMIZED } else { SW_SHOWDEFAULT });

            let flush: Option<unsafe extern "system" fn() -> i32> = newer("dwmapi.dll", b"DwmFlush\0").map(|f| transmute(f));
            let mut m: MSG = zeroed();
            loop {
                while PeekMessageW(&mut m, 0, 0, 0, PM_REMOVE) != 0 {
                    if m.message == WM_QUIT { return }
                    TranslateMessage(&m);
                    DispatchMessageW(&m);
                }
                // Finished work and timers go on when the window is minimised
                let wait = with(|w| {
                    let now = w.now();
                    if std::mem::take(&mut w.woken) || w.app.tasks.due().is_some_and(|d| d <= now) { w.app.work(now); }
                    if w.app.state.ready && !w.menu { w.menu = true; start_menu(&w.dir); }
                    w.app.tasks.due().map(|d| (d - now).clamp(1.0, 60_000.0) as u32)
                }).flatten();
                if with(|w| w.app.ui.live).unwrap_or(false) && IsIconic(hwnd) == 0 {
                    let from = Instant::now();
                    with(|w| { w.render(hwnd); w.present(hwnd); });
                    // Waits for the screen, and for the clock where there is no compositor
                    if let Some(f) = flush { f(); }
                    let spent = from.elapsed().as_millis() as u32;
                    if spent < 6 { MsgWaitForMultipleObjects(0, null(), 0, 15 - spent, QS_ALLINPUT); }
                } else {
                    // Only the caret blinks
                    let caret = with(|w| w.app.ui.focus.is_some_and(|f| w.app.ui.edits.contains_key(&f))).unwrap_or(false) && IsIconic(hwnd) == 0;
                    let most = wait.unwrap_or(u32::MAX).min(if caret { 530 } else { u32::MAX });
                    if with(|w| w.woken).unwrap_or(false) { continue }
                    if MsgWaitForMultipleObjects(0, null(), 0, most, QS_ALLINPUT) == WAIT_TIMEOUT && caret { with(|w| w.app.ui.live = true); }
                }
            }
        }
    }
}
