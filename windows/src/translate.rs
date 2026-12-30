//! Nepali and English, both ways: on this computer with IndicTrans2, or through MyMemory when the reader allows the network.
use crate::{app::App, net::{request, Ask}, task::{away, on}, tools::{self, ask}};
use serde_json::{json, Value};

pub fn target(lang: &str) -> &'static str { if lang == "ne" { "en" } else { "ne" } }
pub fn tool(from: &str) -> &'static str { if from == "ne" { "ne-en" } else { "en-ne" } }
#[derive(Clone, Copy, PartialEq)] pub enum Way { Device, Net }
/// None when the reader has to choose first.
pub fn way(a: &App, from: &str) -> Option<Way> { if a.tools.has(tool(from)) { Some(Way::Device) } else if a.state.online { Some(Way::Net) } else { None } }
/// The key of the message for the reader.
pub type Wrong = &'static str;

async fn online(text: &str, from: &str) -> Result<String, Wrong> {
    let url = ask("onlineUrl", json!([text, from])).await.as_str().unwrap_or("").to_string();
    let (code, body) = away(move || {
        let mut all = vec![];
        request(&Ask { url: &url, ..Ask::default() }, &mut |_, b| { all.extend_from_slice(b); all.len() < 1 << 20 })
            .map(|r| (r.code, String::from_utf8_lossy(&all).into_owned()))
    }).await.map_err(|_| "error.net")?;
    let got = ask("onlineRead", json!([code, body])).await;
    if let Some(e) = got["error"].as_str() { return Err(if e == "limit" { "tr.limit.day" } else { "error.net" }) }
    got["text"].as_str().map(Into::into).ok_or("error.net")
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
                    for f in tools::list(&ask("fits", json!([&s])).await) { all.push(online(&f, from).await?) }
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
    use crate::tools::{list, Model};
    use serde_json::{json, Value};

    #[test]
    fn reads_signs_and_cuts_long_text() {
        let m = Model::open("mind", std::path::Path::new(".")).unwrap();
        let ask = |name: &str, given: Value| -> Value { serde_json::from_str(&m.ask(name, &given.to_string()).unwrap()).unwrap() };
        let body = json!({ "responseStatus": 200, "responseData": { "translatedText": "Ram &amp; Sita&#39;s &mdash; &ldquo;hi&rdquo;&hellip; &unknown; A&B &#x915;" } }).to_string();
        assert_eq!(ask("onlineRead", json!([200, body]))["text"], "Ram & Sita's — “hi”… &unknown; A&B क");
        assert_eq!(ask("onlineRead", json!([429, ""])), json!({ "error": "limit" }));
        assert_eq!(ask("onlineRead", json!([200, "{\"responseStatus\":429}"])), json!({ "error": "limit" }));
        assert_eq!(ask("onlineRead", json!([500, ""])), json!({ "error": "net" }));
        assert_eq!(ask("onlineUrl", json!(["नमस्ते & hi", "ne"])), "https://api.mymemory.translated.net/get?langpair=ne%7Cen&q=%E0%A4%A8%E0%A4%AE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%87%20%26%20hi");
        let long = "नमस्ते ".repeat(100);
        let chunks = list(&ask("fits", json!([long.trim()])));
        assert!(chunks.iter().all(|s| s.len() <= 480));
        assert_eq!(chunks.join(" "), long.trim());
        let huge = "क".repeat(200);
        assert_eq!(list(&ask("fits", json!([&huge]))), vec![huge]);
    }
}
