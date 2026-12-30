//! The ways in: photos, a PDF, a link, or text. Each makes a document. Reading print waits until a page is opened.
use crate::{app::App, docs::{Doc, Fresh, Page, Para}, net::{request, Ask}, pdf, task::{away, on}, tools::{self, ask}, ui::{image, parts::need}};
use serde_json::{json, Value};
use std::{cell::RefCell, path::PathBuf, rc::Rc};

/// What went wrong: bad, empty or nolink, which name the message for the reader. "" when they closed the question.
pub type Wrong = &'static str;
pub const MOST: usize = 1700;

pub struct Shot { pub jpeg: Vec<u8>, pub w: usize, pub h: usize }
/// The paper in a photo, laid flat and turned the right way up.
fn photo(d: &[u8]) -> Option<Shot> {
    let r = image::smaller(image::decode(d)?, 3600);
    let (px, w, h) = tools::flat(&r.rgba, r.w, r.h, MOST);
    Some(Shot { jpeg: image::jpeg(&image::Raw { w, h, rgba: px }), w, h })
}
fn is_picture(d: &[u8]) -> bool { d.starts_with(&[0xFF, 0xD8]) || d.starts_with(b"\x89PNG") || d.len() > 12 && d.starts_with(b"RIFF") && &d[8..12] == b"WEBP" }

/// A picture for the teacher: base64 JPEG, small enough to send.
pub async fn small(d: Vec<u8>, most: usize) -> Option<String> { away(move || Some(crate::net::to_base64(&image::jpeg(&image::smaller(image::decode(&d)?, most))))).await }

/// Files from the window or from outside. Several photos become one document.
pub async fn files(paths: Vec<PathBuf>) -> Result<Rc<Doc>, Wrong> {
    let mut all = vec![];
    for p in paths.into_iter().take(60) {
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        all.push((name, away(move || std::fs::metadata(&p).ok().filter(|m| m.is_file() && m.len() < 300 << 20).and_then(|_| std::fs::read(&p).ok())).await.ok_or("bad")?));
    }
    if !all.is_empty() && all.iter().all(|f| is_picture(&f.1)) { return pictures(all.into_iter().map(|f| f.1).collect()).await }
    let mut last = Err("bad");
    for (name, d) in all { last = Ok(one(name, d).await?) }
    last
}
pub async fn pictures(all: Vec<Vec<u8>>) -> Result<Rc<Doc>, Wrong> {
    let shots = away(move || all.iter().map(|d| photo(d)).collect::<Option<Vec<_>>>()).await.ok_or("bad")?;
    add(Fresh { from: "scan", pages: shots.iter().map(|s| Page::new(s.w, s.h)).collect(), pictures: shots.into_iter().map(|s| s.jpeg).collect(), ..Fresh::default() })
}
/// Flattens captured photos and appends them to an existing document. Returns the index of the first added page.
pub async fn append(doc: Rc<Doc>, all: Vec<Vec<u8>>) -> Result<usize, Wrong> {
    if all.is_empty() { return Err("bad") }
    let shots = away(move || all.iter().map(|d| photo(d)).collect::<Option<Vec<_>>>()).await.ok_or("bad")?;
    let pages = shots.iter().map(|s| Page::new(s.w, s.h)).collect();
    let pictures = shots.into_iter().map(|s| s.jpeg).collect();
    on(|a| a.docs.append(&doc, pages, pictures)).map_err(|_| "bad")
}
/// Reads picked image files, flattens them, and appends them to an existing document.
pub async fn append_files(doc: Rc<Doc>, paths: Vec<PathBuf>) -> Result<usize, Wrong> {
    let mut all = vec![];
    for p in paths.into_iter().take(60) {
        let d = away(move || std::fs::metadata(&p).ok().filter(|m| m.is_file() && m.len() < 300 << 20).and_then(|_| std::fs::read(&p).ok())).await.ok_or("bad")?;
        if !is_picture(&d) { return Err("bad") }
        all.push(d);
    }
    if all.is_empty() { return Err("") }
    append(doc, all).await
}
fn add(f: Fresh) -> Result<Rc<Doc>, Wrong> { on(|a| a.docs.add(f)).map_err(|_| "bad") }

async fn one(name: String, d: Vec<u8>) -> Result<Rc<Doc>, Wrong> {
    if d.starts_with(b"%PDF-") { return book(d, &name).await }
    if is_picture(&d) { return pictures(vec![d]).await }
    if d.len() > 4_000_000 || d.iter().take(4000).any(|b| *b == 0) { return Err("bad") }
    let title = name.rsplit_once('.').map_or(name.as_str(), |n| n.0).to_string();
    text(&title, String::from_utf8_lossy(&d).trim_start_matches('\u{FEFF}')).await
}
pub async fn text(title: &str, body: &str) -> Result<Rc<Doc>, Wrong> {
    let paras = ask("typed", json!([body])).await;
    let Some(first) = paras[0]["t"].as_str() else { return Err("bad") };
    let title = if title.is_empty() { short(first).await } else { title.into() };
    let pages = pages_of(paras).await;
    add(Fresh { title, from: "text", pages, ..Fresh::default() })
}
async fn short(s: &str) -> String { ask("short", json!([s])).await.as_str().unwrap_or("").into() }
async fn pages_of(paras: Value) -> Vec<Rc<Page>> { ask("chunks", json!([paras])).await.as_array().map(|a| a.iter().map(|c| Page::written(c.as_array().map(|p| p.iter().map(Para::of).collect()).unwrap_or_default())).collect()).unwrap_or_default() }

fn library(a: &App) -> PathBuf { a.tools.folder("pdf").join("pdfium.dll") }
async fn book(d: Vec<u8>, name: &str) -> Result<Rc<Doc>, Wrong> {
    if !need("pdf", false).await { return Err("") }
    let lib = on(|a| library(a));
    let (n, d) = away(move || (pdf::count(&lib, &d), d)).await;
    let n = n.ok_or("bad")?;
    let name = if name.to_lowercase().ends_with(".pdf") { &name[..name.len() - 4] } else { name };
    let title = short(&name.replace('_', " ")).await;
    add(Fresh { title, from: "pdf", pages: (0..n).map(|_| Page::new(0, 0)).collect(), file: Some(d), ..Fresh::default() })
}

/// Gives a page its picture and its text. False when something is needed first that was not downloaded: `lacks` says what.
pub async fn read(doc: &Rc<Doc>, n: usize, seen: &dyn Fn(), line: &dyn Fn(usize, usize)) -> Result<bool, Wrong> {
    let page = doc.at(n);
    if page.read.get() { return Ok(true) }
    let (picture, file, lib, here) = on(|a| (a.docs.picture(doc, n), a.docs.file(doc), library(a), a.tools.has("pdf")));
    let (px, w, h) = if doc.from == "pdf" {
        if !here { return Ok(false) }
        away(move || {
            let (px, w, h) = pdf::draw(&lib, &std::fs::read(file).ok()?, n, MOST)?;
            let r = image::Raw { w, h, rgba: px };
            if !picture.exists() { crate::store::write(&picture, &image::jpeg(&r)).ok()?; }
            Some((r.rgba, w, h))
        }).await
    } else { away(move || image::decode(&std::fs::read(picture).ok()?).map(|r| (r.rgba, r.w, r.h))).await }.ok_or("bad")?;
    page.w.set(w); page.h.set(h);
    seen();
    if !on(|a| a.tools.has("eye")) { return Ok(false) }
    let lines = tools::read_page(px, w, h, line).await.map_err(|_| "bad")?;
    let paras = ask("paragraphs", json!([lines])).await;
    *page.paras.borrow_mut() = paras.as_array().map(|a| a.iter().map(Para::of).collect()).unwrap_or_default();
    page.read.set(true);
    if doc.title.borrow().trim().is_empty() && !page.paras.borrow().is_empty() { let s = ask("titleOf", json!([paras])).await; if let Some(t) = s.as_str().filter(|x| !x.trim().is_empty()) { *doc.title.borrow_mut() = t.into() } }
    on(|a| a.docs.save(doc));
    Ok(true)
}
/// What reading a page of this document needs and does not have.
pub fn lacks(a: &App, doc: &Doc) -> Option<&'static str> { if doc.from == "pdf" && !a.tools.has("pdf") { Some("pdf") } else if !a.tools.has("eye") { Some("eye") } else { None } }

/// The text at each of these places, or an empty one where nothing answered in time: core/js/online.js says which.
pub async fn gather(places: Value) -> Value {
    away(move || {
        let all: Vec<_> = places.as_array().cloned().unwrap_or_default().into_iter().map(|p| std::thread::spawn(move || {
            for k in ["url", "or"] {
                let Some(url) = p[k].as_str() else { continue };
                let mut all = vec![];
                let r = request(&Ask { url, headers: &[("Accept", "text/html,application/rss+xml,application/xml,*/*;q=0.5")], wait: 7, ..Ask::default() }, &mut |code, b| { all.extend_from_slice(b); code == 200 && all.len() < 3_000_000 });
                if let Ok(r) = r { if r.code == 200 && !all.is_empty() { return json!({"name": p["name"], "url": url, "text": decode(&r.kind, &all).chars().take(200_000).collect::<String>()}) } }
            }
            json!({"name": p["name"], "url": p["url"], "text": ""})
        })).collect();
        all.into_iter().filter_map(|t| t.join().ok()).collect::<Vec<Value>>().into()
    }).await
}

pub async fn link(address: &str) -> Result<Rc<Doc>, Wrong> { reach(address, None).await }
/// An article, without the site around it. With `front`, a page that only leads to articles puts its headlines there, and makes
/// no document.
pub async fn reach(address: &str, front: Option<&RefCell<Value>>) -> Result<Rc<Doc>, Wrong> {
    let s = address.trim();
    let low = s.to_lowercase();
    let url = if low.starts_with("http://") || low.starts_with("https://") { s.to_string() } else { format!("https://{s}") };
    let from = url.clone();
    let (kind, d) = away(move || {
        let (mut all, mut big) = (vec![], false);
        let r = request(&Ask { url: &from, headers: &[("Accept", "text/html,application/pdf;q=0.9,*/*;q=0.5")], ..Ask::default() }, &mut |code, b| { all.extend_from_slice(b); big = all.len() > 40_000_000; code == 200 && !big });
        r.ok().filter(|r| r.code == 200 && !big).map(|r| (r.kind, all))
    }).await.ok_or("nolink")?;
    if d.starts_with(b"%PDF-") { let name = unquoted(url.split(['?', '#']).next().unwrap_or("").rsplit('/').next().unwrap_or("")); return book(d, &name).await }
    let body = decode(&kind, &d);
    if let Some(f) = front { let v = ask("front", json!([body, url])).await; if !v.is_null() { *f.borrow_mut() = v; return Err("") } }
    let found = ask("article", json!([body])).await;
    if found["paras"].as_array().map_or(true, Vec::is_empty) { return Err("empty") }
    let paras: Vec<Value> = tools::list(&found["paras"]).into_iter().map(|t| json!({"t": t})).collect();
    let (title, pages) = (short(found["title"].as_str().unwrap_or("")).await, pages_of(paras.into()).await);
    add(Fresh { title, from: "link", pages, source: Some(url), ..Fresh::default() })
}
fn unquoted(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() { match (b[i], s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())) { (b'%', Some(v)) => { out.push(v); i += 3 } (c, _) => { out.push(c); i += 1 } } }
    String::from_utf8_lossy(&out).into()
}
/// Pages say how they are written in their header or their first lines. Almost all are UTF-8.
fn decode(kind: &str, d: &[u8]) -> String {
    let head: String = d.iter().take(3000).map(|b| char::from(*b)).collect::<String>().to_lowercase();
    let find = |s: &str| s.find("charset=").map(|i| s[i + 8..].trim_start_matches(['"', '\'']).chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect::<String>());
    match find(&kind.to_lowercase()).or_else(|| find(&head)).as_deref() {
        Some("iso-8859-1" | "windows-1252" | "latin1") if std::str::from_utf8(d).is_err() => d.iter().map(|b| char::from(*b)).collect(),
        _ => String::from_utf8_lossy(d).into(),
    }
}
