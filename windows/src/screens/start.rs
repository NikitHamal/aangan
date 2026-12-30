//! The first start: one screen. What Aangan does, the language it speaks, and straight in. Tools, camera and microphone are asked for
//! when they are first needed, and not here.
use super::*;
use crate::{app::*, docs::{Fresh, Page, Para}, store::*, ui::{canvas::*, kit::*, text::*}};
use serde_json::Value;
use std::{cell::{Cell, RefCell}, rc::Rc};

const PAPER: &[u8] = include_bytes!("../../../web/art/sample.jpg");
fn all() -> &'static Value { static S: std::sync::OnceLock<Value> = std::sync::OnceLock::new(); S.get_or_init(|| serde_json::from_str(include_str!("../../../spec/sample/samples.json")).unwrap()) }

/// The sample pages, as the shelf shows them: name, what it is about, and the picture on the cover.
pub struct Sample { pub title: String, pub about: String, pub cover: &'static str }
fn cover(id: &str) -> &'static str { match id { "water-cycle" => "c-water", "sudurpashchim" => "c-place", _ => "c-parts" } }
pub fn samples() -> Vec<Sample> {
    let s = |v: &Value| v.as_str().unwrap_or("").to_string();
    all()["pages"].as_array().into_iter().flatten().map(|o| Sample { title: s(&o[if english() { "titleEn" } else { "title" }]), about: s(&o["subject"][if english() { "en" } else { "ne" }]), cover: cover(o["id"].as_str().unwrap_or("")) }).collect()
}
/// The picture on the cover of a sample page that was opened before.
pub fn cover_of(d: &crate::docs::Doc) -> Option<&'static str> { if d.pictured() || !d.sample { return None } all()["pages"].as_array().into_iter().flatten().find(|o| o["title"] == d.title.borrow().as_str()).map(|o| cover(o["id"].as_str().unwrap_or(""))) }

fn done(app: &mut App) { app.state.ready = true; app.state.save(); app.go(View::Pages) }
/// Opens the first sample page.
pub fn open_sample(app: &mut App) { open(app, 0) }
/// Opens a sample page as a document. Its translation comes with it.
pub fn open(app: &mut App, n: usize) {
    let o = &all()["pages"][n];
    let title = o["title"].as_str().unwrap_or("");
    let pictured = o["image"].is_string();
    let doc = app.docs.list().into_iter().find(|d| d.sample && *d.title.borrow() == title).map(Ok).unwrap_or_else(|| {
        let size = |k: &str| Cell::new(o[k].as_u64().unwrap_or(0) as usize);
        let paras = o["paras"].as_array().into_iter().flatten().map(|p| { let x = Para::of(p); *x.tr.borrow_mut() = p["en"].as_str().map(Into::into); x }).collect();
        let page = Rc::new(Page { w: size("w"), h: size("h"), read: Cell::new(true), paras: RefCell::new(paras), ..Page::default() });
        app.docs.add(Fresh { title: title.into(), from: if pictured { "scan" } else { "text" }, pages: vec![page], pictures: if pictured { vec![PAPER.to_vec()] } else { vec![] }, sample: true, ..Fresh::default() })
    });
    done(app);
    match doc { Ok(d) => pages::show(app, &d, Some(0)), Err(_) => app.say(t("error.file")) }
}

/// A line of the sample page in the app's language, read word by word.
fn spoken(app: &mut App) -> El {
    let p = app.p;
    let o = &all()["pages"][0]["paras"][1];
    let (s, end) = if english() { (o["en"].as_str().unwrap_or(""), '.') } else { (o["t"].as_str().unwrap_or(""), '।') };
    let s = s.split_inclusive(end).next().unwrap_or("").trim().to_string();
    let words: Vec<(usize, usize)> = s.split(' ').scan(0, |at, w| { let a = *at; *at += w.len() + 1; Some((a, a + w.len())) }).collect();
    let since = if app.ui.still { -1.0 } else { app.ui.live = true; app.ui.since(id("spoken")) - 900.0 };
    let n = words.len() + 5;
    let now = if since < 0.0 { usize::MAX } else { (since / 330.0) as usize % n };
    let marks = words.get(now).map(|w| (w.0, w.1, p.voice.tide)).into_iter().collect();
    let mut e = text(s, BODY.at(if app.ui.w < 420.0 { 14.0 } else { 16.0 }, 1.6), p.ink);
    if let Kind::Text { marks: m, .. } = &mut e.kind { *m = marks }
    row(14.0, vec![stack(vec![icon("speaker", p.voice.ink, 20.0)]).mid().size(40.0, 40.0).fill(p.voice.fill, 20.0), e.grow()]).full().pads([14.0, 12.0, 30.0, 12.0]).fill(p.sheet, 18.0).fold(20.0, p.blue.deep, p.blue.fill)
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let (w, h, g) = (app.ui.w, app.ui.h, app.ui.gutter());
    let side = w >= 820.0 && h >= 420.0;
    let mut art = vec![app.plate("yard-tall").grow()];
    if h >= 560.0 { let s = spoken(app); art.push(stack(vec![s.most(520.0)]).mid().full()) }
    let pad = if side { 28.0 } else { 14.0 };
    let art = col(8.0, art).full().tall().pads([pad, pad * 0.6, pad, pad]).fill(p.blue.fill, 26.0);

    let big = if side { (w * 0.034).clamp(32.0, 50.0) } else if h < 640.0 { 25.0 } else { 30.0 };
    let title = text(t("hello.title"), TITLE.at(big, if english() { 1.14 } else { 1.34 }), p.ink);
    let words = col(12.0, vec![title.arrive(&mut app.ui, id("start title"), 1), text(t("hello.text"), BODY.at(if side { 17.0 } else { 15.0 }, 1.55), p.second).most(match (english(), side) { (true, true) => 335.0, (true, false) => 295.0, _ => 420.0 }).arrive(&mut app.ui, id("start text"), 2)]);
    // The language is the one thing worth asking here
    let tongues = [(true, "English"), (false, "नेपाली")].into_iter().map(|(v, name)| {
        let on = english() == v;
        let mark = stack(if on { vec![icon("check", p.ground, 14.0)] } else { vec![] }).mid().size(22.0, 22.0).fill(if on { p.ink } else { CLEAR }, 11.0).border(1.0, if on { p.ink } else { p.strong });
        row(10.0, vec![text(name, NAME, p.ink).grow(), mark]).full().high(54.0).pad(18.0, 0.0).fill(if on { p.amber.fill } else { p.surface }, 18.0).border(1.0, if on { p.amber.deep } else { CLEAR }).named(name).on(&mut app.ui, id(("tongue", v)), move |a| { set_english(v); a.state.save(); a.ui.live = true }).grow()
    }).collect();
    let tongues = row(8.0, tongues).full().most(420.0).arrive(&mut app.ui, id("start tongues"), 3);
    let start = app.button(id("start"), t("hello.start"), Btn::Gold, None, done).least(132.0, 50.0);
    let sample = app.button(id("sample"), t("four.sample"), Btn::Quiet, None, open_sample).least(0.0, 50.0);
    let acts = flow(6.0, 6.0, vec![start, sample]).arrive(&mut app.ui, id("start acts"), 4);
    let mark = row(10.0, vec![look::logo(34.0, &p), text(t("app"), HEAD, p.ink)]);
    let come = app.ui.enter(id("start art"), 80.0, 900.0);
    let art = art.fade(come);

    if side {
        let words = col(0.0, vec![mark, stack(vec![]).grow(), col(26.0, vec![words, tongues, acts]).full(), stack(vec![]).grow(), space(0.0, 34.0)]).full().tall();
        return row(g.max(28.0), vec![words.pads([g, g * 0.5, 0.0, 0.0]).share(0.8), art.share(1.2)]).align(Side::Start).full().tall().pad(g, g);
    }
    col(if h < 640.0 { 12.0 } else { 18.0 }, vec![mark, art.grow(), words, tongues, acts]).full().tall().pads([g, 14.0, g, 16.0])
}
