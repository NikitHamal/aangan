//! Home: bring something in, or go on with what is here.
use super::*;
use crate::{app::*, bring::{self, Wrong}, docs::Doc, store::*, task::on, tools::{ask, list}, ui::{canvas::*, kit::*, parts::Box1, text::*}};
use serde_json::{json, Value};
use std::{cell::RefCell, future::Future, rc::Rc, sync::Arc};

pub struct Library { pub query: String, pub from: &'static str, pub sort: &'static str, pub ids: Option<Vec<String>>, /** the search is out */ pub open: bool, sig: String, turn: u64 }
impl Default for Library { fn default() -> Library { Library { query: String::new(), from: "all", sort: "recent", ids: None, open: false, sig: String::new(), turn: 0 } } }
impl Library {
    fn clear(&mut self) { self.query.clear(); self.from = "all"; self.sort = "recent"; self.ids = None; self.sig.clear(); self.turn += 1; }
    pub fn reset(&mut self) { self.clear(); self.open = false }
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

/// The large card that starts the main thing of a screen: a few words, its signs at the foot, and a picture.
pub fn hero(app: &mut App, ground: Paper, words: String, signs: Vec<El>, art: El, h: f32, w: f32) -> El {
    let p = app.p;
    let (wide, pad) = (app.ui.wide(), if app.ui.wide() { 24.0 } else { 20.0 });
    let size = if wide { (w * 0.052).clamp(20.0, 27.0) } else { 21.0 };
    let words = text(words, TITLE.at(size, if english() { 1.28 } else { 1.45 }), p.ink).most((size * 15.0).min(w - 2.0 * pad));
    let foot = row(10.0, signs);
    let mut e = stack(vec![art, col(0.0, vec![words, foot]).justify(Side::Between).full().tall().pad(pad, pad)]).full().high(h).fill(ground.fill, 26.0);
    e.clip = true;
    e
}
/// A sheet of coloured paper with a picture on it, and its name where there is room.
pub fn leaf(app: &mut App, name: Id, art: &'static str, label: String, ground: Paper, h: f32, named: bool, f: impl Fn(&mut App) + 'static) -> El {
    let p = app.p;
    let wide = app.ui.wide();
    let over = app.ui.over(name);
    let pad = if wide { 20.0 } else { 10.0 };
    let mut l = vec![app.plate(art).grow().pads([0.0, 6.0, 0.0, 6.0]).moved(0.0, -5.0 * over)];
    if named { l.push(text(label.clone(), if wide { NAME } else { LABEL.at(13.0, 1.35) }, p.ink)) }
    col(if wide { 8.0 } else { 4.0 }, l).align(if wide { Side::Start } else { Side::Mid }).full().high(h).pads([pad, pad * 0.8, pad, pad * 0.8]).fill(ground.fill, if wide { 22.0 } else { 18.0 }).named(label).on(&mut app.ui, name, f).plain().fold(22.0 + 12.0 * over, ground.deep, p.ground)
}

/// A wooden board that things stand on: `high` from the top of the row.
fn board(app: &App, e: El, high: f32, thick: f32) -> El {
    let wood = app.p.wood;
    let mut o = col(0.0, vec![draw(move |d, r| d.fill(Rect::new(r.x, r.y + high, r.w, thick), 4.0, wood)).full(), e]).full();
    o.kind = Kind::Under;
    o
}

fn book(app: &mut App, n: usize, s: &start::Sample, w: f32) -> El {
    let p = app.p;
    let ground = [p.blue, p.green, p.amber][n % 3];
    let name = id(("sample", n));
    let over = app.ui.over(name);
    let (first, rest) = s.about.split_once(" · ").map_or((String::new(), s.about.clone()), |x| (x.0.into(), x.1.into()));
    let make = move |a: &mut App, _| vec![at_hand::deed("pages", "menu.open", move |a| start::open(a, n))].into_iter().filter(|_| a.sheet() == 0).collect();
    if w >= 230.0 {
        let h = (w * 0.47).clamp(132.0, 184.0);
        let words = col(4.0, vec![text(s.title.clone(), TITLE.at((w * 0.055).clamp(16.0, 21.0), if english() { 1.22 } else { 1.4 }), p.ink), text(if w > 330.0 { s.about.clone() } else { rest }, COMPACT, p.second)]).justify(Side::Mid).tall();
        let inside = row(0.0, vec![words.share(1.1), app.plate(s.cover).pads([0.0, 10.0, 0.0, 10.0]).share(1.0)]).full().tall().pads([36.0, 0.0, 10.0, 0.0]);
        let back = draw(move |d, r| { d.clipped(r, |d| { d.fill(Rect::new(r.x, r.y, r.w, r.h + 14.0), 14.0, ground.fill); d.fill(Rect::new(r.x, r.y, 18.0, r.h + 14.0), 4.0, ground.deep); d.fill(Rect::new(r.x + 9.0, r.y, 9.0, r.h), 0.0, ground.deep) }) }).full().tall();
        return stack(vec![back, inside]).full().high(h).named(s.title.clone()).on(&mut app.ui, name, move |a| start::open(a, n)).plain().moved(0.0, -7.0 * over).menu(make);
    }
    // On a narrow window only the cover stands on the board, and what it is about below it
    let h = tall(w);
    let back = draw(move |d, r| d.clipped(r, |d| { d.fill(Rect::new(r.x, r.y, r.w, r.h + 12.0), 10.0, ground.fill); d.fill(Rect::new(r.x, r.y, 9.0, r.h), 3.0, ground.deep) })).full().tall();
    let face = stack(vec![back, app.plate(s.cover).full().tall().pads([12.0, 8.0, 4.0, 8.0])]).full().high(h);
    let _ = first;
    col(0.0, vec![face, space(0.0, 14.0), text(rest, COMPACT, p.ink).middle().lines(2)]).align(Side::Mid).full().named(s.title.clone()).on(&mut app.ui, name, move |a| start::open(a, n)).plain().menu(make)
}

/// How high a book stands of which only the cover shows.
fn tall(w: f32) -> f32 { (w * 4.0 / 3.0).min(190.0) }

fn samples(app: &mut App, room: f32) -> El {
    let all = start::samples();
    let wide = room / all.len() as f32 >= 238.0;
    let (gap, edge) = if wide { (6.0, (room * 0.016).clamp(8.0, 20.0)) } else { (8.0, 4.0) };
    let w = (room - 2.0 * edge - gap * (all.len() - 1) as f32) / all.len() as f32;
    let books = all.iter().enumerate().map(|(n, s)| book(app, n, s, w).width(w)).collect();
    let shelf = row(gap, books).align(Side::Start).full().pads([edge, 0.0, edge, if wide { 12.0 } else { 0.0 }]);
    let high = if wide { (w * 0.47).clamp(132.0, 184.0) } else { tall(w) };
    let shelf = board(app, shelf, high, if wide { 12.0 } else { 9.0 });
    let mut head = vec![app.head(t("demo.try"))];
    if app.ui.w >= 980.0 { head.push(app.fine(t("demo.note")).lines(1)) }
    col(14.0, vec![row(20.0, head).justify(Side::Between).full(), shelf]).full()
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let (wide, room) = (app.ui.wide(), inside(app).min(1400.0));
    let on = app.opening;
    let side = room >= 780.0;
    // The words take three lines here, so the picture stands lower
    let tight = room < 345.0 || !wide && !english();
    let h = if side { (app.ui.w * 0.2).clamp(196.0, 272.0).min((app.ui.h * 0.42).max(196.0)) } else { (room * 0.52).clamp(196.0, 260.0) + if tight { 32.0 } else { 0.0 } };
    let w = if side { (room - 36.0) * 2.1 / 5.1 } else { room };
    let scan = app.disc(id("scan disc"), "camera", t("bring.scan"), true, |a| scan::open(a, None));
    let over = app.ui.over(id("scan"));
    let art = stack(vec![app.plate("b-scan").width(w * if side { 0.68 } else if tight { 0.54 } else { 0.62 }).high((h * 0.76).min(w * if tight { 0.38 } else { 0.46 })).moved(4.0, 6.0 - 6.0 * over)]).align(Side::End).justify(Side::End).full().tall();
    let scan = hero(app, p.amber, t("hello.text"), vec![scan], art, h, w).named(t("bring.scan")).on(&mut app.ui, id("scan"), |a| scan::open(a, None)).plain();
    let mut scan = app.busy(scan, on);
    scan.off = on;
    let lh = if side { h } else { (room / 3.0 * 0.95).clamp(96.0, 190.0) };
    let mut others = vec![
        leaf(app, id("file"), "b-file", t("bring.file"), p.red, lh, wide, |a| choose(a, false)),
        leaf(app, id("web"), "b-link", t("bring.link"), p.blue, lh, wide, ask_link),
        leaf(app, id("text"), "b-write", t("bring.text"), p.green, lh, wide, ask_text),
    ];
    for e in &mut others { e.off = on }
    let bring = if side { let mut all = vec![scan.share(2.1)]; all.extend(others.into_iter().map(El::grow)); row(12.0, all).full() } else { let gap = if wide { 12.0 } else { 8.0 }; col(gap, vec![scan, row(gap, others.into_iter().map(El::grow).collect()).full()]).full() };
    let title = app.title(t("nav.pages"));
    let head = if wide { title } else { row(12.0, vec![look::logo(32.0, &p), title]) };
    let mut kids = vec![head, bring, samples(app, room)];
    let all = app.docs.list();
    if !all.is_empty() { kids.push(library(app, all, room)) }
    page(app, id("pages"), 1400.0, if wide { 30.0 } else { 24.0 }, kids)
}

/// What is on the reader's own shelf. Looking through it waits behind one sign, so that a short shelf stays quiet.
fn library(app: &mut App, all: Vec<Rc<Doc>>, room: f32) -> El {
    let p = app.p;
    let sig = signature(&all);
    if sig != app.library.sig { app.library.sig = sig; refresh(app, &all) }
    let open = app.library.open;
    let find = app.round(id("pages find"), "search", t("pages.search"), 44.0, if open { Some(Btn::Plain) } else { None }, |a| {
        a.library.open = !a.library.open;
        if a.library.open {
            a.ui.focus = Some(id("pages search"));
            // What is found needs room below, so the shelf comes up to the top
            let up = a.ui.names().iter().find(|n| n.0 == t("pages.search")).map_or(0.0, |n| n.1.y - 18.0);
            if let Some(r) = a.ui.rolls.get_mut(&id("pages")) { r.to = (r.at + up).max(0.0); r.most = r.most.max(r.to) }
        } else { a.library.clear(); a.ui.edits.remove(&id("pages search")); let docs = a.docs.list(); refresh(a, &docs) }
        a.ui.live = true;
    });
    let mut kids = vec![row(8.0, vec![app.head(t("pages.mine")).grow(), find]).full()];
    if open {
        let first = app.library.query.clone();
        let search = app.writing(id("pages search"), t("pages.search"), Box1 { first, line: true, ..Box1::default() }, |a, s| if a.library.query != s { a.library.query = s; let docs = a.docs.list(); refresh(a, &docs) });
        let (from, sort) = (app.library.from, app.library.sort);
        let chips = app.chips(id("pages filter"), vec![("all", t("pages.filter.all")), ("scan", t("pages.filter.scan")), ("pdf", t("pages.filter.pdf")), ("link", t("pages.filter.link"))], &from, |a, v| { a.library.from = v; let docs = a.docs.list(); refresh(a, &docs) });
        let sorts = app.segments(id("pages sort"), vec![("recent", t("pages.sort.recent")), ("az", t("pages.sort.az"))], &sort, |a, v| { a.library.sort = v; let docs = a.docs.list(); refresh(a, &docs) });
        kids.push(col(10.0, vec![search, if room >= 560.0 { row(12.0, vec![chips.grow(), sorts]).full() } else { col(10.0, vec![chips, sorts]) }]).full().arrive(&mut app.ui, id("pages bar"), 0));
    }
    let shown: Vec<Rc<Doc>> = match &app.library.ids { Some(ids) => ids.iter().filter_map(|i| all.iter().find(|d| d.id == *i).cloned()).collect(), None => all };
    if shown.is_empty() {
        let reset = app.button(id("pages reset"), t("pages.reset"), Btn::Plain, None, |a| { a.library.clear(); a.ui.edits.remove(&id("pages search")); a.ui.live = true });
        kids.push(col(14.0, vec![app.lead(t("pages.none")), reset]).pad(0.0, 14.0));
        return col(14.0, kids).full().least(0.0, if open { app.ui.h - 60.0 } else { 0.0 });
    }
    let wide = app.ui.wide();
    let n = if wide { ((room / 164.0) as usize).clamp(3, 8) } else { 3 };
    let w = (room / n as f32).floor();
    let high = (w - if wide { 18.0 } else { 10.0 }) * if wide { 1.15 } else { 4.0 / 3.0 };
    let cards: Vec<El> = shown.iter().enumerate().map(|(i, d)| card(app, d, w, high).arrive(&mut app.ui, id(("card in", &d.id)), i)).collect();
    let mut rows = vec![];
    let mut cards = cards.into_iter().peekable();
    while cards.peek().is_some() { let r = row(0.0, cards.by_ref().take(n).collect()).align(Side::Start).full(); rows.push(board(app, r, high, if wide { 10.0 } else { 9.0 })) }
    kids.push(col(if wide { 20.0 } else { 14.0 }, rows).full());
    let _ = p;
    col(14.0, kids).full().least(0.0, if open { app.ui.h - 60.0 } else { 0.0 })
}

fn card(app: &mut App, d: &Rc<Doc>, w: f32, high: f32) -> El {
    let p = app.p;
    let wide = app.ui.wide();
    let name = id(("doc", &d.id));
    let over = app.ui.over(name);
    let first: String = d.at(0).text().chars().take(260).collect();
    let mark = match d.from.as_str() { "pdf" => "file", "link" => "link", "text" => "write", _ => "camera" };
    let mut face = vec![if let Some(c) = start::cover_of(d) { app.plate(c).full().tall().pad(8.0, 8.0) } else if !first.trim().is_empty() && !d.pictured() { text(first, BODY.at(if wide { 10.5 } else { 8.5 }, 1.65), p.second).pads([if wide { 14.0 } else { 9.0 }, if wide { 26.0 } else { 18.0 }, if wide { 14.0 } else { 9.0 }, 0.0]) } else { stack(vec![icon(mark, p.third, 30.0)]).mid().full().tall() }];
    if d.pictured() { let f = app.docs.picture(d, 0); face.push(picture(Pic { key: format!("doc/{}/0", d.id), read: Arc::new(move || std::fs::read(&f).ok()), crop: true }).tall().round(10.0)) }
    let corner = if wide { 22.0 + 10.0 * over } else { 16.0 };
    let mut face = stack(face).full().high(high + 1.0).fill(p.sheet, 10.0).border(1.0, p.line).fold(corner, p.amber.deep, p.ground);
    face.clip = true;
    let mut words = vec![text(d.name(), if wide { LABEL } else { COMPACT }, p.ink).lines(if wide { 2 } else { 1 })];
    if wide { words.push(app.fine(tf("book.pages", &[("n", number(d.count()))]))) }
    let (me, m) = (d.clone(), d.clone());
    let edge = if wide { 9.0 } else { 5.0 };
    col(0.0, vec![face.moved(0.0, -4.0 * over), space(0.0, if wide { 18.0 } else { 13.0 }), col(1.0, words).align(if wide { Side::Start } else { Side::Mid }).full()]).width(w).pads([edge, 0.0, edge, 0.0]).named(d.name())
        .on(&mut app.ui, name, move |a| show(a, &me, None)).plain().menu(move |_, _| on_shelf(&m))
}
/// The menu of a document on the shelf.
fn on_shelf(d: &Rc<Doc>) -> Vec<at_hand::Deed> {
    use at_hand::deed;
    let (a, b, c, e, f) = (d.clone(), d.clone(), d.clone(), d.clone(), d.clone());
    let mut all = vec![deed("pages", "menu.open", move |x| show(x, &a, None)), deed("write", "page.rename", move |x| read::rename(x, &b))];
    if d.pages().iter().any(|p| !p.paras().is_empty()) { all.push(deed("copy", "page.copy", move |x| read::copy(x, &c))); all.push(deed("share", "page.export", move |x| read::export(x, &e))) }
    all.push(deed("trash", "page.delete", move |x| { let d = f.clone(); x.go_on(async move { crate::hand::delete(&d).await; }); }).danger());
    all
}

pub fn ask_link(app: &mut App) {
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
pub fn ask_text(app: &mut App) {
    app.ui.edits.remove(&id("write title"));
    app.ui.edits.remove(&id("write body"));
    app.go(View::Write(Rc::new(write::Draft::default())));
    app.ui.focus = Some(id("write body"));
}
