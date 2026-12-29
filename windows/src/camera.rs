//! The webcam, through Media Foundation, which Windows has had since version 7. The parts of it that are used are written out
//! here because the bindings do not have them.
use std::sync::{atomic::{AtomicBool, Ordering::Relaxed}, Arc};

/// A picture to show, and once a second a larger one to send, as base64 JPEG.
pub struct Frame { pub small: Arc<Vec<u8>>, pub w: usize, pub h: usize, pub large: Option<String>, /** the whole picture as JPEG, when it was wanted */ pub full: Option<Vec<u8>> }
/// Closes when it is dropped.
pub struct Camera(Arc<AtomicBool>);
impl Drop for Camera { fn drop(&mut self) { self.0.store(false, Relaxed) } }

#[cfg(not(windows))]
thread_local! {
    /// Tests may set this to simulate a computer with no camera.
    pub static OFF: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// Tests may place a decoded picture (w, h, rgba) here for the simulated camera to show.
    pub static SAMPLE: std::cell::RefCell<Option<(usize, usize, Vec<u8>)>> = const { std::cell::RefCell::new(None) };
}

impl Camera {
    /// `take` gets the pictures, or None when there is no camera to be had. It says false when nobody looks any more.
    pub fn open(want: Arc<AtomicBool>, take: impl Fn(Option<Frame>) -> bool + Send + 'static) -> Camera {
        use crate::ui::image::{jpeg, smaller, Raw};
        let going = Arc::new(AtomicBool::new(true));
        let on = going.clone();
        #[cfg(not(windows))]
        let (off, sample) = (OFF.with(|o| o.get()), SAMPLE.with(|s| s.borrow().clone()));
        std::thread::spawn(move || {
            let (mut shown, mut sent) = (None::<std::time::Instant>, None::<std::time::Instant>);
            #[cfg(not(windows))]
            let r = look_test(off, sample, &mut |w, h, rgba| {
                if !on.load(Relaxed) { return false }
                let take_full = want.load(Relaxed);
                if !take_full && shown.is_some_and(|t| t.elapsed().as_millis() < 160) { return true }
                shown = Some(std::time::Instant::now());
                let raw = Raw { w, h, rgba: rgba() };
                let large = if sent.map_or(true, |t| t.elapsed().as_millis() >= 1000) { sent = shown; Some(crate::net::to_base64(&jpeg(&smaller(Raw { w, h, rgba: raw.rgba.clone() }, 768)))) } else { None };
                let full = want.swap(false, Relaxed).then(|| jpeg(&smaller(Raw { w, h, rgba: raw.rgba.clone() }, 2400)));
                take(Some(Frame { small: Arc::new(jpeg(&smaller(raw, 960))), w, h, large, full }))
            });
            #[cfg(windows)]
            let r = look(&mut |w, h, rgba| {
                if !on.load(Relaxed) { return false }
                let take_full = want.load(Relaxed);
                if !take_full && shown.is_some_and(|t| t.elapsed().as_millis() < 160) { return true }
                shown = Some(std::time::Instant::now());
                let raw = Raw { w, h, rgba: rgba() };
                let large = if sent.map_or(true, |t| t.elapsed().as_millis() >= 1000) { sent = shown; Some(crate::net::to_base64(&jpeg(&smaller(Raw { w, h, rgba: raw.rgba.clone() }, 768)))) } else { None };
                let full = want.swap(false, Relaxed).then(|| jpeg(&smaller(Raw { w, h, rgba: raw.rgba.clone() }, 2400)));
                take(Some(Frame { small: Arc::new(jpeg(&smaller(raw, 960))), w, h, large, full }))
            });
            if r.is_none() { take(None); }
        });
        Camera(going)
    }
}

/// Gives every picture to `f` until that says false. None when there is no camera.
#[cfg(not(windows))]
fn look_test(off: bool, sample: Option<(usize, usize, Vec<u8>)>, f: &mut dyn FnMut(usize, usize, &dyn Fn() -> Vec<u8>) -> bool) -> Option<()> {
    if off { return None }
    let mut n = 0usize;
    loop {
        n += 1;
        let at = n;
        let going = match &sample {
            Some((w, h, px)) => f(*w, *h, &|| px.clone()),
            None => f(320, 240, &|| (0..320 * 240).flat_map(|i| [(i % 320) as u8, (at * 4) as u8, 120, 255]).collect()),
        };
        if !going { return Some(()) }
        std::thread::sleep(std::time::Duration::from_millis(33));
    }
}

#[cfg(windows)]
fn look(f: &mut dyn FnMut(usize, usize, &dyn Fn() -> Vec<u8>) -> bool) -> Option<()> {
    use std::{ffi::c_void, mem::transmute, ptr::null_mut};
    use windows_sys::{core::GUID, Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA}};
    type P = *mut c_void;
    const fn guid(a: u32, b: u16, c: u16, d: [u8; 8]) -> GUID { GUID { data1: a, data2: b, data3: c, data4: d } }
    const MEDIA: [u8; 8] = [0x80, 0, 0, 0xAA, 0, 0x38, 0x9B, 0x71];
    const SOURCE_TYPE: GUID = guid(0xc60ac5fe, 0x252a, 0x478f, [0xa0, 0xef, 0xbc, 0x8f, 0xa5, 0xf7, 0xca, 0xd3]);
    const CAMERAS: GUID = guid(0x8ac3587a, 0x4ae7, 0x42d8, [0x99, 0xe0, 0x0a, 0x60, 0x13, 0xee, 0xf9, 0x0f]);
    const CONVERT: GUID = guid(0xfb394f3d, 0xccf1, 0x42ee, [0xbb, 0xb3, 0xf9, 0xb8, 0x45, 0xd5, 0x68, 0x1d]);
    const MAJOR: GUID = guid(0x48eba18e, 0xf8c9, 0x4687, [0xbf, 0x11, 0x0a, 0x74, 0xc9, 0xf9, 0x6a, 0x8f]);
    const SUBTYPE: GUID = guid(0xf7e34c9a, 0x42e8, 0x4714, [0xb7, 0x4b, 0xcb, 0x29, 0xd7, 0x2c, 0x35, 0xe5]);
    const VIDEO: GUID = guid(0x73646976, 0, 0x10, MEDIA);
    const RGB32: GUID = guid(22, 0, 0x10, MEDIA);
    const SIZE: GUID = guid(0x1652c33d, 0xd6b2, 0x4012, [0xb8, 0x34, 0x72, 0x03, 0x08, 0x49, 0xa3, 0x7d]);
    const STRIDE: GUID = guid(0x644b4e48, 0x1e02, 0x4516, [0xb0, 0xeb, 0xc0, 0x1c, 0xa9, 0xd4, 0x9a, 0xc6]);
    const SOURCE: GUID = guid(0x279a808d, 0xaec7, 0x40c8, [0x9c, 0x6b, 0xa6, 0xb4, 0x92, 0xc7, 0x8a, 0x66]);
    const FIRST_VIDEO: u32 = 0xFFFF_FFFC;

    /// A COM object that is let go of at the end.
    struct Com(P);
    impl Drop for Com { fn drop(&mut self) { if !self.0.is_null() { unsafe { let f: unsafe extern "system" fn(P) -> u32 = transmute(at(self.0, 2)); f(self.0); } } } }
    unsafe fn at(p: P, n: usize) -> *const c_void { *(*(p as *const *const *const c_void)).add(n) }
    macro_rules! ask { ($o:expr, $n:expr, ($($t:ty),*), $($v:expr),*) => {{ let f: unsafe extern "system" fn(P, $($t),*) -> i32 = transmute(at($o.0, $n)); f($o.0, $($v),*) }} }
    macro_rules! func { ($dll:expr, $name:literal, ($($t:ty),*)) => {{ let m = LoadLibraryA($dll.as_ptr()); if m == 0 { return None } let f = GetProcAddress(m, concat!($name, "\0").as_ptr())?; let f: unsafe extern "system" fn($($t),*) -> i32 = transmute(f); f }} }
    unsafe {
        let init = func!(b"ole32.dll\0", "CoInitializeEx", (P, u32));
        let start = func!(b"mfplat.dll\0", "MFStartup", (u32, u32));
        let attributes = func!(b"mfplat.dll\0", "MFCreateAttributes", (*mut P, u32));
        let kind = func!(b"mfplat.dll\0", "MFCreateMediaType", (*mut P));
        let find = func!(b"mf.dll\0", "MFEnumDeviceSources", (P, *mut *mut P, *mut u32));
        let reader = func!(b"mfreadwrite.dll\0", "MFCreateSourceReaderFromMediaSource", (P, P, *mut P));
        let free = { let m = LoadLibraryA(b"ole32.dll\0".as_ptr()); let f = GetProcAddress(m, b"CoTaskMemFree\0".as_ptr())?; let f: unsafe extern "system" fn(P) = transmute(f); f };
        init(null_mut(), 0);
        if start(0x20070, 1) < 0 { return None }
        let make = |f: &dyn Fn(*mut P) -> i32| { let mut p = null_mut(); (f(&mut p) >= 0 && !p.is_null()).then_some(Com(p)) };
        let want = make(&|p| attributes(p, 1))?;
        ask!(want, 24, (*const GUID, *const GUID), &SOURCE_TYPE, &CAMERAS);
        let (mut all, mut n) = (null_mut::<P>(), 0u32);
        if find(want.0, &mut all, &mut n) < 0 || n == 0 { return None }
        let found: Vec<Com> = (0..n as usize).map(|i| Com(*all.add(i))).collect();
        free(all.cast());
        let source = make(&|p| ask!(found[0], 33, (*const GUID, *mut P), &SOURCE, p))?;
        let how = make(&|p| attributes(p, 1))?;
        ask!(how, 21, (*const GUID, u32), &CONVERT, 1);
        let read = make(&|p| reader(source.0, how.0, p))?;
        let look = make(&|p| kind(p))?;
        ask!(look, 24, (*const GUID, *const GUID), &MAJOR, &VIDEO);
        ask!(look, 24, (*const GUID, *const GUID), &SUBTYPE, &RGB32);
        if ask!(read, 7, (u32, *mut u32, P), FIRST_VIDEO, null_mut(), look.0) < 0 { return None }
        let (mut w, mut h, mut stride) = (0usize, 0usize, 0i64);
        let size = || -> Option<(usize, usize, i64)> {
            let now = make(&|p| ask!(read, 6, (u32, *mut P), FIRST_VIDEO, p))?;
            let (mut s, mut line) = (0u64, 0u32);
            if ask!(now, 8, (*const GUID, *mut u64), &SIZE, &mut s) < 0 { return None }
            let (w, h) = ((s >> 32) as usize, (s & 0xFFFF_FFFF) as usize);
            let line = if ask!(now, 7, (*const GUID, *mut u32), &STRIDE, &mut line) >= 0 { i64::from(line as i32) } else { w as i64 * 4 };
            Some((w, h, line))
        };
        let mut wrong = 0;
        loop {
            if w == 0 { (w, h, stride) = size()? }
            let (mut flags, mut p) = (0u32, null_mut());
            let r = ask!(read, 9, (u32, u32, *mut u32, *mut u32, *mut i64, *mut P), FIRST_VIDEO, 0, null_mut(), &mut flags, null_mut(), &mut p);
            let sample = Com(p);
            if r < 0 || flags & 3 != 0 { return None } // an error or the end, as when it is unplugged
            if flags & 0x20 != 0 { w = 0; continue } // another size from here on
            if sample.0.is_null() { wrong += 1; if wrong > 300 { return None } continue }
            let buffer = make(&|p| ask!(sample, 41, (*mut P), p))?;
            let (mut data, mut len) = (null_mut::<u8>(), 0u32);
            if ask!(buffer, 3, (*mut *mut u8, *mut u32, *mut u32), &mut data, null_mut(), &mut len) < 0 { return None }
            let line = stride.unsigned_abs() as usize;
            let ok = len as usize >= line * h && line >= w * 4;
            let going = !ok || { let d = std::slice::from_raw_parts(data, len as usize); f(w, h, &|| (0..h).flat_map(|y| { let y = if stride < 0 { h - 1 - y } else { y }; d[y * line..][..w * 4].chunks_exact(4).flat_map(|c| [c[2], c[1], c[0], 255]) }).collect()) };
            ask!(buffer, 4, (),);
            if !going { return Some(()) }
        }
    }
}
