//! Home: bring something in, or go on with what is here.
use super::*;
use crate::{app::*, bring::{self, Wrong}, docs::Doc, store::*, task::on, tools::{ask, list}, ui::{canvas::*, kit::*, parts::Box1, text::*}};
use serde_json::{json, Value};
use std::{cell::RefCell, future::Future, rc::Rc, sync::Arc};

pub struct Library { pub query: String, pub from: &'static str, pub sort: &'static str, pub ids: Option<Vec<String>>, sig: String, turn: u64 }
impl Default for Library { fn default() -> Library { Library { query: String::new(), from: "all", sort: "recent", ids: None, sig: String::new(), turn: 0 } } }
impl Library {
    pub fn reset(&mut self) { self.query.clear(); self.from = "all"; self.sort = "recent"; self.ids = None; self.sig.clear(); self.turn += 1; }
}

fn signature(all: &[Rc<Doc>]) -> String {
    all.iter().map(|d| format!("{}|{}|{}|{}|{}|{}|{}", d.id, d.name(), d.from, d.source.as_deref().unwrap_or(""), d.at, d.open.get(), d.pages().iter().map(|p| p.text()).collect::<Vec<_>>().join("\n"))).collect::<Vec<_>>().join("\x1e")
}

fn refresh(app: &mut App, all: &[Rc<Doc>]) {
    app.library.turn += 1;
    let turn = app.library.turn;
    let (query, from, sort) = (app.library.query.clone(), app.library.from, app.library.sort);
    let payload: Vec<Value> = all.iter().map(|d| json!({
        "id": d.id,
        "name": d.name(),
        "title": *d.title.borrow(),
        "from": d.from,
        "source": d.source,
        "at": d.at,
        "open": d.open.get(),
        "text": d.pages().iter().map(|p| p.text()).collect::<Vec<_>>().join("\n"),
    })).collect();
    app.go_on(async move {
        let r = ask("filterDocs", json!([payload, { "query": query, "from": from, "sort": sort, "idsOnly": true }])).await;
        let ids = list(&r);
        on(|a| if a.library.turn == turn { a.library.ids = Some(ids); a.ui.live = true });
    });
}

/// Opens a page of a document, the one it was left at when `n` is not given.
pub fn show(app: &mut App, doc: &Rc<Doc>, n: Option<usize>) {
    if let Some(r) = app.page().filter(|r| Rc::ptr_eq(&r.doc, doc)) { let n = n.unwrap_or_else(|| r.n()); if n != r.n() { r.turn(app, n as i64 - r.n() as i64) } return }
    let r = read::Reading::new(doc.clone(), n.unwrap_or_else(|| doc.page.get()).min(doc.count() - 1));
    app.go(View::Pages);
    app.go(View::Read(r.clone()));
    r.open(app);
}
/// Waits for something that is being brought in, and opens it.
pub async fn opening(f: impl Future<Output = Result<Rc<Doc>, Wrong>>) -> Option<Rc<Doc>> {
    if on(|a| { a.ui.live = true; std::mem::replace(&mut a.opening, true) }) { return None }
    let r = f.await;
    on(|a| {
        a.opening = false; a.ui.live = true;
        match r { Ok(d) => { show(a, &d, None); Some(d) } Err(e) => { if !e.is_empty() { a.say(t(&format!("bring.{e}"))) } None } }
    })
}
fn choose(app: &mut App, photo: bool) { let all = app.shell.clone().pick(photo); if !all.is_empty() { app.go_on(async move { opening(bring::files(all)).await; }); } }

fn door(app: &mut App, name: &'static str, mark: &'static str, fill: Color, ink: Color, h: f32, f: impl Fn(&mut App) + 'static) -> El {
    let (wide, big, on) = (app.ui.wide(), name == "bring.scan", app.opening);
    let label = text(t(name), if big { NAME.at(22.0, 1.4) } else if wide { NAME } else { LABEL }, ink);
    let mut e = col(12.0, vec![icon(mark, ink, 32.0), label]).justify(Side::Between).full().high(h).pad(if wide { 20.0 } else if big { 18.0 } else { 14.0 }, if wide { 20.0 } else { 14.0 }).fill(fill, 26.0);
    if big { e = e.border(1.5, GOLD); e = app.busy(e, on) }
    let mut e = e.named(t(name)).on(&mut app.ui, id(("door", name)), f);
    e.off = on;
    e
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let (wide, room) = (app.ui.wide(), inside(app));
    let h = if wide { 148.0 } else if app.ui.w < 360.0 { 124.0 } else { 114.0 };
    let scan = door(app, "bring.scan", "camera", ACTION, WHITE, if wide { h } else { 120.0 }, |a| choose(a, true));
    let others = vec![
        door(app, "bring.file", "file", p.recognition.fill, p.recognition.ink, h, |a| choose(a, false)),
        door(app, "bring.link", "link", p.indigo.fill, p.indigo.ink, h, ask_link),
        door(app, "bring.text", "write", p.translit.fill, p.translit.ink, h, ask_text),
    ];
    let bring = if wide { let mut all = vec![scan.share(1.4)]; all.extend(others.into_iter().map(El::grow)); row(12.0, all).full() } else { col(12.0, vec![scan, row(if app.ui.w < 360.0 { 8.0 } else { 12.0 }, others.into_iter().map(El::grow).collect()).full()]).full() };
    let n = if wide { ((room + 18.0) / 182.0).max(2.0) as usize } else { 2 };
    let w = ((room - 18.0 * (n - 1) as f32) / n as f32).floor();
    let all = app.docs.list();
    let mut kids = vec![app.title(t("nav.pages")), bring];
    if !all.is_empty() {
        let sig = signature(&all);
        if sig != app.library.sig {
            app.library.sig = sig;
            refresh(app, &all);
        }
        let first = app.library.query.clone();
        let search = app.writing(id("pages search"), t("pages.search"), Box1 { first, line: true, ..Box1::default() }, |a, s| {
            if a.library.query != s {
                a.library.query = s;
                let docs = a.docs.list();
                refresh(a, &docs);
            }
        });
        let (cur_from, cur_sort) = (app.library.from, app.library.sort);
        let filters = vec![("all", t("pages.filter.all")), ("scan", t("pages.filter.scan")), ("pdf", t("pages.filter.pdf")), ("link", t("pages.filter.link"))];
        let chips = app.chips(id("pages filter"), filters, &cur_from, |a, v| {
            if a.library.from != v {
                a.library.from = v;
                let docs = a.docs.list();
                refresh(a, &docs);
            }
        });
        let sorts = vec![("recent", t("pages.sort.recent")), ("az", t("pages.sort.az"))];
        let sort = app.segments(id("pages sort"), sorts, &cur_sort, |a, v| {
            if a.library.sort != v {
                a.library.sort = v;
                let docs = a.docs.list();
                refresh(a, &docs);
            }
        });
        let bar = if wide { row(16.0, vec![chips.grow(), sort]).full() } else { col(12.0, vec![chips.full(), sort]).full() };
        let visible: Vec<Rc<Doc>> = match &app.library.ids {
            Some(ids) => ids.iter().filter_map(|i| all.iter().find(|d| d.id == *i).cloned()).collect(),
            None => all.clone(),
        };
        let body = if visible.is_empty() {
            let reset = app.button(id("pages reset"), t("pages.reset"), Btn::Plain, None, |a| {
                a.library.reset();
                a.ui.edits.remove(&id("pages search"));
                a.ui.live = true;
            });
            col(16.0, vec![app.lead(t("pages.none")), reset]).pad(0.0, 24.0)
        } else {
            let cards = visible.iter().enumerate().map(|(i, d)| card(app, d, w).arrive(&mut app.ui, id(("card in", &d.id)), i)).collect();
            grid(n, 18.0, 24.0, cards).full()
        };
        kids.push(col(16.0, vec![search, bar, body]).full());
    }
    page(app, id("pages"), f32::MAX, 24.0, kids)
}

fn card(app: &mut App, d: &Rc<Doc>, w: f32) -> El {
    let p = app.p;
    let mark = icon(match d.from.as_str() { "pdf" => "file", "link" => "link", "text" => "write", _ => "camera" }, p.third, 36.0);
    let mut face = vec![stack(vec![mark]).mid().full().tall()];
    if d.pictured() { let f = app.docs.picture(d, 0); face.push(picture(Pic { key: format!("doc/{}/0", d.id), read: Arc::new(move || std::fs::read(&f).ok()), crop: true }).tall().round(18.0)) }
    let words = col(2.0, vec![app.name(d.name()).lines(2), app.fine(tf("book.pages", &[("n", number(d.count()))]))]);
    let me = d.clone();
    col(10.0, vec![stack(face).full().high(w / 0.8).fill(p.surface, 18.0), words]).named(d.name()).on(&mut app.ui, id(("doc", &d.id)), move |a| show(a, &me, None))
}

fn ask_link(app: &mut App) {
    let to = Rc::new(RefCell::new(String::new()));
    let go: Act = { let to = to.clone(); act(move |a| {
        let s = to.borrow().clone();
        if s.trim().is_empty() || a.opening { return }
        let sheet = a.sheet();
        a.go_on(async move { if opening(bring::link(&s)).await.is_some() { on(|a| a.close_only(sheet)) } });
    }) };
    app.ui.edits.remove(&id("link"));
    app.show(t("bring.link"), |_| {}, move |a| {
        let (to, go, on) = (to.clone(), go.clone(), a.opening);
        let f = a.field(id("link"), Field { name: t("bring.link"), hint: "https://".into(), enter: Some(go.clone()), ..Field::default() }, move |_, s| *to.borrow_mut() = s);
        let b = a.button(id("link go"), t("bring.read"), Btn::Gold, None, move |a| go(a));
        let mut b = a.busy(b, on);
        b.off = on;
        vec![f, b]
    });
    app.ui.focus = Some(id("link"));
}
fn ask_text(app: &mut App) {
    let body = Rc::new(RefCell::new(String::new()));
    app.ui.edits.remove(&id("new text"));
    app.show(t("bring.text"), |_| {}, move |a| {
        let (b, c) = (body.clone(), body.clone());
        let w = a.writing(id("new text"), t("bring.text"), Box1::default(), move |_, s| *b.borrow_mut() = s);
        let g = a.button(id("text go"), t("bring.read"), Btn::Gold, None, move |a| { let s = c.borrow().clone(); if !s.trim().is_empty() { a.go_on(async move { opening(bring::text("", &s)).await; }); } });
        vec![w, g.when(!a.opening)]
    });
    app.ui.focus = Some(id("new text"));
}
