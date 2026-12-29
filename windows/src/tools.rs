//! The engines that work on this computer. Each downloads when asked for, runs on its own thread and leaves memory when it rests.
use crate::{net::{Broken, Gate, Source}, store::{plus, write}, task::{on, once, sleep, Told}};
use serde_json::Value;
use std::{cell::Cell, collections::HashMap, ffi::{c_char, c_int, CStr, CString}, fs, future::Future, path::{Path, PathBuf}, sync::{mpsc::{self, Sender}, Arc}, task::Poll, thread};

#[repr(C)] struct Raw { _none: [u8; 0] }
type Open = unsafe extern "C" fn(*const c_char, *mut c_char, c_int) -> *mut Raw;
extern "C" {
    fn an_voice_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_ear_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_eye_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_keys_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_translate_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_mind_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_close(h: *mut Raw);
    fn an_error(h: *const Raw) -> *const c_char;
    fn an_voice_say(h: *mut Raw, text: *const c_char, lang: *const c_char, rate: f32) -> c_int;
    fn an_voice_pcm(h: *const Raw) -> *const i16;
    fn an_voice_marks(h: *const Raw, marks: *mut *const i32) -> c_int;
    fn an_ear_follow(h: *mut Raw, pcm: *const f32, n: c_int, expected: *const c_char, heard: *mut *const u8) -> c_int;
    fn an_ear_text(h: *const Raw) -> *const c_char;
    fn an_eye_read(h: *mut Raw, rgba: *const u8, w: c_int, height: c_int) -> *const c_char;
    fn an_eye_progress(total: *mut c_int) -> c_int;
    fn an_keys_convert(h: *mut Raw, text: *const c_char) -> *const c_char;
    fn an_keys_choices(h: *mut Raw, word: *const c_char) -> *const c_char;
    fn an_translate(h: *mut Raw, sentence: *const c_char) -> *const c_char;
    fn an_mind_ask(h: *mut Raw, name: *const c_char, given: *const c_char) -> *const c_char;
    fn an_paper_corners(rgba: *const u8, w: c_int, h: c_int, corners: *mut f32) -> c_int;
    fn an_paper_size(w: c_int, h: c_int, corners: *const f32, most: c_int, out_w: *mut c_int, out_h: *mut c_int);
    fn an_paper_flatten(rgba: *const u8, w: c_int, h: c_int, corners: *const f32, out: *mut u8, out_w: c_int, out_h: c_int);
}

pub struct Speech { pub pcm: Vec<i16>, pub marks: Vec<i32> }
pub struct Heard { pub words: Vec<u8>, pub text: String }

fn c(s: &str) -> CString { CString::new(s.replace('\0', " ")).unwrap() }
unsafe fn text(p: *const c_char) -> Option<String> { (!p.is_null()).then(|| CStr::from_ptr(p).to_string_lossy().into_owned()) }

/// Finds the four corners of a sheet of paper in a picture (0 to 1, clockwise from top left), or None.
pub fn corners(rgba: &[u8], w: usize, h: usize) -> Option<[f32; 8]> {
    assert!(rgba.len() >= w * h * 4 && w > 0 && h > 0);
    let mut q = [0f32; 8];
    let found = unsafe { an_paper_corners(rgba.as_ptr(), w as c_int, h as c_int, q.as_mut_ptr()) };
    if found != 0 { Some(q) } else { None }
}

/// Flattens a sheet of paper given optional normalized 4-corner coordinates, bounded to `most` pixels on its long side.
pub fn flatten_with(rgba: &[u8], w: usize, h: usize, quad: Option<[f32; 8]>, most: usize) -> (Vec<u8>, usize, usize) {
    assert!(rgba.len() >= w * h * 4 && w > 0 && h > 0);
    unsafe {
        let ptr = match &quad { Some(q) => q.as_ptr(), None => std::ptr::null() };
        let (mut ow, mut oh) = (0, 0);
        an_paper_size(w as c_int, h as c_int, ptr, most as c_int, &mut ow, &mut oh);
        let (ow, oh) = (ow.max(1), oh.max(1));
        let mut out = vec![0u8; ow as usize * oh as usize * 4];
        an_paper_flatten(rgba.as_ptr(), w as c_int, h as c_int, ptr, out.as_mut_ptr(), ow, oh);
        (out, ow as usize, oh as usize)
    }
}

/// The sheet of paper in a picture, laid flat, at most `most` pixels long. Without a sheet the picture is only made smaller.
pub fn flat(rgba: &[u8], w: usize, h: usize, most: usize) -> (Vec<u8>, usize, usize) {
    let q = corners(rgba, w, h);
    flatten_with(rgba, w, h, q, most)
}

/// An open engine. Stays on the thread that opened it.
pub struct Model { h: *mut Raw, book: Cell<bool> }
impl Drop for Model { fn drop(&mut self) { unsafe { an_close(self.h) } } }
impl Model {
    pub fn open(id: &str, dir: &Path) -> Result<Model, String> {
        let mut err = [0u8; 256];
        let open: Open = match id { "voice" => an_voice_open, "ear" => an_ear_open, "eye" => an_eye_open, "keys" => an_keys_open, "ne-en" | "en-ne" => an_translate_open, _ => an_mind_open };
        let h = unsafe { open(c(&dir.to_string_lossy()).as_ptr(), err.as_mut_ptr().cast(), 256) };
        if h.is_null() { Err(String::from_utf8_lossy(&err).trim_end_matches('\0').into()) } else { Ok(Model { h, book: Cell::new(false) }) }
    }
    fn wrong(&self) -> String { unsafe { text(an_error(self.h)) }.unwrap_or_default() }
    fn words(&self, p: *const c_char) -> Result<String, String> { unsafe { text(p) }.ok_or_else(|| self.wrong()) }

    pub fn say(&self, words: &str, lang: &str, rate: f32) -> Result<Speech, String> {
        unsafe {
            let n = an_voice_say(self.h, c(words).as_ptr(), c(lang).as_ptr(), rate);
            if n < 0 { return Err(self.wrong()) }
            let pcm = if n == 0 { vec![] } else { std::slice::from_raw_parts(an_voice_pcm(self.h), n as usize).to_vec() };
            let mut m = std::ptr::null();
            let k = an_voice_marks(self.h, &mut m);
            Ok(Speech { pcm, marks: if k <= 0 || m.is_null() { vec![] } else { std::slice::from_raw_parts(m, k as usize).to_vec() } })
        }
    }
    pub fn follow(&self, wave: &[f32], expected: &str) -> Result<Heard, String> {
        unsafe {
            let mut p = std::ptr::null();
            let n = an_ear_follow(self.h, wave.as_ptr(), wave.len() as c_int, c(expected).as_ptr(), &mut p);
            if n < 0 { return Err(self.wrong()) }
            Ok(Heard { words: if n == 0 || p.is_null() { vec![] } else { std::slice::from_raw_parts(p, n as usize).to_vec() }, text: text(an_ear_text(self.h)).unwrap_or_default() })
        }
    }
    /// The lines of a page as the scripts take them: text, how sure, and place.
    pub fn read(&self, rgba: &[u8], w: usize, h: usize) -> Result<String, String> { assert!(rgba.len() >= w * h * 4); self.words(unsafe { an_eye_read(self.h, rgba.as_ptr(), w as c_int, h as c_int) }) }
    pub fn convert(&self, s: &str) -> Result<String, String> { self.words(unsafe { an_keys_convert(self.h, c(s).as_ptr()) }) }
    pub fn choices(&self, s: &str) -> Result<Vec<String>, String> { let s = self.words(unsafe { an_keys_choices(self.h, c(s).as_ptr()) })?; serde_json::from_str::<Value>(&s).map(|v| list(&v)).map_err(|e| e.to_string()) }
    pub fn translate(&self, s: &str) -> Result<String, String> { self.words(unsafe { an_translate(self.h, c(s).as_ptr()) }) }
    /// Asks the scripts that all three apps share: core/js/mind.js.
    pub fn ask(&self, name: &str, given: &str) -> Result<String, String> {
        if matches!(name, "look" | "find") && !self.book.replace(true) { if let Err(e) = self.ask("open", "[]") { self.book.set(false); return Err(e) } }
        self.words(unsafe { an_mind_ask(self.h, c(name).as_ptr(), c(given).as_ptr()) })
    }
}
pub fn list(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str()).map(Into::into).collect()).unwrap_or_default() }

#[derive(Clone)] pub struct Part { name: String, parts: Vec<String>, /** where it downloads from */ urls: Vec<String>, bundled: bool, size: u64, sha256: String }
/// The list of tools, and the small files that come inside the program: tools/models.py says which.
const LIST: &str = include_str!("../../web/models/models.json");
/// build.rs packed them.
macro_rules! inside { ($($path:literal),*) => { |name: &str| match name { $($path => Some(&include_bytes!(concat!(env!("OUT_DIR"), "/", $path))[..]),)* _ => None } } }
fn bundled(tool: &str, f: &Part) -> Option<Vec<u8>> {
    let small = inside!("voice-frontend.json", "voice-en_lexicon.bin", "keys-vocab.json", "keys-config.json", "keys-lex_ne.tsv", "keys-direct_ne.tsv", "dict-words.tsv");
    #[cfg(target_pointer_width = "64")]
    let library = inside!("pdf-x64.dll", "pdf-x64-old.dll");
    #[cfg(target_pointer_width = "32")]
    let library = inside!("pdf-x86.dll", "pdf-x86-old.dll");
    let packed = if tool == "pdf" { library(&f.parts.first()?.replace('/', "-")) } else { small(&format!("{tool}-{}", f.name)) };
    miniz_oxide::inflate::decompress_to_vec(packed?).ok()
}
#[derive(Clone)] pub struct Tool { pub id: String, pub credit: String, pub link: String, files: Vec<Part>, /** bytes to download */ pub size: u64 }
impl Tool {
    /// Every file is either inside the program or has a public address.
    pub fn public(&self) -> bool { self.files.iter().all(|f| f.bundled || !f.urls.is_empty()) }
}

type Job = Box<dyn FnOnce(&Result<Model, String>) + Send>;
pub struct Tools { dir: PathBuf, pub list: Vec<Tool>, here: HashMap<String, bool>, running: HashMap<String, Sender<Job>> }

/// Which of the builds of a Windows library fits: its processor, and before Windows 10 the last one that still starts there.
fn build() -> String { format!("{}{}", if cfg!(target_pointer_width = "64") { "x64" } else { "x86" }, if old_windows() { "-old" } else { "" }) }
#[cfg(windows)]
fn old_windows() -> bool {
    use windows_sys::Win32::System::{LibraryLoader::{GetModuleHandleA, GetProcAddress}, SystemInformation::OSVERSIONINFOW};
    unsafe {
        // The one question that Windows answers truthfully to a program without a list of versions in its manifest
        let Some(f) = GetProcAddress(GetModuleHandleA(b"ntdll.dll\0".as_ptr()), b"RtlGetVersion\0".as_ptr()) else { return true };
        let f: unsafe extern "system" fn(*mut OSVERSIONINFOW) -> i32 = std::mem::transmute(f);
        let mut v: OSVERSIONINFOW = std::mem::zeroed();
        v.dwOSVersionInfoSize = std::mem::size_of::<OSVERSIONINFOW>() as u32;
        f(&mut v) != 0 || v.dwMajorVersion < 10
    }
}
#[cfg(not(windows))]
fn old_windows() -> bool { false }

fn read(s: &str) -> Vec<Tool> {
    let v: Value = serde_json::from_str(s).unwrap_or(Value::Null);
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    let build = build();
    ["tools", "windows"].iter().flat_map(|k| v[*k].as_array().into_iter().flatten()).filter_map(|o| {
        let files: Vec<Part> = o["files"].as_array()?.iter().filter(|p| match p["for"].as_str() { None | Some("app") => true, Some(f) => f == build }).map(|p| Part { name: text(&p["name"]), parts: list(&p["parts"]), urls: list(&p["urls"]), bundled: p["bundled"] == true, size: p["size"].as_u64().unwrap_or(0), sha256: text(&p["sha256"]) }).collect();
        (!files.is_empty()).then(|| Tool { id: text(&o["id"]), credit: text(&o["credit"]), link: text(&o["link"]), size: files.iter().filter(|f| !f.bundled).map(|f| f.size).sum::<u64>(), files })
    }).collect()
}
fn unpack(tool: &str, f: &Part, to: &Path) -> Result<(), Broken> {
    write(to, &bundled(tool, f).ok_or(Broken::File)?).and_then(|_| write(&plus(to, ".ok"), f.sha256.as_bytes())).map_err(|_| Broken::File)
}
/// The translator rewrites weights.bin as fast.bin when it is first opened, and then deletes it.
fn is_whole(to: &Path, f: &Part) -> bool { fs::read_to_string(plus(to, ".ok")).is_ok_and(|s| s == f.sha256) && (fs::metadata(to).is_ok_and(|m| m.len() == f.size) || f.name == "weights.bin" && to.with_file_name("fast.bin").exists()) }

impl Tools {
    pub fn load(dir: &Path) -> Tools {
        let mut t = Tools { dir: dir.into(), list: vec![], here: HashMap::new(), running: HashMap::new() };
        t.list = read(LIST);
        for tool in &t.list {
            let dir = t.folder(&tool.id);
            // What is wholly inside the program is put in its place at once: there is nothing to ask the reader
            if tool.size == 0 { let _ = fs::create_dir_all(&dir); for f in &tool.files { let to = dir.join(&f.name); if !is_whole(&to, f) { let _ = unpack(&tool.id, f, &to); } } }
            t.here.insert(tool.id.clone(), tool.files.iter().all(|f| is_whole(&dir.join(&f.name), f)));
        }
        t
    }
    pub fn folder(&self, id: &str) -> PathBuf { self.dir.join("tool").join(if matches!(id, "mind" | "talk" | "face") { "dict" } else { id }) }
    pub fn has(&self, id: &str) -> bool { self.here.get(id) == Some(&true) }
    pub fn arrived(&mut self, id: &str) { self.here.insert(id.into(), true); if id == "dict" { self.running.remove("mind"); } }
    pub fn tool(&self, id: &str) -> Option<&Tool> { self.list.iter().find(|t| t.id == id) }

    /// Fetches what is missing. Files that came whole before are kept.
    pub fn download(tool: &Tool, dir: &Path, from: &Source, gate: &Gate, on: &mut dyn FnMut(f32)) -> Result<(), Broken> {
        fs::create_dir_all(dir).map_err(|_| Broken::File)?;
        let mut before = 0;
        for f in &tool.files {
            if !gate.pass() { return Err(Broken::Stopped) }
            let to = dir.join(&f.name);
            if !is_whole(&to, f) {
                if f.name == "weights.bin" { let _ = fs::remove_file(dir.join("fast.bin")); }
                if f.bundled { unpack(&tool.id, f, &to)? } else {
                    let at = if from.mirror.is_empty() { f.urls.clone() } else { f.parts.iter().map(|p| format!("{}models/{p}", from.mirror)).collect() };
                    from.download(&at, f.size, &f.sha256, &to, gate, &mut |n| on((before + n) as f32 / tool.size as f32))?;
                    fs::write(plus(&to, ".ok"), &f.sha256).map_err(|_| Broken::File)?;
                }
            }
            if !f.bundled { before += f.size; }
        }
        Ok(())
    }
    pub fn remove(&mut self, id: &str) {
        self.here.insert(id.into(), false);
        // The engine is let go before its files are, on its own thread
        let dir = self.folder(id);
        let gone = move || { let _ = fs::remove_dir_all(dir); };
        match self.running.remove(if id == "dict" { "mind" } else { id }) { Some(tx) => { let _ = tx.send(Box::new(move |_| { thread::spawn(move || { thread::sleep(std::time::Duration::from_millis(300)); gone() }); })); } None => gone() }
    }
    /// Lets the engines go. One opens again in well under a second.
    pub fn rest(&mut self) { self.running.retain(|k, _| k == "talk") }

    /// Runs `job` on the engine's thread, opening it first when it is not open.
    pub fn call<T: Send + 'static>(&mut self, id: &str, job: impl FnOnce(&Model) -> Result<T, String> + Send + 'static) -> Told<Result<T, String>> {
        let dir = self.folder(id);
        let tx = self.running.entry(id.into()).or_insert_with(|| {
            let (tx, rx) = mpsc::channel::<Job>();
            let id = id.to_string();
            thread::Builder::new().name(id.clone()).stack_size(8 << 20).spawn(move || { let m = Model::open(&id, &dir); for job in rx { job(&m) } }).expect("thread");
            tx
        });
        let (tell, told) = once();
        let _ = tx.send(Box::new(move |m| tell.tell(match m { Ok(m) => job(m), Err(e) => Err(e.clone()) })));
        told
    }
}

async fn run<T: Send + 'static>(id: &str, job: impl FnOnce(&Model) -> Result<T, String> + Send + 'static) -> Result<T, String> { on(|a| a.tools.call(id, job)).await.unwrap_or_else(|| Err("ended".into())) }
/// Asks the shared scripts. `given` is a list of what they get.
pub async fn ask(name: &'static str, given: Value) -> Value { own("mind", name, given).await }
/// The same scripts once more, so that a call never waits for a dictionary: "talk" keeps calls and answers.
pub async fn own(id: &str, name: &'static str, given: Value) -> Value { let g = given.to_string(); run(id, move |m| m.ask(name, &g)).await.ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null) }
pub async fn lang_of(s: &str) -> String { ask("langOf", serde_json::json!([s])).await.as_str().unwrap_or("ne").into() }
pub async fn say(s: &str, lang: &str, rate: f32) -> Result<Speech, String> { let (s, l) = (s.to_string(), lang.to_string()); run("voice", move |m| m.say(&s, &l, rate)).await }
pub async fn follow(wave: Vec<f32>, expected: String) -> Result<Heard, String> { run("ear", move |m| m.follow(&wave, &expected)).await }
pub async fn translate(id: &str, s: String) -> Result<String, String> { run(id, move |m| m.translate(&s)).await }
pub async fn convert(s: String) -> Result<String, String> { run("keys", move |m| m.convert(&s)).await }
pub async fn choices(s: String) -> Result<Vec<String>, String> { run("keys", move |m| m.choices(&s)).await }
/// Reads a page. `line` hears how far it has come.
pub async fn read_page(rgba: Vec<u8>, w: usize, h: usize, line: &dyn Fn(usize, usize)) -> Result<Value, String> {
    let mut work = Box::pin(run("eye", move |m| m.read(&rgba, w, h)));
    let mut wait = Box::pin(sleep(120.0));
    let s = std::future::poll_fn(|c| loop {
        if let Poll::Ready(r) = work.as_mut().poll(c) { return Poll::Ready(r) }
        if wait.as_mut().poll(c).is_pending() { return Poll::Pending }
        let mut total = 0;
        let n = unsafe { an_eye_progress(&mut total) };
        if total > 0 { line(n.max(0) as usize, total as usize) }
        wait = Box::pin(sleep(90.0));
    }).await?;
    serde_json::from_str(&s).map_err(|e| e.to_string())
}

/// Wakes the window from another thread.
pub type Wake = Arc<dyn Fn() + Send + Sync>;
