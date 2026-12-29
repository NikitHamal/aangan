//! What this computer remembers: choices, reading progress and nothing about who is reading.
use serde_json::{json, Map, Value};
use std::{collections::HashMap, fs, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, OnceLock}, time::{SystemTime, UNIX_EPOCH}};

pub fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64) }

/// The path with something added to its name.
pub fn plus(path: &Path, end: &str) -> PathBuf { let mut s = path.as_os_str().to_owned(); s.push(end); s.into() }

/// Writes beside the file first, so that a power cut never leaves half of one.
pub fn write(path: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() { fs::create_dir_all(dir)? }
    let half = plus(path, ".part");
    fs::write(&half, data)?;
    fs::rename(&half, path)
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Progress { pub page: usize, pub done: bool, pub rounds: u32, pub best: usize, pub at: u64 }

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Look { Auto, Light, Dark }

pub struct State {
    file: PathBuf,
    pub home: String,
    pub school: String,
    pub level: i64,
    pub theme: Look,
    pub bridge: i64,
    pub server: String,
    pub ready: bool,
    books: HashMap<String, Progress>,
}

impl State {
    pub fn load(dir: &Path) -> State {
        let file = dir.join("state.json");
        let v: Value = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let text = |k: &str, or: &str| v[k].as_str().unwrap_or(or).to_string();
        set_english(v["app"] == "en");
        let books = v["books"].as_object().map(|m| m.iter().map(|(id, p)| (id.clone(), Progress { page: p["page"].as_u64().unwrap_or(0) as usize, done: p["done"] == true, rounds: p["rounds"].as_u64().unwrap_or(0) as u32, best: p["best"].as_u64().unwrap_or(0) as usize, at: p["at"].as_u64().unwrap_or(0) })).collect()).unwrap_or_default();
        State { home: text("home", "thl"), school: text("school", "ne"), level: v["level"].as_i64().unwrap_or(0), theme: match v["theme"].as_str() { Some("light") => Look::Light, Some("dark") => Look::Dark, _ => Look::Auto }, bridge: v["bridge"].as_i64().unwrap_or(2).clamp(1, 4), server: text("server", ""), ready: v["ready"] == true, books, file }
    }

    pub fn save(&self) {
        let books: Map<String, Value> = self.books.iter().map(|(id, p)| (id.clone(), json!({"page": p.page, "done": p.done, "rounds": p.rounds, "best": p.best, "at": p.at}))).collect();
        let v = json!({"app": if english() { "en" } else { "ne" }, "home": self.home, "school": self.school, "level": self.level, "theme": match self.theme { Look::Auto => "auto", Look::Light => "light", Look::Dark => "dark" }, "bridge": self.bridge, "server": self.server, "ready": self.ready, "books": books});
        let _ = write(&self.file, v.to_string().as_bytes());
    }

    pub fn progress(&self, id: &str) -> Progress { self.books.get(id).copied().unwrap_or_default() }
    pub fn note(&mut self, id: &str, change: impl FnOnce(&mut Progress)) {
        let p = self.books.entry(id.into()).or_default();
        change(p);
        p.at = now();
        self.save();
    }
    pub fn pick_home(&mut self, lang: &str) { self.home = lang.into(); self.school = if lang == "ne" { "en" } else { "ne" }.into(); self.save() }
}

// The app's own words, from spec/strings.json
static ENGLISH: AtomicBool = AtomicBool::new(false);
pub fn english() -> bool { ENGLISH.load(Ordering::Relaxed) }
pub fn set_english(on: bool) { ENGLISH.store(on, Ordering::Relaxed) }

/// The text for a key in the app's language. Unknown keys come back as they are, such as the name of an added language.
pub fn t(key: &str) -> String {
    static ALL: OnceLock<Value> = OnceLock::new();
    let all = ALL.get_or_init(|| serde_json::from_str(include_str!("../../spec/strings.json")).unwrap());
    all[if english() { "en" } else { "ne" }][key].as_str().unwrap_or(key).to_string()
}
/// The same, with its {blanks} filled.
pub fn tf(key: &str, fill: &[(&str, String)]) -> String { fill.iter().fold(t(key), |s, (k, v)| s.replace(&format!("{{{k}}}"), v)) }

/// A number in the digits of the app's language.
pub fn number(n: impl ToString) -> String {
    let s = n.to_string();
    if english() { s } else { s.chars().map(|c| c.to_digit(10).and_then(|d| char::from_u32(0x966 + d)).unwrap_or(c)).collect() }
}
pub fn size_text(n: u64) -> String {
    if n < 1_000_000 { return tf("kb", &[("n", number((n as f64 / 1e3).round().max(1.0)))]) }
    tf("mb", &[("n", number((n as f64 / 1e5).round() / 10.0))])
}
