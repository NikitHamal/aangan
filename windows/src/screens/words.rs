//! Words: look one up, keep it, and meet it again when it is due.
use super::*;
use crate::{app::*, docs::Word, store::*, task::on, tools::ask, ui::{canvas::*, kit::*, parts::{meanings, need, say_it, word_card, Box1, Meaning}, text::*}};
use serde_json::json;
use std::{cell::{Cell, RefCell}, rc::Rc};

#[derive(Default)] pub struct Find { asked: String, rows: Option<Rc<Vec<Meaning>>>, turn: u64, had: bool }
fn search(app: &mut App, s: String) {
    app.find.turn += 1; app.find.had = app.tools.has("dict"); app.find.asked = s.trim().into();
    if app.find.asked.is_empty() || !app.find.had { app.find.rows = None; return }
    let (turn, s) = (app.find.turn, app.find.asked.clone());
    app.go_on(async move { let r = ask("find", json!([s, 30])).await; let r = meanings(&r).await; on(|a| if a.find.turn == turn { a.find.rows = Some(Rc::new(r)); a.ui.live = true }) });
}
fn card(app: &mut App, word: &str, sentence: &str) { word_card(app, word.into(), word.into(), sentence.into(), |_| {}, None) }
/// The menu of a word.
fn on_word(w: &str, sentence: &str, kept: bool) -> Vec<at_hand::Deed> {
    use at_hand::deed;
    let (a, b, c, d, s) = (w.to_string(), w.to_string(), w.to_string(), w.to_string(), sentence.to_string());
    let mut l = vec![deed("words", "words.show", move |x| card(x, &a, &s)), deed("speaker", "reader.listen", move |x| { let s = b.clone(); x.go_on(async move { say_it(&s).await }); }), deed("copy", "menu.copy", move |x| { (x.ui.clip_set)(&c); x.say(t("page.copied")) })];
    if kept { l.push(deed("trash", "word.remove", move |x| x.words.remove(&d)).danger()) }
    l
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let has = app.tools.has("dict");
    if has != app.find.had && !app.find.asked.is_empty() { let s = app.find.asked.clone(); search(app, s) }
    let first = app.find.asked.clone();
    let room = inside(app).min(1400.0);
    let mut kids = vec![app.title(t("nav.words")), app.writing(id("find"), t("words.search"), Box1 { first, line: true, ..Box1::default() }, search)];
    if !app.find.asked.is_empty() {
        if !has { kids.push(app.button(id("get dict"), t("dict.get"), Btn::Plain, Some("download"), |a| { a.go_on(async { need("dict", false).await; }); })) }
        if let Some(rows) = app.find.rows.clone() {
            if rows.is_empty() { kids.push(app.lead(t("dict.none"))) }
            let l = rows.iter().enumerate().map(|(i, m)| {
                let mut k = vec![col(1.0, vec![text(m.word.clone(), NAME.at(16.0, 1.45), p.ink), app.small(m.means.iter().take(4).cloned().collect::<Vec<_>>().join("; ")).lines(2)]).grow()];
                if m.machine && room > 480.0 { k.push(app.fine(t("dict.machine")).lines(1)) }
                let (w, v) = (m.word.clone(), m.word.clone());
                row(16.0, k).full().least(0.0, 62.0).pad(18.0, 10.0).fill(p.surface, 14.0).named(m.word.clone()).on(&mut app.ui, id(("found", i, &m.word)), move |a| card(a, &w, "")).menu(move |_, _| on_word(&v, "", false))
            }).collect();
            kids.push(grid(if room >= 900.0 { 2 } else { 1 }, 8.0, if room >= 900.0 { 8.0 } else { 5.0 }, l).full());
        }
        return page(app, id("words"), 1400.0, 22.0, kids);
    }
    let due = app.words.due().len();
    if due > 0 {
        let h = if app.ui.wide() { 172.0 } else { 164.0 };
        let go = app.disc(id("due disc"), "play", tf("words.due", &[("n", number(due))]), true, begin);
        let art = stack(vec![app.plate("growing").width((room * 0.62).min(360.0)).high(h * if room > 560.0 { 0.96 } else { 0.72 }).moved(-14.0, 0.0)]).align(Side::End).justify(Side::End).full().tall();
        let e = super::pages::hero(app, p.green, tf("words.practise", &[("n", number(due))]), vec![go], art, h, room);
        kids.push(e.named(tf("words.due", &[("n", number(due))])).on(&mut app.ui, id("due"), begin).plain().fold(24.0, p.green.deep, p.ground));
    }
    // A garden: every word that is kept is a plant, and grows when it is remembered
    let all = app.words.list();
    let garden = if all.is_empty() {
        col(6.0, vec![app.plate("t-dict").size(room.min(290.0), room.min(290.0) * 0.79), text(t("words.none"), BODY, p.ink).middle().most(380.0)]).align(Side::Mid).full().pad(24.0, 24.0).fill(p.green.fill, 26.0)
    } else {
        let n = ((room + 10.0) / if room < 560.0 { 158.0 } else { 178.0 }).clamp(2.0, 6.0) as usize;
        let l = all.into_iter().enumerate().map(|(i, w)| {
            let plant = stack(vec![look::sprout(w.step, 54.0, &p)]).align(Side::End).full();
            let words = col(0.0, vec![text(w.word.clone(), NAME.at(16.5, 1.45), p.ink).lines(1), app.small(w.means.clone()).lines(1)]).full();
            let (b, c) = (w.clone(), w.clone());
            col(2.0, vec![plant, words]).full().pads([16.0, 12.0, 14.0, 14.0]).fill(p.surface, 20.0).named(w.word.clone()).on(&mut app.ui, id(("mine", &w.word)), move |x| card(x, &b.word, &b.sentence)).menu(move |_, _| on_word(&c.word, &c.sentence, true)).arrive(&mut app.ui, id(("grown", &w.word)), i)
        }).collect();
        grid(n, 10.0, 10.0, l).full()
    };
    kids.push(col(12.0, vec![app.head(t("words.mine")), garden]).full());
    page(app, id("words"), 1400.0, 24.0, kids)
}

/// One round with the words that are due.
pub struct Practice { round: Vec<Word>, at: Cell<usize>, answers: RefCell<Vec<Color>>, shown: Cell<bool> }
pub fn begin(app: &mut App) { let round = app.words.due(); app.go(View::Words); app.go(View::Practise(Rc::new(Practice { round, at: Cell::new(0), answers: RefCell::default(), shown: Cell::new(false) }))) }

pub fn practise(app: &mut App, r: &Rc<Practice>) -> El {
    let p = app.p;
    let (g, wide, n) = (app.ui.gutter(), app.ui.wide(), r.at.get());
    let close = app.round(id("close"), "close", t("close"), 44.0, None, |a| a.back());
    let dots = app.dots(id("practice dots"), r.round.len(), n, &r.answers.borrow());
    let head = row(0.0, vec![close, dots.pads([0.0, 0.0, 10.0, 0.0])]).justify(Side::Between).full().high(60.0).pad(g - 10.0, 0.0);
    let mut kids = vec![];
    let over = n >= r.round.len();
    if let Some(w) = r.round.get(n) {
        let s = w.word.clone();
        let speaker = stack(vec![icon("speaker", p.ink, 22.0)]).mid().size(46.0, 46.0).fill(p.sheet, 23.0).named(t("reader.listen")).on(&mut app.ui, id("speaker"), move |a| { let s = s.clone(); a.go_on(async move { say_it(&s).await }); });
        kids.push(flow(16.0, 8.0, vec![text(w.word.clone(), TITLE.at(if wide { 46.0 } else { 36.0 }, 1.36), p.ink), speaker]).full());
        if !r.shown.get() { let me = r.clone(); kids.push(app.button(id("show"), t("words.show"), Btn::Gold, None, move |a| { me.shown.set(true); a.ui.live = true })) }
        else {
            kids.push(text(w.means.clone(), BODY.at(18.0, 1.5), p.ink).arrive(&mut app.ui, id(("means", n)), 0));
            if !w.sentence.is_empty() { kids.push(app.lead(w.sentence.clone()).arrive(&mut app.ui, id(("sentence", n)), 1)) }
            let mut both = vec![];
            for (right, key, look) in [(false, "words.no", Btn::Bare), (true, "words.yes", Btn::Gold)] {
                let (me, w) = (r.clone(), w.word.clone());
                both.push(app.button(id((key, n)), t(key), look, None, move |a| if me.at.get() == n { a.words.answer(&w, right); me.answers.borrow_mut().push(if right { HOME } else { SCHOOL }); me.at.set(n + 1); me.shown.set(false); a.ui.live = true }));
            }
            kids.push(flow(10.0, 8.0, both).arrive(&mut app.ui, id(("answer", n)), 2));
        }
    } else {
        kids.push(app.plate("growing").size(300.0f32.min(app.ui.w - 2.0 * g - 48.0), 160.0));
        kids.push(text(t("words.over"), TITLE, p.ink).middle());
        kids.push(app.button(id("done"), t("done"), Btn::Gold, None, |a| a.back()));
    }
    let come = app.ui.enter(id(("word", n)), 0.0, 350.0);
    let pad = if wide { 38.0 } else { 24.0 };
    let left = r.round.len().saturating_sub(n + 1);
    let mut inner = col(22.0, kids).justify(Side::Mid).full().least(0.0, (app.ui.h * 0.5).min(340.0)).pad(pad, pad).fill(p.green.fill, 26.0);
    if over { inner = inner.align(Side::Mid) }
    // The words that wait lie under this one
    let under = draw(move |d, r| {
        if left > 1 { d.fill(Rect::new(r.x + 22.0, r.b() - 40.0, r.w - 44.0, 60.0), 24.0, p.surface2) }
        if left > 0 { d.fill(Rect::new(r.x + 10.0, r.b() - 40.0, r.w - 20.0, 50.0), 24.0, p.green.deep) }
    }).full();
    let mut cards = col(0.0, vec![under, inner.fade(come).moved((1.0 - come) * 30.0, 0.0)]).full().most(520.0);
    cards.kind = Kind::Under;
    let bottom = 36.0 + dock::high(app);
    let mut body = scroll(id(("practice", n)), stack(vec![cards]).mid().full().tall().pads([g, 8.0, g, bottom]));
    body.tall = true;
    col(0.0, vec![head, body.grow()]).full().tall()
}
