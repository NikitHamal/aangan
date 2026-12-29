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
        let all = app.words.list();
        let due = app.words.due().len();
        if !all.is_empty() {
            if due > 0 {
                let s = tf("words.due", &[("n", number(due))]);
                let due_card = col(10.0, vec![icon("again", p.translit.ink, 24.0), text(s.clone(), NAME.at(22.0, 1.4), p.translit.ink)]).justify(Side::Between).full().least(0.0, 104.0).pad(20.0, 20.0).fill(p.translit.fill, 26.0).named(s).on(&mut app.ui, id("due"), |a| begin(a, PracticeMode::Scheduled));
                let all_btn = app.button(id("all"), t("words.all"), Btn::Plain, Some("again"), |a| begin(a, PracticeMode::Cram));
                kids.push(col(12.0, vec![due_card, all_btn]).full());
            } else {
                let s = t("words.all");
                kids.push(col(10.0, vec![icon("again", p.translit.ink, 24.0), text(s.clone(), NAME.at(22.0, 1.4), p.translit.ink)]).justify(Side::Between).full().least(0.0, 104.0).pad(20.0, 20.0).fill(p.translit.fill, 26.0).named(s).on(&mut app.ui, id("all"), |a| begin(a, PracticeMode::Cram)));
            }
        }
        kids.push(app.head(t("words.mine")));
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum PracticeMode { Scheduled, Cram }

/// One round with saved words, re-queuing missed cards up to twice.
pub struct Practice {
    total: usize,
    queue: RefCell<Vec<(Word, usize)>>,
    repeats: RefCell<Vec<u8>>,
    at: Cell<usize>,
    answers: RefCell<Vec<Option<Color>>>,
    shown: Cell<bool>,
}
impl Practice {
    fn new(initial: Vec<Word>) -> Practice {
        let total = initial.len();
        let queue = initial.into_iter().enumerate().map(|(i, w)| (w, i)).collect();
        Practice { total, queue: RefCell::new(queue), repeats: RefCell::new(vec![0; total]), at: Cell::new(0), answers: RefCell::new(vec![None; total]), shown: Cell::new(false) }
    }
    fn answer(&self, words: &mut crate::docs::Words, mode: PracticeMode, n: usize, right: bool) -> bool {
        if self.at.get() != n { return false }
        let item = match self.queue.borrow().get(n).cloned() { Some(x) => x, None => return false };
        let (w, slot) = item;
        if mode == PracticeMode::Cram { words.answer_cram(&w.word, right); } else { words.answer(&w.word, right); }
        self.answers.borrow_mut()[slot] = Some(if right { HOME } else { SCHOOL });
        if !right {
            let mut reps = self.repeats.borrow_mut();
            if reps[slot] < 2 {
                reps[slot] += 1;
                self.queue.borrow_mut().push((w, slot));
            }
        }
        self.at.set(n + 1);
        self.shown.set(false);
        true
    }
}
pub fn begin(app: &mut App, mode: PracticeMode) {
    let initial = if mode == PracticeMode::Cram { app.words.cram() } else { app.words.due() };
    app.go(View::Words);
    app.go(View::Practise(Rc::new(Practice::new(initial)), mode));
}

pub fn practise(app: &mut App, r: &Rc<Practice>, mode: PracticeMode) -> El {
    let p = app.p;
    let (g, wide, n) = (app.ui.gutter(), app.ui.wide(), r.at.get());
    let close = app.round(id("close"), "close", t("close"), 44.0, None, |a| a.back());
    let current = r.queue.borrow().get(n).cloned();
    let active_slot = current.as_ref().map(|(_, slot)| *slot).unwrap_or(usize::MAX);
    let dots = app.dots(id("practice dots"), r.total, active_slot, &r.answers.borrow());
    let head = row(0.0, vec![close, dots.pads([0.0, 0.0, 10.0, 0.0])]).justify(Side::Between).full().least(0.0, 64.0).pad(g - 10.0, 0.0);
    let mut kids = vec![];
    if let Some((w, _)) = current {
        let s = w.word.clone();
        let speaker = app.round(id("speaker"), "speaker", t("reader.listen"), 56.0, Some(Btn::Plain), move |a| { let s = s.clone(); a.go_on(async move { say_it(&s).await }); });
        kids.push(flow(18.0, 8.0, vec![text(w.word.clone(), if wide { TITLE.at(68.0, 84.0 / 68.0) } else { TITLE.at(48.0, 62.0 / 48.0) }, p.ink), speaker]).full());
        if !r.shown.get() { let me = r.clone(); kids.push(app.button(id("show"), t("words.show"), Btn::Gold, None, move |a| { me.shown.set(true); a.ui.live = true })) }
        else {
            kids.push(text(w.means.clone(), BODY.at(22.0, 1.5), p.ink).arrive(&mut app.ui, id(("means", n)), 0));
            if !w.sentence.is_empty() { kids.push(app.lead(w.sentence.clone()).arrive(&mut app.ui, id(("sentence", n)), 1)) }
            let mut both = vec![];
            for (right, key, look) in [(false, "words.no", Btn::Plain), (true, "words.yes", Btn::Gold)] {
                let me = r.clone();
                both.push(app.button(id((key, n)), t(key), look, None, move |a| if me.answer(&mut a.words, mode, n, right) { a.ui.live = true }));
            }
            kids.push(row(10.0, both).arrive(&mut app.ui, id(("answer", n)), 2));
        }
    } else {
        let over = if mode == PracticeMode::Cram { "words.over.all" } else { "words.over" };
        kids.push(app.title(t(over)));
        kids.push(app.button(id("done"), t("done"), Btn::Gold, None, |a| a.back()));
    }
    let come = app.ui.enter(id(("word", n)), 0.0, 350.0);
    let bottom = 24.0 + dock::high(app);
    let mut body = scroll(id(("practice", n)), stack(vec![col(24.0, kids).full().most(640.0).fade(come).moved((1.0 - come) * 40.0, 0.0)]).mid().full().tall().pads([g, 24.0, g, bottom]));
    body.tall = true;
    col(0.0, vec![head, body.grow()]).full().tall()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::docs::Words;
    use std::fs;

    #[test]
    fn requeues_missed_cards_up_to_two_repeats_and_updates_dot_to_green_on_recall() {
        let dir = std::env::temp_dir().join(format!("aangan-requeue-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut words = Words::load(&dir);
        words.add(Word { word: "एक".into(), means: "one".into(), ..Word::default() });
        words.add(Word { word: "दुई".into(), means: "two".into(), ..Word::default() });

        let p = Practice::new(words.cram());
        assert_eq!(p.total, 2);
        // Miss word 0 -> re-queued at end (repeat 1), dot 0 is amber (SCHOOL)
        assert!(p.answer(&mut words, PracticeMode::Cram, 0, false));
        assert_eq!(p.queue.borrow().len(), 3);
        assert_eq!(p.answers.borrow()[0], Some(SCHOOL));
        // Recall word 1 -> dot 1 is green (HOME)
        assert!(p.answer(&mut words, PracticeMode::Cram, 1, true));
        assert_eq!(p.answers.borrow()[1], Some(HOME));
        // Miss word 0 again -> re-queued at end (repeat 2)
        assert!(p.answer(&mut words, PracticeMode::Cram, 2, false));
        assert_eq!(p.queue.borrow().len(), 4);
        // Miss word 0 a third time -> capped at 2 repeats, not re-queued
        assert!(p.answer(&mut words, PracticeMode::Cram, 3, false));
        assert_eq!(p.queue.borrow().len(), 4);
        assert_eq!(p.at.get(), 4);
        // Progress dots remain bounded to initial round size
        assert_eq!(p.answers.borrow().len(), 2);

        // Verify dot turns green once a missed word is recalled on repeat
        let p2 = Practice::new(words.cram());
        assert!(p2.answer(&mut words, PracticeMode::Cram, 0, false));
        assert_eq!(p2.answers.borrow()[0], Some(SCHOOL));
        assert!(p2.answer(&mut words, PracticeMode::Cram, 1, true));
        assert!(p2.answer(&mut words, PracticeMode::Cram, 2, true));
        assert_eq!(p2.answers.borrow()[0], Some(HOME));

        let _ = fs::remove_dir_all(&dir);
    }
}
