//! What this computer remembers of the reader's choices, and the words of the app.
use serde_json::{json, Value};
use std::{fs, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, OnceLock}, time::{SystemTime, UNIX_EPOCH}};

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

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Look { Auto, Light, Dark }

pub const RATES: [f32; 4] = [0.75, 1.0, 1.25, 1.5];
pub fn next_rate(r: f32) -> f32 { RATES.iter().copied().find(|&x| x > r + 0.001).unwrap_or(RATES[0]) }
pub fn rate_text(r: f32) -> String { format!("{}×", number(r)) }

/// The choices of the reader.
pub struct State { file: PathBuf, pub theme: Look, pub both: bool, pub online: bool, pub rate: f32, pub notify: bool, pub voice: String, pub model: String, pub ready: bool }

impl State {
    pub fn load(dir: &Path) -> State {
        let file = dir.join("state.json");
        let v: Value = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let text = |k: &str, or: &str| v[k].as_str().unwrap_or(or).to_string();
        let rate = v["rate"].as_f64().filter(|r| r.is_finite() && *r > 0.0).map(|r| r as f32).unwrap_or_else(|| if v["slow"] == true { 0.8 } else { 1.0 });
        set_english(v["app"] == "en");
        State { theme: match v["theme"].as_str() { Some("light") => Look::Light, Some("dark") => Look::Dark, _ => Look::Auto }, both: v["both"] == true, online: v["online"] == true, rate, notify: v["notify"] != false, voice: text("voice", "Leda"), model: text("model", "gemini-helium"), ready: v["ready"] == true, file }
    }
    pub fn save(&self) {
        let rate = ((self.rate as f64) * 100.0).round() / 100.0;
        let v = json!({"app": if english() { "en" } else { "ne" }, "theme": self.theme.name(), "both": self.both, "online": self.online, "rate": rate, "notify": self.notify, "voice": self.voice, "model": self.model, "ready": self.ready});
        let _ = write(&self.file, v.to_string().as_bytes());
    }
}
impl Look { pub fn name(self) -> &'static str { match self { Look::Auto => "auto", Look::Light => "light", Look::Dark => "dark" } } }

// The app's own words, from spec/strings.json
static ENGLISH: AtomicBool = AtomicBool::new(false);
pub fn english() -> bool { ENGLISH.load(Ordering::Relaxed) }
pub fn set_english(on: bool) { ENGLISH.store(on, Ordering::Relaxed) }

/// The text for a key in the app's language. Unknown keys come back as they are.
pub fn t(key: &str) -> String { known(key).unwrap_or(key).to_string() }
fn known(key: &str) -> Option<&'static str> {
    static ALL: OnceLock<Value> = OnceLock::new();
    let all = ALL.get_or_init(|| serde_json::from_str(include_str!("../../spec/strings.json")).unwrap());
    all[if english() { "en" } else { "ne" }][key].as_str()
}
/// The same, with its {blanks} filled. One thing may have words of its own.
pub fn tf(key: &str, fill: &[(&str, String)]) -> String {
    let one = fill.iter().any(|(k, v)| *k == "n" && (v == "1" || v == "१"));
    let first = one.then(|| known(&format!("{key}.one"))).flatten().map_or_else(|| t(key), str::to_string);
    fill.iter().fold(first, |s, (k, v)| s.replace(&format!("{{{k}}}"), v))
}
/// Minutes and seconds.
pub fn clock(s: u64) -> String { format!("{}:{}{}", number(s / 60), if s % 60 < 10 { number(0) } else { String::new() }, number(s % 60)) }

/// A number in the digits of the app's language.
pub fn number(n: impl ToString) -> String {
    let s = n.to_string();
    if english() { s } else { s.chars().map(|c| c.to_digit(10).and_then(|d| char::from_u32(0x966 + d)).unwrap_or(c)).collect() }
}
pub fn size_text(n: u64) -> String {
    if n < 1_000_000 { return tf("kb", &[("n", number((n as f64 / 1e3).round().max(1.0)))]) }
    tf("mb", &[("n", number((n as f64 / 1e5).round() / 10.0))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_migration_and_cycling() {
        let dir = std::env::temp_dir().join(format!("aangan-store-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Default when missing
        assert_eq!(State::load(&dir).rate, 1.0);

        // Legacy slow: true migrates to 0.8
        fs::write(dir.join("state.json"), r#"{"app":"en","slow":true}"#).unwrap();
        let mut s = State::load(&dir);
        assert_eq!(s.rate, 0.8);
        assert_eq!(rate_text(s.rate), "0.8×");

        // Cycling from migrated 0.8 advances to 1.0, then 1.25, 1.5, 0.75, 1.0
        assert_eq!(next_rate(0.8), 1.0);
        assert_eq!(next_rate(1.0), 1.25);
        assert_eq!(next_rate(1.25), 1.5);
        assert_eq!(next_rate(1.5), 0.75);
        assert_eq!(next_rate(0.75), 1.0);

        // Persisted numeric rate takes precedence over legacy slow
        s.rate = 1.5;
        s.save();
        assert_eq!(State::load(&dir).rate, 1.5);

        // Localized Nepali digits
        set_english(false);
        assert_eq!(rate_text(0.75), "०.७५×");
        assert_eq!(rate_text(1.0), "१×");
        assert_eq!(rate_text(1.25), "१.२५×");
        assert_eq!(rate_text(1.5), "१.५×");
        set_english(true);

        let _ = fs::remove_dir_all(&dir);
    }
}
