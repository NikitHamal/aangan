//! Nepali and English, both ways: on this computer with IndicTrans2, or through MyMemory when the reader allows the network.
use crate::{app::App, net::{quoted, request, Ask}, task::{on, queue}, tools::{self, ask}};
use serde_json::{json, Value};
use std::{collections::{HashMap, VecDeque}, sync::{atomic::{AtomicBool, Ordering}, Arc, Condvar, Mutex, OnceLock}, thread};

const DEFAULT_API: &str = "https://api.mymemory.translated.net/get";
const MAX_IN_FLIGHT: usize = 4;

static API: OnceLock<Mutex<Option<String>>> = OnceLock::new();
/// Overrides the MyMemory endpoint (used by tests and benchmarks).
pub fn set_endpoint(url: Option<String>) { *API.get_or_init(|| Mutex::new(None)).lock().unwrap() = url; }
fn endpoint() -> String { API.get_or_init(|| Mutex::new(None)).lock().unwrap().clone().unwrap_or_else(|| DEFAULT_API.into()) }

struct Limiter { active: Mutex<usize>, cv: Condvar }
struct Permit(&'static Limiter);
impl Limiter {
    fn acquire(&'static self, stop: &AtomicBool) -> Option<Permit> {
        let mut active = self.active.lock().unwrap();
        while *active >= MAX_IN_FLIGHT {
            if stop.load(Ordering::SeqCst) { return None }
            active = self.cv.wait(active).unwrap();
        }
        if stop.load(Ordering::SeqCst) { return None }
        *active += 1;
        Some(Permit(self))
    }
    fn wake(&self) { self.cv.notify_all() }
}
impl Drop for Permit {
    fn drop(&mut self) {
        let mut active = self.0.active.lock().unwrap();
        *active -= 1;
        self.0.cv.notify_one();
    }
}
fn limiter() -> &'static Limiter {
    static LIM: OnceLock<Limiter> = OnceLock::new();
    LIM.get_or_init(|| Limiter { active: Mutex::new(0), cv: Condvar::new() })
}

struct StopOnDrop(Arc<AtomicBool>);
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
        limiter().wake();
    }
}

pub fn target(lang: &str) -> &'static str { if lang == "ne" { "en" } else { "ne" } }
pub fn tool(from: &str) -> &'static str { if from == "ne" { "ne-en" } else { "en-ne" } }
#[derive(Clone, Copy, PartialEq)] pub enum Way { Device, Net }
/// None when the reader has to choose first.
pub fn way(a: &App, from: &str) -> Option<Way> { if a.tools.has(tool(from)) { Some(Way::Device) } else if a.state.online { Some(Way::Net) } else { None } }
/// The key of the message for the reader.
pub type Wrong = &'static str;

fn online(api: &str, text: &str, from: &str) -> Result<String, Wrong> {
    let url = format!("{api}?langpair={from}%7C{}&q={}", target(from), quoted(text));
    let mut all = vec![];
    let r = request(&Ask { url: &url, ..Ask::default() }, &mut |_, b| { all.extend_from_slice(b); all.len() < 1 << 20 }).map_err(|_| "error.net")?;
    if r.code == 429 { return Err("tr.limit.day") }
    let o: Value = serde_json::from_slice(&all).map_err(|_| "error.net")?;
    let status = o["responseStatus"].as_u64().or_else(|| o["responseStatus"].as_str()?.parse().ok()).unwrap_or(0);
    if status == 429 { return Err("tr.limit.day") }
    let s = o["responseData"]["translatedText"].as_str().unwrap_or("");
    if r.code != 200 || status != 200 || s.is_empty() { return Err("error.net") }
    Ok(plain(s))
}
/// Signs that were written for a web page.
fn plain(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]); rest = &rest[i..];
        let Some(end) = rest.find(';').filter(|e| *e < 10) else { out.push('&'); rest = &rest[1..]; continue };
        let name = &rest[1..end];
        let c = match name { "amp" => Some('&'), "lt" => Some('<'), "gt" => Some('>'), "quot" => Some('"'), "apos" => Some('\''), "nbsp" => Some(' '), n => n.strip_prefix('#').and_then(|n| n.strip_prefix(['x', 'X']).map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())).and_then(char::from_u32) };
        match c { Some(c) => { out.push(c); rest = &rest[end + 1..] } None => { out.push('&'); rest = &rest[1..] } }
    }
    out + rest
}
/// The service takes 500 bytes at a time.
fn fits(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![String::new()];
    for w in text.split(' ') { let l = out.last_mut().unwrap(); if !l.is_empty() && l.len() + 1 + w.len() > 480 { out.push(w.into()) } else { if !l.is_empty() { l.push(' ') } l.push_str(w) } }
    out.retain(|s| !s.is_empty());
    out
}

/// Translates a paragraph, sentence by sentence. `part` gets what there is so far.
pub async fn paragraph(text: &str, from: &str, part: &dyn Fn(&str)) -> Result<String, Wrong> {
    let by = on(|a| way(a, from)).ok_or("tr.title")?;
    let word = |v: Value| v.as_str().unwrap_or("").to_string();
    let phrases = ask("phrases", json!([text])).await.as_array().cloned().unwrap_or_default();

    // Offline IndicTrans2 remains strictly sequential because it shares local CPU and model state.
    if by == Way::Device {
        let mut out: Vec<String> = vec![];
        for p in phrases {
            let lead = word(p[0].clone());
            let s = word(ask("plain", json!([p[1], from])).await);
            if s.is_empty() { out.push(lead); continue }
            let key = format!("d{from}{s}");
            let now = match on(|a| a.translated.get(&key).cloned()) {
                Some(s) => s,
                None => {
                    let raw = tools::translate(tool(from), s).await.map_err(|_| "job.failed")?;
                    let s = word(ask("digits", json!([raw, target(from)])).await);
                    on(|a| a.translated.insert(key, s.clone()));
                    s
                }
            };
            out.push(word(ask("digits", json!([lead, target(from)])).await) + &now);
            part(&out.join(" "));
        }
        return Ok(out.join(" "));
    }

    // Online path: pre-split sentences and 480-byte chunks, check cache, and dispatch through bounded concurrency.
    struct Group { key: String, chunks: Vec<Option<String>>, left: usize, slots: Vec<(usize, String)> }
    struct ChunkJob { group: usize, chunk: usize, text: String }

    let total = phrases.len();
    let mut done: Vec<Option<String>> = vec![None; total];
    let mut non_empty: Vec<bool> = vec![false; total];
    let mut groups: Vec<Group> = vec![];
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut jobs: VecDeque<ChunkJob> = VecDeque::new();

    for (i, p) in phrases.into_iter().enumerate() {
        let lead = word(p[0].clone());
        let s = word(ask("plain", json!([p[1], from])).await);
        if s.is_empty() { done[i] = Some(lead); continue }
        non_empty[i] = true;
        let lead_digits = word(ask("digits", json!([lead, target(from)])).await);
        let key = format!("n{from}{s}");
        if let Some(cached) = on(|a| a.translated.get(&key).cloned()) {
            done[i] = Some(lead_digits + &cached);
            continue;
        }
        if let Some(&g) = by_key.get(&key) {
            groups[g].slots.push((i, lead_digits));
            continue;
        }
        let pieces = fits(&s);
        if pieces.is_empty() {
            let translated = word(ask("digits", json!(["", target(from)])).await);
            on(|a| a.translated.insert(key, translated.clone()));
            done[i] = Some(lead_digits + &translated);
            continue;
        }
        let g = groups.len();
        let count = pieces.len();
        for (c, piece) in pieces.into_iter().enumerate() {
            jobs.push_back(ChunkJob { group: g, chunk: c, text: piece });
        }
        by_key.insert(key.clone(), g);
        groups.push(Group { key, chunks: vec![None; count], left: count, slots: vec![(i, lead_digits)] });
    }

    let mut emitted = 0usize;
    let flush = |done: &[Option<String>], emitted: &mut usize| {
        let start = *emitted;
        while *emitted < done.len() && done[*emitted].is_some() { *emitted += 1 }
        if *emitted > start && non_empty[start..*emitted].iter().any(|&x| x) {
            let prefix: Vec<&str> = done[..*emitted].iter().map(|s| s.as_deref().unwrap_or("")).collect();
            part(&prefix.join(" "));
        }
    };
    flush(&done, &mut emitted);

    let pending = jobs.len();
    if pending > 0 {
        let stop = Arc::new(AtomicBool::new(false));
        let _guard = StopOnDrop(stop.clone());
        let shared_jobs = Arc::new(Mutex::new(jobs));
        let (send, mut take) = queue::<(usize, usize, Result<String, Wrong>)>();
        let send = Arc::new(send);
        let api = Arc::new(endpoint());
        let lang = Arc::new(from.to_string());
        let workers = pending.min(MAX_IN_FLIGHT);

        for _ in 0..workers {
            let (jobs, stop, send, api, lang) = (shared_jobs.clone(), stop.clone(), send.clone(), api.clone(), lang.clone());
            thread::spawn(move || {
                while !stop.load(Ordering::SeqCst) && send.open() {
                    let Some(job) = jobs.lock().unwrap().pop_front() else { break };
                    let Some(_permit) = limiter().acquire(&stop) else { break };
                    if stop.load(Ordering::SeqCst) || !send.open() { break }
                    let res = online(&api, &job.text, &lang);
                    let failed = res.is_err();
                    if failed {
                        stop.store(true, Ordering::SeqCst);
                        limiter().wake();
                    }
                    let _ = send.send((job.group, job.chunk, res));
                    if failed { break }
                }
            });
        }
        drop(send);

        let mut received = 0usize;
        while received < pending {
            let Some((g, c, res)) = take.next().await else { return Err("error.net") };
            let text = match res {
                Ok(t) => t,
                Err(e) => {
                    stop.store(true, Ordering::SeqCst);
                    limiter().wake();
                    return Err(e);
                }
            };
            received += 1;
            let grp = &mut groups[g];
            grp.chunks[c] = Some(text);
            grp.left -= 1;
            if grp.left == 0 {
                let raw: Vec<&str> = grp.chunks.iter().map(|s| s.as_deref().unwrap_or("")).collect();
                let translated = word(ask("digits", json!([raw.join(" "), target(from)])).await);
                on(|a| a.translated.insert(grp.key.clone(), translated.clone()));
                for (slot, lead_digits) in &grp.slots {
                    done[*slot] = Some(format!("{lead_digits}{translated}"));
                }
                flush(&done, &mut emitted);
            }
        }
    }

    let out: Vec<String> = done.into_iter().map(Option::unwrap_or_default).collect();
    Ok(out.join(" "))
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_signs_and_cuts_long_text() {
        assert_eq!(super::plain("Ram &amp; Sita&#39;s &unknown; A&B &#x915;"), "Ram & Sita's &unknown; A&B क");
        let long = "नमस्ते ".repeat(100);
        assert!(super::fits(long.trim()).iter().all(|s| s.len() <= 480));
        assert_eq!(super::fits(long.trim()).join(" "), long.trim());
    }
}
