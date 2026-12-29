//! What a reader brought in, and the words they keep. doc/<id>/ holds doc.json, p0.jpg and so on, and file.pdf, in the same
//! form as the web and Android apps keep them.
use crate::store::{now, write};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, fs, path::{Path, PathBuf}, rc::Rc};

/// A paragraph: its text, where it stands on the picture (left, top, width, height), and its translation.
#[derive(Default)] pub struct Para { pub text: String, pub at: Option<[f32; 4]>, pub tr: RefCell<Option<String>> }
impl Para {
    pub fn of(o: &Value) -> Rc<Para> { Rc::new(Para { text: o["t"].as_str().unwrap_or("").into(), at: o["b"].as_array().filter(|b| b.len() == 4).map(|b| [0, 1, 2, 3].map(|i| b[i].as_f64().unwrap_or(0.0) as f32)), tr: RefCell::new(o["tr"].as_str().filter(|s| !s.is_empty()).map(Into::into)) }) }
    pub fn tr(&self) -> Option<String> { self.tr.borrow().clone() }
}
#[derive(Default)] pub struct Page { pub w: Cell<usize>, pub h: Cell<usize>, pub read: Cell<bool>, pub paras: RefCell<Vec<Rc<Para>>>, pub note: RefCell<String> }
impl Page {
    pub fn new(w: usize, h: usize) -> Rc<Page> { Rc::new(Page { w: Cell::new(w), h: Cell::new(h), ..Page::default() }) }
    pub fn written(paras: Vec<Rc<Para>>) -> Rc<Page> { Rc::new(Page { read: Cell::new(true), paras: RefCell::new(paras), ..Page::default() }) }
    pub fn text(&self) -> String { self.paras.borrow().iter().map(|p| p.text.as_str()).collect::<Vec<_>>().join("\n") }
    pub fn paras(&self) -> Vec<Rc<Para>> { self.paras.borrow().clone() }
}
/// from is scan, pdf, link or text.
pub struct Doc { pub id: String, pub title: RefCell<String>, pub from: String, pub source: Option<String>, pub at: u64, pub open: Cell<u64>, pub page: Cell<usize>, pub sample: bool, pages: RefCell<Vec<Rc<Page>>> }
impl Doc {
    pub fn name(&self) -> String { let t = self.title.borrow(); if t.is_empty() { day(self.at) } else { t.clone() } }
    pub fn pages(&self) -> Vec<Rc<Page>> { self.pages.borrow().clone() }
    pub fn count(&self) -> usize { self.pages.borrow().len() }
    pub fn at(&self, n: usize) -> Rc<Page> { self.pages.borrow()[n].clone() }
    pub fn pictured(&self) -> bool { self.from == "scan" || self.from == "pdf" }
}

/// Year, month and day of a time in milliseconds.
pub fn date(ms: u64) -> (i64, usize, u64) {
    let days = (ms / 86_400_000) as i64 + 719_468;
    let era = days.div_euclid(146_097);
    let d = days.rem_euclid(146_097);
    let y = (d - d / 1460 + d / 36_524 - d / 146_096) / 365;
    let n = d - (365 * y + y / 4 - y / 100);
    let m = (5 * n + 2) / 153;
    let month = if m < 10 { m + 3 } else { m - 9 };
    (y + era * 400 + i64::from(month <= 2), month as usize, (n - (153 * m + 2) / 5 + 1) as u64)
}
pub const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
fn day(ms: u64) -> String { let (_, m, d) = date(ms); format!("{d} {}", MONTHS[m - 1]) }

pub struct Docs { root: PathBuf, all: Vec<Rc<Doc>> }
#[derive(Default)] pub struct Fresh { pub title: String, pub from: &'static str, pub pages: Vec<Rc<Page>>, pub source: Option<String>, pub pictures: Vec<Vec<u8>>, pub file: Option<Vec<u8>>, pub sample: bool }

impl Docs {
    pub fn load(dir: &Path) -> Docs {
        let root = dir.join("doc");
        let all = fs::read_dir(&root).into_iter().flatten().flatten().filter_map(|d| read(&serde_json::from_slice(&fs::read(d.path().join("doc.json")).ok()?).ok()?)).collect();
        Docs { root, all }
    }
    pub fn list(&self) -> Vec<Rc<Doc>> { let mut l = self.all.clone(); l.sort_by_key(|d| std::cmp::Reverse(d.open.get().max(d.at))); l }
    pub fn count(&self) -> usize { self.all.len() }
    pub fn find(&self, id: &str) -> Option<Rc<Doc>> { self.all.iter().find(|d| d.id == id).cloned() }
    pub fn picture(&self, d: &Doc, n: usize) -> PathBuf { self.root.join(&d.id).join(format!("p{n}.jpg")) }
    pub fn file(&self, d: &Doc) -> PathBuf { self.root.join(&d.id).join("file.pdf") }

    pub fn save(&self, d: &Doc) {
        if self.find(&d.id).is_none() { return }
        let pages: Vec<Value> = d.pages.borrow().iter().map(|p| json!({"state": if p.read.get() { "read" } else { "new" }, "w": p.w.get(), "h": p.h.get(), "note": *p.note.borrow(), "paras": p.paras.borrow().iter().map(|x| { let mut o = json!({"t": x.text}); if let Some(b) = x.at { o["b"] = json!(b) } if let Some(t) = &*x.tr.borrow() { o["tr"] = json!(t) } o }).collect::<Vec<_>>()})).collect();
        let v = json!({"id": d.id, "title": *d.title.borrow(), "from": d.from, "source": d.source, "at": d.at, "open": d.open.get(), "page": d.page.get(), "sample": d.sample, "pages": pages});
        let _ = write(&self.root.join(&d.id).join("doc.json"), v.to_string().as_bytes());
    }
    pub fn add(&mut self, f: Fresh) -> std::io::Result<Rc<Doc>> {
        let mut at = now();
        while self.all.iter().any(|d| d.id == at.to_string()) { at += 1 }
        let d = Rc::new(Doc { id: at.to_string(), title: RefCell::new(f.title), from: f.from.into(), source: f.source, at, open: Cell::new(0), page: Cell::new(0), sample: f.sample, pages: RefCell::new(f.pages) });
        for (i, b) in f.pictures.iter().enumerate() { write(&self.picture(&d, i), b)? }
        if let Some(b) = f.file { write(&self.file(&d), &b)? }
        self.all.push(d.clone());
        self.save(&d);
        Ok(d)
    }
    pub fn remove(&mut self, d: &Doc) { self.all.retain(|x| x.id != d.id); let _ = fs::remove_dir_all(self.root.join(&d.id)); }
}
fn read(o: &Value) -> Option<Rc<Doc>> {
    let text = |k: &str| o[k].as_str().unwrap_or("").to_string();
    let n = |v: &Value| v.as_u64().unwrap_or(0);
    let pages: Vec<_> = o["pages"].as_array()?.iter().map(|p| Rc::new(Page { w: Cell::new(n(&p["w"]) as usize), h: Cell::new(n(&p["h"]) as usize), read: Cell::new(p["state"] == "read"), note: RefCell::new(p["note"].as_str().unwrap_or("").into()), paras: RefCell::new(p["paras"].as_array().map(|a| a.iter().map(Para::of).collect()).unwrap_or_default()) })).collect();
    if pages.is_empty() { return None }
    Some(Rc::new(Doc { id: o["id"].as_str()?.into(), title: RefCell::new(text("title")), from: text("from"), source: o["source"].as_str().map(Into::into), at: n(&o["at"]), open: Cell::new(n(&o["open"])), page: Cell::new((n(&o["page"]) as usize).min(pages.len() - 1)), sample: o["sample"] == true, pages: RefCell::new(pages) }))
}

#[derive(Clone, Default)] pub struct Word { pub word: String, pub means: String, pub sentence: String, pub lang: String, pub step: usize, pub due: u64, pub at: u64 }
const DAY: u64 = 86_400_000;
const STEPS: [u64; 6] = [0, 1, 3, 7, 16, 35];
/// Words a reader saved, and when to ask for them again. Right answers push a word further away; a miss brings it back.
pub struct Words { file: PathBuf, all: Vec<Word> }
impl Words {
    pub fn load(dir: &Path) -> Words {
        let file = dir.join("words.json");
        let v: Value = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let text = |o: &Value, k: &str| o[k].as_str().unwrap_or("").to_string();
        let all = v.as_array().map(|a| a.iter().map(|o| Word { word: text(o, "word"), means: text(o, "means"), sentence: text(o, "sentence"), lang: text(o, "lang"), step: (o["step"].as_u64().unwrap_or(0) as usize).min(STEPS.len() - 1), due: o["due"].as_u64().unwrap_or(0), at: o["at"].as_u64().unwrap_or(0) }).collect()).unwrap_or_default();
        Words { file, all }
    }
    fn save(&self) { let v: Vec<Value> = self.all.iter().map(|w| json!({"word": w.word, "means": w.means, "sentence": w.sentence, "lang": w.lang, "step": w.step, "due": w.due, "at": w.at})).collect(); let _ = write(&self.file, Value::from(v).to_string().as_bytes()); }
    pub fn list(&self) -> Vec<Word> { let mut l = self.all.clone(); l.sort_by_key(|w| std::cmp::Reverse(w.at)); l }
    pub fn has(&self, word: &str) -> bool { self.all.iter().any(|w| w.word == word) }
    pub fn due(&self) -> Vec<Word> { let n = now(); let mut l: Vec<_> = self.all.iter().filter(|w| w.due <= n).cloned().collect(); l.sort_by_key(|w| (w.due, w.at)); l.truncate(12); l }
    pub fn cram(&self) -> Vec<Word> { let mut l = self.all.clone(); l.sort_by_key(|w| (w.due, w.at)); l.truncate(12); l }
    pub fn add(&mut self, w: Word) { if !self.has(&w.word) { self.all.push(Word { at: now(), ..w }); self.save() } }
    pub fn remove(&mut self, word: &str) { self.all.retain(|w| w.word != word); self.save() }
    pub fn answer(&mut self, word: &str, right: bool) { self.answer_with(word, right, false) }
    pub fn answer_cram(&mut self, word: &str, right: bool) { self.answer_with(word, right, true) }
    fn answer_with(&mut self, word: &str, right: bool, cram: bool) {
        let n = now();
        let mut changed = false;
        for w in self.all.iter_mut().filter(|w| w.word == word) {
            if cram && w.due > n { continue }
            w.step = if right { (w.step + 1).min(STEPS.len() - 1) } else { 0 };
            w.due = n + if right { STEPS[w.step] * DAY - DAY / 4 } else { 0 };
            changed = true;
        }
        if changed { self.save(); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn knows_the_calendar() { assert_eq!(date(0), (1970, 1, 1)); assert_eq!(date(1_709_164_800_000), (2024, 2, 29)); assert_eq!(date(1_798_588_800_000), (2026, 12, 30)); }
    #[test]
    fn keeps_what_was_brought_and_asks_words_again() {
        let dir = std::env::temp_dir().join(format!("aangan-docs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut d = Docs::load(&dir);
        let p = Para::of(&json!({"t": "नमस्ते", "b": [1, 2, 3, 4]}));
        let doc = d.add(Fresh { title: "One".into(), from: "scan", pages: vec![Page::written(vec![p.clone()])], pictures: vec![vec![1, 2]], ..Fresh::default() }).unwrap();
        *p.tr.borrow_mut() = Some("Hello".into());
        d.save(&doc);
        let again = Docs::load(&dir);
        let x = &again.list()[0];
        assert_eq!((x.name(), x.at(0).paras()[0].tr(), x.at(0).paras()[0].at), ("One".into(), Some("Hello".into()), Some([1.0, 2.0, 3.0, 4.0])));
        d.remove(&doc);
        assert_eq!(Docs::load(&dir).count(), 0);
        let mut w = Words::load(&dir);
        w.add(Word { word: "पानी".into(), means: "water".into(), ..Word::default() });
        assert_eq!(w.due().len(), 1);
        w.answer("पानी", true);
        assert_eq!((w.due().len(), Words::load(&dir).list()[0].step), (0, 1));
        w.answer("पानी", false);
        assert_eq!(w.due().len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cram_preserves_future_schedule_and_updates_due_words() {
        let dir = std::env::temp_dir().join(format!("aangan-cram-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let n = now();
        let future_due = n + 3 * DAY;
        let mut w = Words::load(&dir);
        w.add(Word { word: "future_late".into(), means: "later".into(), step: 3, due: n + 7 * DAY, ..Word::default() });
        w.add(Word { word: "future_soon".into(), means: "soon".into(), step: 2, due: future_due, ..Word::default() });
        w.add(Word { word: "due_now".into(), means: "now".into(), step: 0, due: 0, ..Word::default() });
        for i in 0..12 {
            w.add(Word { word: format!("extra_{i}"), means: "extra".into(), step: 4, due: n + (10 + i as u64) * DAY, ..Word::default() });
        }

        // cram() caps at 12, prioritizing due words first and then earliest scheduled words
        let round = w.cram();
        assert_eq!(round.len(), 12);
        assert_eq!(round[0].word, "due_now");
        assert_eq!(round[1].word, "future_soon");
        assert_eq!(round[2].word, "future_late");

        // Answering a future-scheduled word in cram mode (right or wrong) leaves step & due unchanged in words.json
        w.answer_cram("future_soon", true);
        w.answer_cram("future_soon", false);
        let reloaded = Words::load(&dir);
        let saved_future = reloaded.list().into_iter().find(|x| x.word == "future_soon").unwrap();
        assert_eq!(saved_future.step, 2);
        assert_eq!(saved_future.due, future_due);

        // Answering a due word in cram mode updates its step and due via the standard schedule
        w.answer_cram("due_now", true);
        let reloaded = Words::load(&dir);
        let saved_due = reloaded.list().into_iter().find(|x| x.word == "due_now").unwrap();
        assert_eq!(saved_due.step, 1);
        assert!(saved_due.due > n);

        let _ = fs::remove_dir_all(&dir);
    }
}
