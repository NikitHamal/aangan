//! The shelf: catalog, downloaded packs, and the layers that people add to them.
use crate::{store::{english, now, write}, zip::{self, Zip}};
use serde_json::{json, Map, Value};
use std::{collections::{BTreeMap, HashSet}, fs, io, path::{Path, PathBuf}, sync::Arc};

pub struct Theme { pub id: i64, ne: String, en: String }
impl Theme { pub fn name(&self) -> &str { if english() { &self.en } else { &self.ne } } }

type Texts = BTreeMap<String, String>;
fn text(v: &Value) -> String { v.as_str().unwrap_or("").into() }
fn texts(v: &Value) -> Texts { v.as_object().map(|m| m.iter().map(|(k, v)| (k.clone(), text(v))).collect()).unwrap_or_default() }
pub fn list(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().map(text).collect()).unwrap_or_default() }

#[derive(Clone, Debug)]
pub struct Book { pub id: String, pub title: Texts, pub level: i64, pub theme: i64, pub langs: Vec<String>, pub pages: usize, pub cover: String, pub file: String, pub size: u64, pub sha256: String, pub own: bool }

impl Book {
    fn of(o: &Value) -> Option<Book> {
        Some(Book { id: o["id"].as_str()?.into(), title: texts(&o["title"]), level: o["level"].as_i64().unwrap_or(0), theme: o["theme"].as_i64().unwrap_or(0), langs: list(&o["langs"]), pages: o["pages"].as_u64()? as usize, cover: text(&o["cover"]), file: text(&o["file"]), size: o["size"].as_u64().unwrap_or(0), sha256: text(&o["sha256"]), own: o["own"] == true })
    }
    pub fn name(&self, home: &str) -> &str {
        let of = |l: &str| self.title.get(l).map(String::as_str);
        of(home).or_else(|| self.langs.iter().find(|l| *l == "thl" || *l == "thr").and_then(|l| of(l))).or_else(|| of("ne")).or_else(|| self.title.values().next().map(String::as_str)).unwrap_or("")
    }
    pub fn under(&self, home: &str, school: &str) -> &str {
        let s = self.title.get(school).or_else(|| self.title.get("ne")).map_or("", String::as_str);
        if s == self.name(home) { "" } else { s }
    }
}

pub struct Page { pub image: String, pub w: f32, pub h: f32, pub text: Texts }
/// A downloaded book, open for reading.
pub struct OpenBook { zip: Zip, pub id: String, pub licence: String, pub source: String, pub credits: Value, pub pages: Vec<Page> }
impl OpenBook {
    pub fn picture(&self, n: usize) -> Option<&[u8]> { self.zip.get(&self.pages.get(n)?.image) }
}

#[derive(Clone, Default, Debug)]
pub struct Work { pub text: String, pub audio: bool, pub checked: bool, pub checked_by: String }

/// A language that someone added to a book: texts and recordings, page by page.
#[derive(Clone, Debug)]
pub struct Layer { pub id: String, pub book: String, pub lang: String, pub by: String, pub made: String, pub pages: BTreeMap<usize, Work> }
impl Layer {
    pub fn done(&self) -> usize { self.pages.values().filter(|w| !w.text.is_empty() || w.audio).count() }
    fn json(&self) -> Value {
        let pages: Map<String, Value> = self.pages.iter().map(|(n, w)| (n.to_string(), json!({"text": w.text, "audio": w.audio, "state": if w.checked { "checked" } else { "draft" }, "checkedBy": w.checked_by}))).collect();
        json!({"format": 1, "kind": "layer", "id": self.id, "book": self.book, "lang": self.lang, "by": self.by, "consent": true, "made": self.made, "pages": pages})
    }
    fn of(o: &Value) -> Option<Layer> {
        let pages = o["pages"].as_object()?.iter().filter_map(|(k, w)| Some((k.parse().ok()?, Work { text: text(&w["text"]), audio: w["audio"] == true, checked: w["state"] == "checked", checked_by: text(&w["checkedBy"]) }))).collect();
        let l = Layer { id: text(&o["id"]), book: text(&o["book"]), lang: text(&o["lang"]), by: text(&o["by"]), made: text(&o["made"]), pages };
        (o["kind"] == "layer" && key(&l.id) && key(&l.book)).then_some(l)
    }
}

fn key(s: &str) -> bool { (1..=40).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') }
fn sound(n: usize) -> String { format!("p{:02}.wav", n + 1) }
fn not_a_pack() -> io::Error { io::Error::new(io::ErrorKind::InvalidData, "not a pack") }

pub fn base36(mut n: u64) -> String {
    let mut s = Vec::new();
    while n > 0 { s.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]); n /= 36 }
    s.iter().rev().map(|b| *b as char).collect()
}

pub struct Books { pub dir: PathBuf, pub themes: Vec<Theme>, catalog: Vec<Arc<Book>>, own: Vec<Arc<Book>>, here: HashSet<String>, pub layers: Vec<Layer> }

impl Books {
    /// What is already on this computer. Quick, so that the first screen has its books.
    pub fn load(dir: &Path) -> Books {
        let mut b = Books { dir: dir.into(), themes: vec![], catalog: vec![], own: vec![], here: HashSet::new(), layers: vec![] };
        if let Ok(s) = fs::read_to_string(dir.join("catalog.json")) { b.show(&s); }
        let read = |p: PathBuf| fs::read(p).ok().and_then(|d| serde_json::from_slice::<Value>(&d).ok());
        for f in fs::read_dir(dir.join("book")).into_iter().flatten().flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            if let Some(id) = name.strip_suffix(".aangan") { b.here.insert(id.into()); }
            if name.ends_with(".json") { b.own.extend(read(f.path()).as_ref().and_then(Book::of).map(Arc::new)) }
        }
        for f in fs::read_dir(dir.join("layer")).into_iter().flatten().flatten() { b.layers.extend(read(f.path().join("layer.json")).as_ref().and_then(Layer::of)) }
        b
    }

    /// Takes the catalog's text. False when it is not one.
    pub fn show(&mut self, s: &str) -> bool {
        let Ok(v) = serde_json::from_str::<Value>(s) else { return false };
        let (Some(themes), Some(books)) = (v["themes"].as_array(), v["books"].as_array()) else { return false };
        self.themes = themes.iter().map(|t| Theme { id: t["id"].as_i64().unwrap_or(0), ne: text(&t["ne"]), en: text(&t["en"]) }).collect();
        self.catalog = books.iter().filter_map(Book::of).map(Arc::new).collect();
        true
    }
    pub fn refreshed(&mut self, s: &str) { if self.show(s) { let _ = write(&self.dir.join("catalog.json"), s.as_bytes()); } }

    pub fn all(&self) -> impl Iterator<Item = &Arc<Book>> { self.own.iter().chain(&self.catalog) }
    pub fn book(&self, id: &str) -> Option<Arc<Book>> { self.all().find(|b| b.id == id).cloned() }
    pub fn is_here(&self, id: &str) -> bool { self.here.contains(id) }
    pub fn arrived(&mut self, id: &str) { self.here.insert(id.into()); }
    pub fn pack(&self, id: &str) -> PathBuf { self.dir.join("book").join(format!("{id}.aangan")) }
    fn folder(&self, id: &str) -> PathBuf { self.dir.join("layer").join(id) }

    pub fn langs(&self, b: &Book) -> Vec<String> {
        let mut all = b.langs.clone();
        for l in &self.layers { if l.book == b.id && !all.contains(&l.lang) { all.push(l.lang.clone()) } }
        all
    }
    /// The home language to show: the chosen one, or the one this book has.
    pub fn home_of(&self, b: &Book, home: &str, school: &str) -> String {
        let all = self.langs(b);
        all.iter().find(|l| *l == home).or_else(|| all.iter().find(|l| *l == "thl" || *l == "thr")).or_else(|| all.iter().find(|l| *l != school)).cloned().unwrap_or_default()
    }
    pub fn school_of(&self, b: &Book, home: &str, school: &str) -> String { if self.langs(b).iter().any(|l| l == school) && school != home { school.into() } else { "ne".into() } }

    pub fn open(&self, id: &str) -> Option<OpenBook> {
        let zip = Zip::read(fs::read(self.pack(id)).ok()?).ok()?;
        let info: Value = serde_json::from_slice(zip.get("book.json")?).ok()?;
        let pages: Vec<Page> = info["pages"].as_array()?.iter().map(|p| Page { image: text(&p["image"]), w: p["w"].as_f64().unwrap_or(0.0) as f32, h: p["h"].as_f64().unwrap_or(0.0) as f32, text: texts(&p["text"]) }).collect();
        if pages.is_empty() { return None }
        Some(OpenBook { id: id.into(), licence: text(&info["licence"]), source: text(&info["source"]), credits: info["credits"].clone(), pages, zip })
    }
    pub fn text(&self, b: &OpenBook, n: usize, lang: &str) -> String {
        if let Some(t) = b.pages[n].text.get(lang).filter(|t| !t.is_empty()) { return t.clone() }
        self.best(&b.id, n, lang, |w| !w.text.is_empty()).map(|l| l.pages[&n].text.clone()).unwrap_or_default()
    }
    /// A checked page comes before a draft.
    fn best(&self, book: &str, n: usize, lang: &str, has: impl Fn(&Work) -> bool) -> Option<&Layer> {
        let of = |checked: bool| self.layers.iter().find(|l| l.book == book && l.lang == lang && l.pages.get(&n).is_some_and(|w| has(w) && (w.checked || !checked)));
        of(true).or_else(|| of(false))
    }
    pub fn sound_of(&self, book: &str, n: usize, lang: &str) -> Option<Vec<u8>> { self.read_sound(&self.best(book, n, lang, |w| w.audio)?.id, n) }
    pub fn read_sound(&self, layer: &str, n: usize) -> Option<Vec<u8>> { fs::read(self.folder(layer).join(sound(n))).ok() }
    pub fn save_sound(&self, layer: &str, n: usize, wav: &[u8]) -> io::Result<()> { write(&self.folder(layer).join(sound(n)), wav) }

    pub fn remove(&mut self, id: &str) {
        let _ = fs::remove_file(self.pack(id));
        self.here.remove(id);
        if self.own.iter().any(|b| b.id == id) { self.own.retain(|b| b.id != id); let _ = fs::remove_file(self.dir.join("book").join(format!("{id}.json"))); }
    }

    fn save_own(&mut self, info: &Value, entries: &[(String, Vec<u8>)]) -> io::Result<String> {
        let id = text(&info["id"]);
        let data = zip::write(entries);
        let row = json!({"id": id, "title": info["title"], "level": info["level"], "theme": info["theme"], "langs": info["langs"], "licence": info["licence"], "pages": info["pages"].as_array().map_or(0, Vec::len), "size": data.len(), "own": true});
        let book = Book::of(&row).ok_or_else(not_a_pack)?;
        write(&self.pack(&id), &data)?;
        write(&self.dir.join("book").join(format!("{id}.json")), row.to_string().as_bytes())?;
        self.own.retain(|b| b.id != id);
        self.own.insert(0, Arc::new(book));
        self.here.insert(id.clone());
        Ok(id)
    }
    /// A lesson made on this computer from a photo.
    pub fn add_own(&mut self, title: &str, jpeg: Vec<u8>, w: usize, h: usize, words: &str) -> io::Result<String> {
        let info = json!({"format": 1, "kind": "book", "id": format!("own-{}", base36(now())), "title": {"ne": title}, "level": 0, "theme": 0, "langs": ["ne"], "licence": "", "source": "", "credits": {}, "pages": [{"image": "p01.jpg", "w": w, "h": h, "text": {"ne": words}}]});
        self.save_own(&info, &[("book.json".into(), info.to_string().into_bytes()), ("p01.jpg".into(), jpeg)])
    }

    pub fn save_layer(&mut self, layer: &Layer) {
        let _ = write(&self.folder(&layer.id).join("layer.json"), layer.json().to_string().as_bytes());
        match self.layers.iter_mut().find(|l| l.id == layer.id) { Some(l) => *l = layer.clone(), None => self.layers.push(layer.clone()) }
    }
    pub fn remove_layer(&mut self, id: &str) { let _ = fs::remove_dir_all(self.folder(id)); self.layers.retain(|l| l.id != id) }

    /// One file to send to a phone, another computer or the school server. A lesson from a photo travels with its layer.
    pub fn share(&self, layer: &Layer) -> Vec<u8> {
        let mut entries = vec![("layer.json".to_string(), layer.json().to_string().into_bytes())];
        for (n, w) in &layer.pages { if let (true, Some(wav)) = (w.audio, self.read_sound(&layer.id, *n)) { entries.push((sound(*n), wav)) } }
        if self.book(&layer.book).is_some_and(|b| b.own) { if let Ok(d) = fs::read(self.pack(&layer.book)) { entries.push(("book.aangan".into(), d)) } }
        zip::write(&entries)
    }
    /// Adds a shared file. Returns the id of the book it belongs to.
    pub fn open_shared(&mut self, data: Vec<u8>) -> io::Result<String> {
        let z = Zip::read(data)?;
        if let Some(raw) = z.get("book.json") {
            let info: Value = serde_json::from_slice(raw).map_err(|_| not_a_pack())?;
            if info["kind"] != "book" || !key(info["id"].as_str().unwrap_or("")) { return Err(not_a_pack()) }
            return self.save_own(&info, &z.all().map(|(n, d)| (n.to_string(), d.to_vec())).collect::<Vec<_>>());
        }
        let info: Value = serde_json::from_slice(z.get("layer.json").ok_or_else(not_a_pack)?).map_err(|_| not_a_pack())?;
        let mut layer = Layer::of(&info).ok_or_else(not_a_pack)?;
        if !self.is_here(&layer.book) { if let Some(inner) = z.get("book.aangan") { self.open_shared(inner.to_vec())?; } }
        for (n, w) in &mut layer.pages { if w.audio { w.audio = z.get(&sound(*n)).is_some_and(|wav| self.save_sound(&layer.id, *n, wav).is_ok()) } }
        self.save_layer(&layer);
        Ok(layer.book)
    }
}
