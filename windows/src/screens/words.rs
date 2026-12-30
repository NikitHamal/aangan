//! Words: look one up, keep it, and meet it again when it is due.
use super::*;
use crate::{app::*, docs::{answer_word, due_words, Word}, store::*, task::on, tools::ask, ui::{canvas::*, kit::*, parts::{meanings, need, say_it, word_card, Box1, Meaning}, text::*}};
use serde_json::json;
use std::{cell::{Cell, RefCell}, rc::Rc};

#[derive(Default)] pub struct Find { asked: String, rows: Option<Rc<Vec<Meaning>>>, turn: u64, had: bool, due: Vec<Word>, due_ver: u64, due_serial: u64, due_turn: u64 }
fn refresh_due(app: &mut App) {
    let (ver, serial) = (app.words.version(), app.serial());
    if app.find.due_ver == ver && app.find.due_serial == serial { return }
    app.find.due_ver = ver;
    app.find.due_serial = serial;
    app.find.due_turn += 1;
    let turn = app.find.due_turn;
    app.go_on(async move { let r = due_words().await; on(|a| if a.find.due_turn == turn { a.find.due = r; a.ui.live = true }) });
}
fn search(app: &mut App, s: String) {
    app.find.turn += 1; app.find.had = app.tools.has("dict"); app.find.asked = s.trim().into();
    if app.find.asked.is_empty() || !app.find.had { app.find.rows = None; return }
    let (turn, s) = (app.find.turn, app.find.asked.clone());
    app.go_on(async move { let r = ask("find", json!([s, 30])).await; let r = meanings(&r).await; on(|a| if a.find.turn == turn { a.find.rows = Some(Rc::new(r)); a.ui.live = true }) });
}
fn card(app: &mut App, word: &str, sentence: &str) { word_card(app, word.into(), word.into(), sentence.into(), |_| {}, None) }
fn line(app: &App, word: &str, under: String) -> El { col(0.0, vec![text(word, NAME.at(19.0, 1.48), app.p.ink), app.small(under).lines(2)]) }

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let has = app.tools.has("dict");
    if has != app.find.had && !app.find.asked.is_empty() { let s = app.find.asked.clone(); search(app, s) }
    let first = app.find.asked.clone();
    let mut kids = vec![app.title(t("nav.words")), app.writing(id("find"), t("words.search"), Box1 { first, line: true, ..Box1::default() }, search)];
    if !app.find.asked.is_empty() {
        if !has { kids.push(app.button(id("get dict"), t("dict.get"), Btn::Plain, Some("download"), |a| { a.go_on(async { need("dict", false).await; }); })) }
        if let Some(rows) = app.find.rows.clone() {
            if rows.is_empty() { kids.push(app.lead(t("dict.none"))) }
            let l = rows.iter().enumerate().map(|(i, m)| {
                let mut k = vec![line(app, &m.word, m.means.iter().take(4).cloned().collect::<Vec<_>>().join("; ")).grow()];
                if m.machine { k.push(app.fine(t("dict.machine"))) }
                let w = m.word.clone();
                row(16.0, k).full().least(0.0, 60.0).pad(0.0, 8.0).named(m.word.clone()).on(&mut app.ui, id(("found", i, &m.word)), move |a| card(a, &w, ""))
            }).collect();
            kids.push(col(0.0, l).full());
        }
    } else {
        refresh_due(app);
        let due = app.find.due.len();
        if due > 0 { let s = tf("words.due", &[("n", number(due))]); kids.push(col(10.0, vec![icon("again", p.translit.ink, 24.0), text(s.clone(), NAME.at(22.0, 1.4), p.translit.ink)]).justify(Side::Between).full().least(0.0, 104.0).pad(20.0, 20.0).fill(p.translit.fill, 26.0).named(s).on(&mut app.ui, id("due"), begin)) }
        kids.push(app.head(t("words.mine")));
        let all = app.words.list();
        if all.is_empty() { kids.push(app.lead(t("words.none"))) }
        let l = all.into_iter().map(|w| {
            let (a, b, c) = (w.word.clone(), w.clone(), w.word.clone());
            let speaker = app.round(id(("say", &w.word)), "speaker", t("reader.listen"), 44.0, None, move |x| { let s = a.clone(); x.go_on(async move { say_it(&s).await }); });
            let words = line(app, &w.word, w.means.clone()).justify(Side::Mid).least(0.0, 60.0).pad(12.0, 8.0).full().named(w.word.clone()).on(&mut app.ui, id(("mine", &w.word)), move |x| card(x, &b.word, &b.sentence)).grow();
            let drop = app.round(id(("drop", &w.word)), "trash", t("word.remove"), 44.0, None, move |x| x.words.remove(&c));
            row(0.0, vec![speaker, words, drop]).full()
        }).collect();
        kids.push(col(0.0, l).full());
    }
    page(app, id("words"), 760.0, 20.0, kids)
}

/// One round with the words that are due.
pub struct Practice { round: RefCell<Option<Vec<Word>>>, at: Cell<usize>, answers: RefCell<Vec<Color>>, shown: Cell<bool>, busy: Cell<bool> }
pub fn begin(app: &mut App) {
    let p = Rc::new(Practice { round: RefCell::new(None), at: Cell::new(0), answers: RefCell::default(), shown: Cell::new(false), busy: Cell::new(false) });
    let q = p.clone();
    app.go(View::Words);
    app.go(View::Practise(p));
    app.go_on(async move { let r = due_words().await; *q.round.borrow_mut() = Some(r); on(|a| a.ui.live = true) });
}

pub fn practise(app: &mut App, r: &Rc<Practice>) -> El {
    let p = app.p;
    let (g, wide, n) = (app.ui.gutter(), app.ui.wide(), r.at.get());
    let round = r.round.borrow();
    let total = round.as_ref().map_or(0, Vec::len);
    let close = app.round(id("close"), "close", t("close"), 44.0, None, |a| a.back());
    let dots = app.dots(id("practice dots"), total, n, &r.answers.borrow());
    let head = row(0.0, vec![close, dots.pads([0.0, 0.0, 10.0, 0.0])]).justify(Side::Between).full().least(0.0, 64.0).pad(g - 10.0, 0.0);
    let mut kids = vec![];
    if let Some(list) = round.as_ref() {
        if let Some(w) = list.get(n) {
            let s = w.word.clone();
            let speaker = app.round(id("speaker"), "speaker", t("reader.listen"), 56.0, Some(Btn::Plain), move |a| { let s = s.clone(); a.go_on(async move { say_it(&s).await }); });
            kids.push(flow(18.0, 8.0, vec![text(w.word.clone(), if wide { TITLE.at(68.0, 84.0 / 68.0) } else { TITLE.at(48.0, 62.0 / 48.0) }, p.ink), speaker]).full());
            if !r.shown.get() { let me = r.clone(); kids.push(app.button(id("show"), t("words.show"), Btn::Gold, None, move |a| { me.shown.set(true); a.ui.live = true })) }
            else {
                kids.push(text(w.means.clone(), BODY.at(22.0, 1.5), p.ink).arrive(&mut app.ui, id(("means", n)), 0));
                if !w.sentence.is_empty() { kids.push(app.lead(w.sentence.clone()).arrive(&mut app.ui, id(("sentence", n)), 1)) }
                let mut both = vec![];
                for (right, key, look) in [(false, "words.no", Btn::Plain), (true, "words.yes", Btn::Gold)] {
                    let (me, w) = (r.clone(), w.word.clone());
                    both.push(app.button(id((key, n)), t(key), look, None, move |a| if me.at.get() == n && !me.busy.get() {
                        me.busy.set(true);
                        let (me, w) = (me.clone(), w.clone());
                        a.go_on(async move { answer_word(w, right).await; me.answers.borrow_mut().push(if right { HOME } else { SCHOOL }); me.at.set(n + 1); me.shown.set(false); me.busy.set(false); on(|a| a.ui.live = true) });
                    }));
                }
                kids.push(row(10.0, both).arrive(&mut app.ui, id(("answer", n)), 2));
            }
        } else { kids.push(app.title(t("words.over"))); kids.push(app.button(id("done"), t("done"), Btn::Gold, None, |a| a.back())) }
    }
    drop(round);
    let come = app.ui.enter(id(("word", n)), 0.0, 350.0);
    let bottom = 24.0 + dock::high(app);
    let mut body = scroll(id(("practice", n)), stack(vec![col(24.0, kids).full().most(640.0).fade(come).moved((1.0 - come) * 40.0, 0.0)]).mid().full().tall().pads([g, 24.0, g, bottom]));
    body.tall = true;
    col(0.0, vec![head, body.grow()]).full().tall()
}
