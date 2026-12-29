//! Practice: six questions made from the book that was read. The score only moves the bridge; no one else sees it.
use super::*;
use crate::{app::*, books::*, lesson::{self, next_bridge, seed_of, Question}, sound::{self, Playing}, store::*, ui::{canvas::*, kit::*, text::*}};
use std::{f32::consts::TAU, sync::Arc};

pub struct Quiz { pub book: Arc<OpenBook>, info: Arc<Book>, home: String, school: String, pub list: Option<Vec<Question>>, pub at: usize, results: Vec<bool>, pub won: bool, missed: Vec<usize>, chosen: Vec<usize>, shaken: Option<(usize, f64)>, moved: i64, pub playing: Option<Playing> }

fn me(app: &mut App) -> Option<&mut Quiz> { if let View::Quiz(q) = app.view() { Some(q) } else { None } }
fn quiz(app: &mut App, key: &str) -> Option<Quiz> {
    let (info, book) = (app.books.book(key)?, Arc::new(app.books.open(key)?));
    let home = app.books.home_of(&info, &app.state.home, &app.state.school);
    let school = app.books.school_of(&info, &home, &app.state.school);
    Some(Quiz { book, info, home, school, list: None, at: 0, results: vec![], won: false, missed: vec![], chosen: vec![], shaken: None, moved: 0, playing: None })
}
pub fn open(app: &mut App, key: &str, _again: bool) { let Some(q) = quiz(app, key) else { return app.say(t("error.file")) }; app.go(View::Quiz(Box::new(q))); begin(app) }
/// The end of a book: a moment for the child before any question.
pub fn open_end(app: &mut App, key: &str) { if let Some(q) = quiz(app, key) { app.swap(View::Quiz(Box::new(q))) } }

pub fn begin(app: &mut App) {
    let Some(q) = me(app) else { return };
    let (book, home, school) = (q.book.clone(), q.home.clone(), q.school.clone());
    let pages: Vec<_> = (0..book.pages.len()).map(|n| (app.books.text(&book, n, &home), app.books.text(&book, n, &school))).collect();
    let list = lesson::practice(&pages, seed_of(&book.id, app.state.progress(&book.id).rounds));
    let q = me(app).unwrap();
    q.list = Some(list); q.at = 0; q.results.clear(); clear(q);
}
fn clear(q: &mut Quiz) { q.won = false; q.missed.clear(); q.chosen.clear(); q.shaken = None; q.playing = None }

fn forward(app: &mut App) {
    let step = app.state.bridge;
    let Some(q) = me(app) else { return };
    clear(q);
    q.at += 1;
    let total = q.list.as_ref().map_or(0, Vec::len);
    if q.at != total { return }
    let right = q.results.iter().filter(|r| **r).count();
    let to = next_bridge(step, right, total);
    q.moved = to - step;
    let key = q.book.id.clone();
    app.state.bridge = to;
    app.state.note(&key, |p| { p.rounds += 1; p.best = p.best.max(right) });
}
fn result(q: &mut Quiz, ok: bool) { if q.results.len() == q.at { q.results.push(ok) } }

/// Answers the question on the screen: an option, or a word to put in the line or take back.
pub fn answer(app: &mut App, i: usize) {
    let now = app.ui.now;
    let Some(q) = me(app) else { return };
    let Some(question) = q.list.as_ref().and_then(|l| l.get(q.at)).cloned() else { return };
    if q.won || q.missed.contains(&i) { return }
    let mut say = None;
    match &question.kind {
        lesson::Kind::Picture { answer, .. } | lesson::Kind::Meaning { answer, .. } => {
            if i == *answer { q.won = true; result(q, true); if let lesson::Kind::Meaning { options, .. } = &question.kind { say = Some(options[i].clone()) } } else { q.missed.push(i); q.shaken = Some((i, now)); result(q, false) }
        }
        lesson::Kind::Order { options, words } => {
            if let Some(n) = q.chosen.iter().position(|c| *c == i) { q.chosen.remove(n); return }
            q.chosen.push(i);
            if q.chosen.len() < options.len() { return }
            match q.chosen.iter().zip(words).position(|(c, w)| options[*c] != *w) { None => { q.won = true; result(q, true); say = Some(words.join(" ")) } Some(n) => { q.chosen.truncate(n); q.shaken = Some((99, now)); result(q, false) } }
        }
    }
    let lang = q.school.clone();
    if let Some(s) = say { if (lang == "ne" || lang == "en") && app.tools.has("voice") {
        let (serial, jobs, at) = (app.serial(), app.jobs.clone(), me(app).unwrap().at);
        app.tools.run("voice", move |m| if let Ok(Ok(x)) = m.as_ref().map(|m| m.say(&s, &lang, 0.92)) { jobs.done(move |a| if a.serial() == serial { if let Some(q) = me(a).filter(|q| q.at == at) { q.playing = Some(sound::play(x.pcm, 24000)) } }) });
    } }
}
pub fn tick(app: &mut App) { let now = app.ui.now; if let Some(q) = me(app) { if q.shaken.is_some_and(|s| now - s.1 < 260.0) { app.ui.live = true } } }

pub fn pick(app: &mut App) -> El {
    let mine: Vec<_> = app.books.all().filter(|b| app.books.is_here(&b.id)).cloned().collect();
    let mut kids = vec![app.title(t("nav.practise")), app.lead(t(if mine.is_empty() { "practice.first" } else { "practice.pick" }))];
    if mine.is_empty() { kids.push(app.button(id("to books"), t("nav.read"), Btn::Gold, None, |a| a.go(View::Read))) } else { kids.push(library::shelf(app, "practise", &mine, |a, i| open(a, i, false))) }
    page(app, id("practise"), 1e5, 26.0, kids)
}

pub fn view(app: &mut App, q: &mut Quiz, serial: u64) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let total = q.list.as_ref().map_or(0, Vec::len);
    let mut dots = vec![];
    if q.at < total { let list = (0..total).map(|i| { let r = q.results.get(i).copied(); let v = app.ui.anim(id((serial, "dot", i, q.list.is_some())), f32::from(r.is_some()), 350.0); space(8.0 + 6.0 * v, 8.0).fill(match r { Some(true) => HOME, Some(false) => SCHOOL, None => p.surface3 }, 4.0) }).collect(); dots.push(row(6.0, list)) }
    let head = reader::header(app, q.info.name(&app.state.home).into(), String::new(), None, dots);
    let to_books = |app: &mut App, look| app.button(id("to books"), t("nav.read"), look, None, |a| a.go(View::Read));
    let kids = match &q.list {
        None => {
            let h = (app.ui.h * 0.4).round();
            let last = q.book.pages.len() - 1;
            let pic = picture(page_pic(&q.book, last, false)).high(h).fill(p.surface, 26.0);
            let title = app.title(t("reader.end"));
            let again = app.button(id("begin"), t("book.practise"), Btn::Gold, None, begin);
            vec![pic, title, row(10.0, vec![again, to_books(app, Btn::Plain)])]
        }
        Some(l) if l.is_empty() => vec![app.lead(t("practice.few")), to_books(app, Btn::Gold)],
        Some(l) if q.at < l.len() => ask(app, q, &l[q.at], serial),
        Some(l) => score(app, q, l.len(), serial),
    };
    let stage = (serial, q.at, q.list.is_some());
    let kids = kids.into_iter().enumerate().map(|(i, k)| k.arrive(&mut app.ui, id((stage, i, "in")), i)).collect();
    let mut body = scroll(id((stage, "scroll")), stack(vec![col(18.0, kids).full().most(840.0)]).align(Side::Mid).justify(if app.ui.wide() { Side::Mid } else { Side::Start }).full().tall().pad(g, 12.0));
    body.tall = true;
    col(0.0, vec![head, body.grow()]).full().tall()
}

fn ask(app: &mut App, q: &Quiz, now: &Question, serial: u64) -> Vec<El> {
    let p = app.p;
    let shake = |i: usize, app: &App| q.shaken.filter(|s| s.0 == i).map_or(0.0, |s| { let t = ((app.ui.now - s.1) / 80.0) as f32; if t < 1.0 { -7.0 * t } else if t < 2.0 { -7.0 + 13.0 * (t - 1.0) } else if t < 3.0 { 6.0 * (3.0 - t) } else { 0.0 } });
    let at = q.at;
    let (kind, inside) = match &now.kind {
        lesson::Kind::Picture { options, answer } => {
            let wide = app.ui.wide();
            let room = app.ui.w - 2.0 * app.ui.gutter();
            let h = if wide { ((room.min(840.0) - 24.0) / 3.0 * 0.75).round() } else { (room / if app.ui.h < 700.0 { 2.1 } else { 1.75 }).round() };
            let kids = options.iter().enumerate().map(|(i, n)| {
                let right = q.won && i == *answer;
                let fade = app.ui.anim(id((serial, at, "fade", i)), if q.missed.contains(&i) { 0.4 } else { 1.0 }, 300.0);
                let radius = app.ui.anim(id((serial, at, "shape", i)), if right { 28.0 } else { 18.0 }, 350.0);
                let e = picture(page_pic(&q.book, *n, true)).high(h).fill(p.surface, radius).named(number(i + 1));
                let e = if right { e.border(4.0, HOME) } else { e };
                e.moved(shake(i, app), 0.0).on(&mut app.ui, id((serial, at, "option", i)), move |a| answer_(a, i)).fade(fade)
            }).collect();
            ("picture", vec![grid(if wide { 3 } else { 1 }, 12.0, 12.0, kids).full()])
        }
        lesson::Kind::Meaning { options, answer } => {
            let kids = options.iter().enumerate().map(|(i, s)| {
                let right = q.won && i == *answer;
                let fade = app.ui.anim(id((serial, at, "fade", i)), if q.missed.contains(&i) { 0.4 } else { 1.0 }, 300.0);
                let radius = app.ui.anim(id((serial, at, "shape", i)), if right { 28.0 } else { 18.0 }, 350.0);
                stack(vec![text(s.clone(), BODY.at(18.0, 1.5), p.ink)]).justify(Side::Mid).full().least(0.0, 56.0).pad(20.0, 14.0).fill(if right { p.translit.tide } else { p.surface }, radius).moved(shake(i, app), 0.0).on(&mut app.ui, id((serial, at, "option", i)), move |a| answer_(a, i)).fade(fade)
            }).collect();
            ("meaning", vec![col(12.0, kids).full()])
        }
        lesson::Kind::Order { options, .. } => {
            // Words glide between the line and the bank
            let tile = |app: &mut App, i: usize| stack(vec![text(options[i].clone(), BODY.at(20.0, 1.55), p.recognition.ink)]).mid().least(0.0, 52.0).pad(16.0, 10.0).fill(p.recognition.fill, 12.0).on(&mut app.ui, id((serial, at, "option", i)), move |a| answer_(a, i)).flip(id((serial, at, "tile", i)), 1.0);
            let line: Vec<El> = q.chosen.iter().map(|i| tile(app, *i)).collect();
            let bank: Vec<El> = (0..options.len()).filter(|i| !q.chosen.contains(i)).map(|i| tile(app, i)).collect();
            let line = flow(10.0, 10.0, line).full().least(0.0, 72.0).pad(10.0, 10.0).fill(if q.won { p.translit.tide } else { CLEAR }, 18.0).border(1.5, if q.won { CLEAR } else { p.line }).moved(shake(99, app), 0.0);
            let mut both = col(18.0, vec![line, flow(10.0, 10.0, bank).least(0.0, 56.0)]).full();
            both.flip_root = true;
            ("order", vec![both])
        }
    };
    let said = if q.won { t("practice.right") } else if q.results.len() > at { t("practice.wrong") } else { String::new() };
    let mut kids = vec![text(tf(&format!("practice.{kind}"), &[("lang", t(&q.school))]), SMALL, p.third), text(now.text.clone(), ASKED, p.ink)];
    kids.extend(inside);
    let next = app.button(id("forward"), t("next"), Btn::Gold, None, forward).when(q.won);
    kids.push(row(12.0, vec![text(said, NAME, if q.won { p.translit.ink } else { p.recognition.ink }).grow(), next]).full());
    kids
}
fn answer_(app: &mut App, i: usize) { answer(app, i); app.ui.live = true }

fn score(app: &mut App, q: &Quiz, total: usize, serial: u64) -> Vec<El> {
    let p = app.p;
    let right = q.results.iter().filter(|r| **r).count();
    // The score is a small sun: one ray for each question
    let grown: Vec<f32> = (0..total).map(|i| app.ui.enter(id((serial, "ray", i, q.at)), 150.0 * i as f32, 500.0)).collect();
    let rays = draw(move |d, r| {
        let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
        for (i, v) in grown.iter().enumerate() { let a = TAU * i as f32 / total as f32 - TAU / 4.0; d.stick((cx + a.cos() * 57.0, cy + a.sin() * 57.0), (cx + a.cos() * (57.0 + 14.0 * v), cy + a.sin() * (57.0 + 14.0 * v)), 16.0 * v.min(1.0), if i < right { SCHOOL } else { p.surface3 }) }
        d.fill(Rect::new(cx - 40.0, cy - 40.0, 80.0, 80.0), 40.0, SCHOOL);
    });
    let sun = stack(vec![rays.full().tall(), text(number(right), Type { size: 44.0, line: 1.25, weight: 0, track: -0.03 }, rgb(0x16120E))]).mid().size(168.0, 168.0);
    let title = app.title(tf("practice.score", &[("n", number(right)), ("total", number(total))]));
    let lead = app.lead(match q.moved { 1.. => tf("practice.up", &[("lang", t(&q.school))]), 0 => t("practice.stay"), _ => tf("practice.down", &[("lang", t(&q.home))]) });
    let key = q.book.id.clone();
    let more = app.button(id("more"), t("practice.more"), Btn::Gold, None, begin);
    let read = app.button(id("read again"), t("book.open"), Btn::Plain, None, move |a| { a.back(); reader::open(a, &key) });
    let all = app.button(id("to books"), t("nav.read"), Btn::Quiet, None, |a| a.go(View::Read));
    vec![sun, title, lead, flow(10.0, 10.0, vec![more, read, all])]
}
