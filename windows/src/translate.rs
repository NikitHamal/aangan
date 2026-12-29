//! Nepali and English, both ways: on this computer with IndicTrans2, or through MyMemory when the reader allows the network.
use crate::{app::App, net::{quoted, request, Ask}, task::{away, on}, tools::{self, ask}};
use serde_json::{json, Value};

pub fn target(lang: &str) -> &'static str { if lang == "ne" { "en" } else { "ne" } }
pub fn tool(from: &str) -> &'static str { if from == "ne" { "ne-en" } else { "en-ne" } }
#[derive(Clone, Copy, PartialEq)] pub enum Way { Device, Net }
/// None when the reader has to choose first.
pub fn way(a: &App, from: &str) -> Option<Way> { if a.tools.has(tool(from)) { Some(Way::Device) } else if a.state.online { Some(Way::Net) } else { None } }
/// The key of the message for the reader.
pub type Wrong = &'static str;

fn online(text: &str, from: &str) -> Result<String, Wrong> {
    let url = format!("https://api.mymemory.translated.net/get?langpair={from}%7C{}&q={}", target(from), quoted(text));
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
    let mut out: Vec<String> = vec![];
    for p in ask("phrases", json!([text])).await.as_array().cloned().unwrap_or_default() {
        let lead = word(p[0].clone());
        let s = word(ask("plain", json!([p[1], from])).await);
        if s.is_empty() { out.push(lead); continue }
        let key = format!("{}{from}{s}", if by == Way::Device { "d" } else { "n" });
        let now = match on(|a| a.translated.get(&key).cloned()) {
            Some(s) => s,
            None => {
                let raw = if by == Way::Device { tools::translate(tool(from), s).await.map_err(|_| "job.failed")? } else {
                    let mut all = vec![];
                    for f in fits(&s) { let from = from.to_string(); all.push(away(move || online(&f, &from)).await?) }
                    all.join(" ")
                };
                let s = word(ask("digits", json!([raw, target(from)])).await);
                on(|a| a.translated.insert(key, s.clone()));
                s
            }
        };
        out.push(word(ask("digits", json!([lead, target(from)])).await) + &now);
        part(&out.join(" "));
    }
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
