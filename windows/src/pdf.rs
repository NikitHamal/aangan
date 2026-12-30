//! Draws the pages of a PDF with PDFium, which downloads when the first PDF is opened. It is in memory only while it draws.
use std::{ffi::{c_char, c_int, c_ulong, c_void}, path::Path, sync::Mutex};

type P = *mut c_void;
struct Library(P);
#[cfg(windows)]
impl Library {
    fn open(file: &Path) -> Option<Library> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::{
            Foundation::{GetLastError, ERROR_INVALID_PARAMETER},
            System::LibraryLoader::{
                LoadLibraryExW, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR, LOAD_LIBRARY_SEARCH_SYSTEM32,
                LOAD_WITH_ALTERED_SEARCH_PATH,
            },
        };
        let abs = if file.is_absolute() { None } else { std::env::current_dir().ok().map(|d| d.join(file)) };
        let path = abs.as_deref().unwrap_or(file);
        let name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        let h = unsafe {
            let h = LoadLibraryExW(name.as_ptr(), 0, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
            if h == 0 && GetLastError() == ERROR_INVALID_PARAMETER {
                LoadLibraryExW(name.as_ptr(), 0, LOAD_WITH_ALTERED_SEARCH_PATH)
            } else {
                h
            }
        };
        (h != 0).then_some(Library(h as P))
    }
    unsafe fn find(&self, name: &[u8]) -> P { windows_sys::Win32::System::LibraryLoader::GetProcAddress(self.0 as isize, name.as_ptr()).map_or(std::ptr::null_mut(), |f| f as P) }
}
#[cfg(windows)]
impl Drop for Library { fn drop(&mut self) { unsafe { windows_sys::Win32::Foundation::FreeLibrary(self.0 as isize); } } }
#[cfg(not(windows))]
extern "C" { fn dlopen(name: *const c_char, how: c_int) -> P; fn dlsym(h: P, name: *const c_char) -> P; }
#[cfg(not(windows))]
impl Library {
    fn open(file: &Path) -> Option<Library> { let n = std::ffi::CString::new(file.to_str()?).ok()?; let h = unsafe { dlopen(n.as_ptr(), 2) }; (!h.is_null()).then_some(Library(h)) }
    unsafe fn find(&self, name: &[u8]) -> P { dlsym(self.0, name.as_ptr().cast()) }
}

static TURN: Mutex<()> = Mutex::new(());  // PDFium does one thing at a time

macro_rules! library { ($($name:ident: fn($($a:ty),*) $(-> $r:ty)?;)*) => {
    #[allow(non_snake_case)] struct Pdfium { $($name: unsafe extern "system" fn($($a),*) $(-> $r)?,)* _library: Library }
    impl Pdfium { fn open(file: &Path) -> Option<Pdfium> { let l = Library::open(file)?; unsafe { Some(Pdfium { $($name: { let f = l.find(concat!(stringify!($name), "\0").as_bytes()); if f.is_null() { return None } std::mem::transmute::<P, unsafe extern "system" fn($($a),*) $(-> $r)?>(f) },)* _library: l }) } } }
} }
library! {
    FPDF_InitLibrary: fn(); FPDF_DestroyLibrary: fn();
    FPDF_LoadMemDocument: fn(*const c_void, c_int, *const c_char) -> P; FPDF_CloseDocument: fn(P); FPDF_GetPageCount: fn(P) -> c_int;
    FPDF_LoadPage: fn(P, c_int) -> P; FPDF_ClosePage: fn(P); FPDF_GetPageWidth: fn(P) -> f64; FPDF_GetPageHeight: fn(P) -> f64;
    FPDFBitmap_CreateEx: fn(c_int, c_int, c_int, *mut c_void, c_int) -> P; FPDFBitmap_FillRect: fn(P, c_int, c_int, c_int, c_int, c_ulong); FPDFBitmap_Destroy: fn(P);
    FPDF_RenderPageBitmap: fn(P, P, c_int, c_int, c_int, c_int, c_int, c_int);
}

fn with<T>(library: &Path, data: &[u8], f: impl FnOnce(&Pdfium, P) -> Option<T>) -> Option<T> {
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let l = Pdfium::open(library)?;
    unsafe {
        (l.FPDF_InitLibrary)();
        let d = (l.FPDF_LoadMemDocument)(data.as_ptr().cast(), c_int::try_from(data.len()).ok()?, std::ptr::null());
        let r = if d.is_null() { None } else { let r = f(&l, d); (l.FPDF_CloseDocument)(d); r };
        (l.FPDF_DestroyLibrary)();
        r
    }
}
pub fn count(library: &Path, data: &[u8]) -> Option<usize> { with(library, data, |l, d| usize::try_from(unsafe { (l.FPDF_GetPageCount)(d) }).ok().filter(|n| *n > 0)) }
/// A page as RGBA, `most` pixels on its long side.
pub fn draw(library: &Path, data: &[u8], n: usize, most: usize) -> Option<(Vec<u8>, usize, usize)> {
    with(library, data, |l, d| unsafe {
        let p = (l.FPDF_LoadPage)(d, n as c_int);
        if p.is_null() { return None }
        let (w, h) = ((l.FPDF_GetPageWidth)(p), (l.FPDF_GetPageHeight)(p));
        let k = most as f64 / w.max(h).max(1.0);
        let (w, h) = (((w * k) as usize).clamp(1, most), ((h * k) as usize).clamp(1, most));
        let mut px = vec![255u8; w * h * 4];
        let (cw, ch) = (w as c_int, h as c_int);
        let b = (l.FPDFBitmap_CreateEx)(cw, ch, 3, px.as_mut_ptr().cast(), cw * 4); // four bytes, the last one unused
        if !b.is_null() {
            (l.FPDFBitmap_FillRect)(b, 0, 0, cw, ch, 0xFFFF_FFFF);
            (l.FPDF_RenderPageBitmap)(b, p, 0, 0, cw, ch, 0, 0x01 | 0x10); // with notes, red first
            (l.FPDFBitmap_Destroy)(b);
        }
        (l.FPDF_ClosePage)(p);
        for a in px.iter_mut().skip(3).step_by(4) { *a = 255 }
        (!b.is_null()).then_some((px, w, h))
    })
}
