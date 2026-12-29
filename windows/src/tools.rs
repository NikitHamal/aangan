//! The four on-device models. Each downloads when asked for, runs on its own thread and leaves memory when it rests.
use crate::{books::list, net::{Broken, Source}, store::{plus, write}};
use serde_json::Value;
use std::{collections::HashMap, ffi::{c_char, c_int, CStr, CString}, fs, path::{Path, PathBuf}, sync::{mpsc::{self, Sender}, Arc}, thread};

#[repr(C)] struct Raw { _none: [u8; 0] }
extern "C" {
    fn an_voice_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_ear_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_eye_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_keys_open(dir: *const c_char, err: *mut c_char, len: c_int) -> *mut Raw;
    fn an_close(h: *mut Raw);
    fn an_error(h: *const Raw) -> *const c_char;
    fn an_voice_say(h: *mut Raw, text: *const c_char, lang: *const c_char, rate: f32) -> c_int;
    fn an_voice_pcm(h: *const Raw) -> *const i16;
    fn an_voice_marks(h: *const Raw, marks: *mut *const i32) -> c_int;
    fn an_ear_follow(h: *mut Raw, pcm: *const f32, n: c_int, expected: *const c_char, heard: *mut *const u8) -> c_int;
    fn an_ear_text(h: *const Raw) -> *const c_char;
    fn an_eye_read(h: *mut Raw, rgba: *const u8, w: c_int, height: c_int) -> *const c_char;
    fn an_keys_convert(h: *mut Raw, text: *const c_char) -> *const c_char;
    fn an_keys_choices(h: *mut Raw, word: *const c_char) -> *const c_char;
}

pub struct Speech { pub pcm: Vec<i16>, pub marks: Vec<i32> }
pub struct Heard { pub words: Vec<u8>, pub text: String }
#[derive(Clone)]
pub struct PrintLine { pub text: String, pub at: [f32; 4] }

fn c(s: &str) -> CString { CString::new(s.replace('\0', " ")).unwrap() }
unsafe fn text(p: *const c_char) -> Option<String> { (!p.is_null()).then(|| CStr::from_ptr(p).to_string_lossy().into_owned()) }

/// An open model. Stays on the thread that opened it.
pub struct Model(*mut Raw);
impl Drop for Model { fn drop(&mut self) { unsafe { an_close(self.0) } } }
impl Model {
    pub fn open(id: &str, dir: &Path) -> Result<Model, String> {
        let mut err = [0u8; 256];
        let open = match id { "voice" => an_voice_open, "ear" => an_ear_open, "eye" => an_eye_open, _ => an_keys_open };
        let h = unsafe { open(c(&dir.to_string_lossy()).as_ptr(), err.as_mut_ptr().cast(), 256) };
        if h.is_null() { Err(String::from_utf8_lossy(&err).trim_end_matches('\0').into()) } else { Ok(Model(h)) }
    }
    fn wrong(&self) -> String { unsafe { text(an_error(self.0)) }.unwrap_or_default() }

    pub fn say(&self, words: &str, lang: &str, rate: f32) -> Result<Speech, String> {
        unsafe {
            let n = an_voice_say(self.0, c(words).as_ptr(), c(lang).as_ptr(), rate);
            if n < 0 { return Err(self.wrong()) }
            let pcm = if n == 0 { vec![] } else { std::slice::from_raw_parts(an_voice_pcm(self.0), n as usize).to_vec() };
            let mut m = std::ptr::null();
            let k = an_voice_marks(self.0, &mut m);
            Ok(Speech { pcm, marks: if k <= 0 || m.is_null() { vec![] } else { std::slice::from_raw_parts(m, k as usize).to_vec() } })
        }
    }
    pub fn follow(&self, wave: &[f32], expected: &str) -> Result<Heard, String> {
        unsafe {
            let mut p = std::ptr::null();
            let n = an_ear_follow(self.0, wave.as_ptr(), wave.len() as c_int, c(expected).as_ptr(), &mut p);
            if n < 0 { return Err(self.wrong()) }
            Ok(Heard { words: if n == 0 || p.is_null() { vec![] } else { std::slice::from_raw_parts(p, n as usize).to_vec() }, text: text(an_ear_text(self.0)).unwrap_or_default() })
        }
    }
    /// Lines of print, with places as parts of the picture.
    pub fn read(&self, rgba: &[u8], w: usize, h: usize) -> Result<Vec<PrintLine>, String> {
        assert!(rgba.len() >= w * h * 4);
        let s = unsafe { text(an_eye_read(self.0, rgba.as_ptr(), w as c_int, h as c_int)) }.ok_or_else(|| self.wrong())?;
        let v: Value = serde_json::from_str(&s).map_err(|e| e.to_string())?;
        let n = |o: &Value, i: usize, of: usize| o["b"][i].as_f64().unwrap_or(0.0) as f32 / of as f32;
        Ok(v.as_array().map(|a| a.iter().map(|o| PrintLine { text: o["t"].as_str().unwrap_or("").into(), at: [n(o, 0, w), n(o, 1, h), n(o, 2, w), n(o, 3, h)] }).collect()).unwrap_or_default())
    }
    pub fn convert(&self, s: &str) -> Result<String, String> { unsafe { text(an_keys_convert(self.0, c(s).as_ptr())) }.ok_or_else(|| self.wrong()) }
    pub fn choices(&self, s: &str) -> Result<Vec<String>, String> {
        let s = unsafe { text(an_keys_choices(self.0, c(s).as_ptr())) }.ok_or_else(|| self.wrong())?;
        serde_json::from_str::<Value>(&s).map(|v| list(&v)).map_err(|e| e.to_string())
    }
}

#[derive(Clone)] pub struct Part { name: String, parts: Vec<String>, size: u64, sha256: String }
#[derive(Clone)] pub struct Tool { pub id: String, pub credit: String, pub link: String, files: Vec<Part>, pub size: u64 }

type Job = Box<dyn FnOnce(&Result<Model, String>) + Send>;
pub struct Tools { dir: PathBuf, pub list: Vec<Tool>, here: HashMap<String, bool>, running: HashMap<String, Sender<Job>> }

fn read(s: &str) -> Vec<Tool> {
    let v: Value = serde_json::from_str(s).unwrap_or(Value::Null);
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    v["tools"].as_array().map(|a| a.iter().map(|o| Tool { id: text(&o["id"]), credit: text(&o["credit"]), link: text(&o["link"]), size: o["size"].as_u64().unwrap_or(1), files: o["files"].as_array().map(|f| f.iter().map(|p| Part { name: text(&p["name"]), parts: list(&p["parts"]).iter().map(|x| format!("models/{x}")).collect(), size: p["size"].as_u64().unwrap_or(0), sha256: text(&p["sha256"]) }).collect()).unwrap_or_default() }).collect()).unwrap_or_default()
}
fn is_whole(to: &Path, f: &Part) -> bool { fs::metadata(to).is_ok_and(|m| m.len() == f.size) && fs::read_to_string(plus(to, ".ok")).is_ok_and(|s| s == f.sha256) }

impl Tools {
    pub fn load(dir: &Path) -> Tools {
        let mut t = Tools { dir: dir.into(), list: vec![], here: HashMap::new(), running: HashMap::new() };
        if let Ok(s) = fs::read_to_string(dir.join("models.json")) { t.known(&s) }
        t
    }
    pub fn known(&mut self, s: &str) {
        self.list = read(s);
        for tool in &self.list { let dir = self.folder(&tool.id); self.here.insert(tool.id.clone(), tool.files.iter().all(|f| is_whole(&dir.join(&f.name), f))); }
    }
    pub fn fetched(&mut self, s: &str) { let _ = write(&self.dir.join("models.json"), s.as_bytes()); self.known(s) }
    pub fn folder(&self, id: &str) -> PathBuf { self.dir.join("tool").join(id) }
    pub fn has(&self, id: &str) -> bool { self.here.get(id) == Some(&true) }
    pub fn arrived(&mut self, id: &str) { self.here.insert(id.into(), true); }
    pub fn tool(&self, id: &str) -> Option<&Tool> { self.list.iter().find(|t| t.id == id) }

    /// Fetches what is missing. Files that came whole before are kept.
    pub fn download(tool: &Tool, dir: &Path, from: &Source, on: &mut dyn FnMut(f32)) -> Result<(), Broken> {
        let mut before = 0;
        for f in &tool.files {
            let to = dir.join(&f.name);
            if !is_whole(&to, f) {
                from.download(&f.parts, f.size, &f.sha256, &to, &mut |n| on((before + n) as f32 / tool.size as f32))?;
                fs::write(plus(&to, ".ok"), &f.sha256).map_err(|_| Broken::File)?;
            }
            before += f.size;
        }
        Ok(())
    }
    pub fn remove(&mut self, id: &str) {
        self.here.insert(id.into(), false);
        // The model is let go before its files are, on its own thread
        let dir = self.folder(id);
        let gone = move || { let _ = fs::remove_dir_all(dir); };
        match self.running.remove(id) { Some(tx) => { let _ = tx.send(Box::new(move |_| { thread::spawn(move || { thread::sleep(std::time::Duration::from_millis(300)); gone() }); })); } None => gone() }
    }
    /// Lets every model go. A tool opens again in well under a second.
    pub fn rest(&mut self) { self.running.clear() }

    /// Runs `job` on the tool's thread, opening the model first when it is not open.
    pub fn run(&mut self, id: &str, job: impl FnOnce(&Result<Model, String>) + Send + 'static) {
        let dir = self.folder(id);
        let tx = self.running.entry(id.into()).or_insert_with(|| {
            let (tx, rx) = mpsc::channel::<Job>();
            let id = id.to_string();
            thread::Builder::new().name(id.clone()).stack_size(8 << 20).spawn(move || { let m = Model::open(&id, &dir); for job in rx { job(&m) } }).expect("thread");
            tx
        });
        let _ = tx.send(Box::new(job));
    }
}

/// Wakes the window from another thread.
pub type Wake = Arc<dyn Fn() + Send + Sync>;
