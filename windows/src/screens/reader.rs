//! Reading a book: one picture, two languages, a voice to hear and an ear that listens.
use super::*;
use crate::{app::*, books::*, lesson::{sentences, words}, sound::{self, Mic, Playing}, store::*, ui::{kit::*, text::*}};
use std::{collections::HashMap, rc::Rc, sync::Arc};

#[derive(Clone, Copy, PartialEq, Debug)] pub enum Mark { Now, Ask, Good, Soft }
#[derive(Default)] pub enum Ear { #[default] Quiet, Listening(Mic), Thinking }
struct Speaking { is_home: bool, whole: bool, sound: Playing, marks: Vec<i32>, owner: Vec<usize> }

pub struct Reader {
    pub book: Arc<OpenBook>, pub info: Arc<Book>, pub home: String, pub school: String, pub page: usize, way: i32, turned: f64, pub peek: bool,
    pub marks: [HashMap<usize, Mark>; 2], pub message: Option<String>, action: Option<(String, Act)>, pub ear: Ear, sentence: usize,
    speaking: Option<Speaking>, reveal: Vec<(f64, usize, usize, Mark)>,
    /// Counts what was asked for, so that a late answer to something older is dropped.
    turn: u64,
}
impl Reader {
    pub fn quiet(&mut self) { self.turn += 1; self.speaking = None; if let Ear::Listening(m) = &self.ear { m.stop() } self.ear = Ear::Quiet; self.marks = Default::default(); self.reveal.clear() }
    pub fn last(&self) -> usize { self.book.pages.len() - 1 }
    pub fn sounding(&self) -> bool { self.speaking.is_some() }
}

/// Opens a book that is on this computer.
pub fn open(app: &mut App, key: &str) {
    let (Some(info), Some(book)) = (app.books.book(key), app.books.open(key)) else { app.books.remove(key); return app.say(t("error.file")) };
    let at = app.state.progress(key);
    let home = app.books.home_of(&info, &app.state.home, &app.state.school);
    let school = app.books.school_of(&info, &home, &app.state.school);
    let page = if at.done { 0 } else { at.page.min(book.pages.len() - 1) };
    app.state.note(key, |p| p.page = page);
    app.go(View::Reader(Box::new(Reader { book: Arc::new(book), info, home, school, page, way: 0, turned: 0.0, peek: false, marks: Default::default(), message: None, action: None, ear: Ear::Quiet, sentence: 0, speaking: None, reveal: vec![], turn: 0 })));
}
fn me(app: &mut App) -> Option<&mut Reader> { if let View::Reader(r) = app.view() { Some(r) } else { None } }

pub fn turn(app: &mut App, by: i32) {
    let now = app.ui.now;
    let Some(r) = me(app) else { return };
    let to = r.page as i32 + by;
    if to < 0 { return }
    r.quiet(); r.message = None; r.action = None; r.sentence = 0; r.peek = false;
    let key = r.info.id.clone();
    if to as usize > r.last() { app.state.note(&key, |p| { p.page = 0; p.done = true }); return practice::open_end(app, &key) }
    r.page = to as usize; r.way = by; r.turned = now;
    app.state.note(&key, |p| p.page = to as usize);
}

fn line(app: &mut App, is_home: bool) -> Option<(String, String)> {
    let r = me(app)?;
    let (b, n, l) = (r.book.clone(), r.page, if is_home { r.home.clone() } else { r.school.clone() });
    Some((app.books.text(&b, n, &l), l))
}

pub fn hear(app: &mut App, is_home: bool) {
    let Some((words_, lang)) = line(app, is_home) else { return };
    let r = me(app).unwrap();
    let again = r.speaking.as_ref().is_some_and(|s| s.is_home == is_home && s.whole);
    r.quiet();
    if again { return }
    let (key, n) = (r.info.id.clone(), r.page);
    if let Some((pcm, rate)) = app.books.sound_of(&key, n, &lang).as_deref().and_then(sound::from_wav) {
        me(app).unwrap().speaking = Some(Speaking { is_home, whole: true, sound: sound::play(pcm, rate), marks: vec![], owner: vec![] });
        app.ui.live = true;
    } else if lang == "ne" || lang == "en" { app.need("voice", move |a| speak(a, is_home, &words_, &lang)) }
    // No voice is made up for a language that has none. Someone who speaks it can record it.
    else { r_note(app, t("reader.nospeech"), Some((t("reader.record"), act(move |a| { let l = lang.clone(); a.go(View::Begin(Box::new(studio::Begin::new(a, &key, Some(&l))))) })))) }
}
fn r_note(app: &mut App, s: String, action: Option<(String, Act)>) { if let Some(r) = me(app) { r.message = Some(s); r.action = action } }

fn speak(app: &mut App, is_home: bool, s: &str, lang: &str) {
    let list = words(s);
    // "word ।" is one word here and two to the voice
    let owner = list.iter().enumerate().flat_map(|(i, w)| w.split(' ').map(move |_| i)).collect();
    say(app, list.join(" "), lang, 0.92, is_home, owner, None);
}
fn say(app: &mut App, s: String, lang: &str, rate: f32, is_home: bool, owner: Vec<usize>, word: Option<usize>) {
    let serial = app.serial();
    let Some(r) = me(app) else { return };
    r.turn += 1;
    let (turn, lang, jobs) = (r.turn, lang.to_string(), app.jobs.clone());
    app.tools.run("voice", move |m| {
        let got = m.as_ref().map_err(Clone::clone).and_then(|m| m.say(&s, &lang, rate));
        jobs.done(move |a| {
            if a.serial() != serial { return }
            let Some(r) = me(a).filter(|r| r.turn == turn) else { return };
            if let Ok(x) = got {
                if let Some(i) = word { r.marks[usize::from(!is_home)] = HashMap::from([(i, Mark::Now)]) }
                r.speaking = Some(Speaking { is_home, whole: word.is_none(), sound: sound::play(x.pcm, 24000), marks: x.marks, owner });
            }
            a.ui.live = true;
        });
    });
}
pub fn say_word(app: &mut App, is_home: bool, i: usize) {
    let Some((s, lang)) = line(app, is_home) else { return };
    if (lang != "ne" && lang != "en") || !matches!(me(app).unwrap().ear, Ear::Quiet) { return }
    if !app.tools.has("voice") { return hear(app, is_home) }
    let Some(w) = words(&s).get(i).cloned() else { return };
    let r = me(app).unwrap();
    r.speaking = None;
    say(app, w, &lang, 0.85, is_home, vec![], Some(i));
}

/// Which line the helper can follow: Nepali only, and only one the child can see. True for the home line.
fn aloud(app: &mut App) -> Option<bool> {
    let (h, s) = (line(app, true)?.0, line(app, false)?.0);
    let step = if h.is_empty() { 4 } else if s.is_empty() { 1 } else { app.state.bridge };
    let r = me(app)?;
    if r.school == "ne" && step > 1 && !s.is_empty() { Some(false) } else if r.home == "ne" && step < 4 && !h.is_empty() { Some(true) } else { None }
}
pub fn listen(app: &mut App) {
    match me(app).map(|r| &r.ear) { Some(Ear::Quiet) => {} Some(Ear::Listening(m)) => return m.stop(), _ => return }
    if aloud(app).is_some() { app.need("ear", follow) }
}
fn follow(app: &mut App) {
    let Some(is_home) = aloud(app) else { return };
    let Some((s, _)) = line(app, is_home) else { return };
    let all = sentences(&s);
    if all.is_empty() { return }
    app.tools.run("ear", |_| {}); // opens while the child begins to read
    let serial = app.serial();
    let r = me(app).unwrap();
    r.quiet(); r.action = None;
    let n = r.sentence.min(all.len() - 1);
    let from: usize = all[..n].iter().map(|x| words(x).len()).sum();
    let list = words(&all[n]);
    let side = usize::from(!is_home);
    for i in 0..list.len() { r.marks[side].insert(from + i, Mark::Ask); }
    let mic = Mic::default();
    r.message = Some(t("ear.note")); r.ear = Ear::Listening(mic.clone());
    let (turn, last) = (r.turn, n + 1 == all.len());
    app.ui.live = true;
    app.jobs.run(move || sound::record(&mic, true, 20), move |a, wave| {
        if a.serial() != serial { return }
        let Some(r) = me(a).filter(|r| r.turn == turn) else { return };
        let Some(wave) = wave else { r.quiet(); r.message = None; return a.say(t("mic.denied")) };
        r.ear = Ear::Thinking;
        let (jobs, words_) = (a.jobs.clone(), list.join(" "));
        a.tools.run("ear", move |m| {
            let got = m.as_ref().map_err(Clone::clone).and_then(|m| m.follow(&wave, &words_));
            jobs.done(move |a| {
                if a.serial() != serial { return }
                let now = a.ui.now;
                let Some(r) = me(a).filter(|r| r.turn == turn) else { return };
                r.ear = Ear::Quiet; r.marks = Default::default();
                let Some(heard) = got.ok().filter(|h| !h.text.trim().is_empty()) else { r.message = Some(t("ear.none")); return };
                // Joined signs such as "word ।" count as one word on the page, so the scores are shared out again
                let mut at = 0;
                let scores: Vec<u8> = list.iter().map(|w| { let k = w.split(' ').count(); let v = (at..at + k).map(|i| heard.words.get(i).copied().unwrap_or(0)).max().unwrap_or(0); at += k; v }).collect();
                let good = scores.iter().filter(|v| **v >= 60).count();
                r.message = Some(if good == list.len() { t("ear.all") } else { tf("ear.result", &[("n", number(good)), ("total", number(list.len()))]) });
                if !last && good * 3 >= list.len() * 2 { r.action = Some((t("reader.nextsentence"), act(|a| { if let Some(r) = me(a) { r.sentence += 1 } listen(a) }))) }
                r.reveal = scores.iter().enumerate().map(|(i, v)| (now + i as f64 * 70.0, side, from + i, if *v >= 60 { Mark::Good } else { Mark::Soft })).collect();
                a.ui.live = true;
            });
        });
    });
}

pub fn tick(app: &mut App) {
    let now = app.ui.now;
    let Some(r) = me(app) else { return };
    let mut live = false;
    let mut over = false;
    if let Some(s) = &r.speaking {
        live = true;
        match s.sound.at() {
            None => over = true,
            Some(at) => if !s.owner.is_empty() { if let Some(w) = s.marks.iter().rposition(|m| i64::from(*m) <= at).and_then(|i| s.owner.get(i)) { r.marks[usize::from(!s.is_home)] = HashMap::from([(*w, Mark::Now)]) } },
        }
    }
    if over { r.speaking = None; r.marks = Default::default() }
    if let Ear::Listening(_) = r.ear { live = true }
    if !r.reveal.is_empty() { live = true; while r.reveal.first().is_some_and(|x| x.0 <= now) { let x = r.reveal.remove(0); r.marks[x.1].insert(x.2, x.3); } }
    if live { app.ui.live = true }
}

pub struct Lines<'a> { pub key: Id, pub home: &'a str, pub school: &'a str, pub home_lang: &'a str, pub school_lang: &'a str, pub step: i64, pub peek: bool, pub marks: Option<&'a [HashMap<usize, Mark>; 2]>, pub playing: Option<bool>, pub buttons: bool }

/// Two lines, one page: the home language and the school language, sized by the bridge step. Lines without text are left out.
pub fn crossing(app: &mut App, l: &Lines) -> El {
    let p = app.p;
    let at = if l.home.is_empty() { 4 } else if l.school.is_empty() { 1 } else { l.step };
    let order: &[bool] = match at { 1 => &[true], 2 => &[true, false], 3 => &[false, true], _ if l.peek => &[false, true], _ => &[false] };
    let large = (app.ui.w * 0.011 + 17.6).clamp(22.0, 32.0);
    let mut kids = vec![];
    for &is_home in order {
        let big = is_home == (at <= 2);
        let size = if big { large } else { 17.0 };
        let (s, lang, tone) = if is_home { (l.home, l.home_lang, p.translit) } else { (l.school, l.school_lang, p.recognition) };
        let list = words(s);
        let mut starts = vec![0];
        for w in &list { starts.push(starts.last().unwrap() + w.len() + 1) }
        let mut body = text(list.join(" "), BODY.at(size, if big { 1.5 } else { 1.65 }), if big { p.ink } else { p.second });
        if let Kind::Text { marks, tap, .. } = &mut body.kind {
            if let Some(m) = l.marks { *marks = m[usize::from(!is_home)].iter().filter(|(i, _)| **i < list.len()).map(|(i, m)| (starts[*i], starts[*i] + list[*i].len(), match m { Mark::Now => p.voice.tide, Mark::Ask => p.surface2, Mark::Good => p.translit.tide, Mark::Soft => p.recognition.tide })).collect() }
            if l.buttons { *tap = Some((starts.clone(), Rc::new(move |a, i| say_word(a, is_home, i)))) }
        }
        let mut kid = vec![];
        if l.buttons {
            let on = l.playing == Some(is_home);
            kid.push(stack(vec![icon(if on { "stop" } else { "speaker" }, tone.ink, 24.0)]).mid().size(44.0, 44.0).fill(if on { tone.tide } else { p.surface }, 22.0).named(format!("{}, {}", t("reader.listen"), t(lang))).on(&mut app.ui, id((l.key, "hear", is_home)), move |a| hear(a, is_home)));
        }
        kid.push(col(0.0, vec![text(t(lang), COMPACT, tone.ink), body]).grow());
        let come = app.ui.enter(id((l.key, is_home, at == 4 && l.peek)), 0.0, 520.0);
        let fresh = app.ui.since(l.key) > 600.0;
        let e = row(10.0, kid).align(Side::Start).full().flip(id((l.key, is_home, "line")), size);
        kids.push(if fresh { e.fade(come) } else { e });
    }
    if at == 4 && !l.home.is_empty() && !l.peek && l.buttons { let c = p.second; kids.push(app.link(id((l.key, "peek")), tf("reader.peek", &[("lang", t(l.home_lang))]), SMALL, c, |a| if let Some(r) = me(a) { r.peek = true }).least(0.0, 44.0)) }
    let mut e = col(18.0, kids).full();
    e.flip_root = true;
    e
}

/// The bar at the top of a screen that is laid over the others.
pub fn header(app: &mut App, title: String, count: String, part: Option<f32>, actions: Vec<El>) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let mut kids = vec![app.round(id("close"), "close", t("close"), 44.0, None, |a| a.back()), app.name(title).lines(1).grow()];
    if !count.is_empty() && app.ui.w >= 360.0 { kids.push(text(count, SMALL, p.third)) }
    kids.extend(actions);
    let mut all = vec![row(8.0, kids).full().high(60.0).pads([g - 10.0, 0.0, g, 0.0])];
    if let Some(v) = part { all.push(app.meter(id("header part"), v, 3.0, 0.0)) }
    col(0.0, all).full()
}

pub fn view(app: &mut App, r: &mut Reader, serial: u64) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let (n, last) = (r.page, r.last());
    let (home, school) = (app.books.text(&r.book, n, &r.home), app.books.text(&r.book, n, &r.school));
    let step = app.state.bridge;
    let shown = if home.is_empty() { 4 } else if school.is_empty() { 1 } else { step };
    let can = (r.school == "ne" && shown > 1 && !school.is_empty()) || (r.home == "ne" && shown < 4 && !home.is_empty());
    let count = tf("reader.page", &[("n", number(n + 1)), ("total", number(last + 1))]);
    let head = header(app, r.info.name(&app.state.home).to_string(), count, Some((n + 1) as f32 / (last + 1) as f32), vec![]);

    // The new page comes from the side it was turned to, and the old one leaves
    let k = if r.way == 0 || app.ui.still { 1.0 } else { ease(((app.ui.now - r.turned) / 460.0) as f32) };
    if k < 1.0 { app.ui.live = true }
    let across = app.ui.w > app.ui.h;
    let (book, way) = (r.book.clone(), r.way as f32);
    if n < last { app.ui.pics.ahead = Some(page_pic(&book, n + 1, false)) }
    let from = (n as i32 - r.way).clamp(0, last as i32) as usize;
    let radius = if across { 26.0 } else { 0.0 };
    let mut pic = draw(move |d, q| {
        d.fill(q, radius, p.surface);
        let i = q.grow(if radius > 0.0 { -1.0 } else { 0.0 });
        d.clipped(i, |d| {
            if k < 1.0 { let a = (1.0 - k * 1.3).max(0.0); d.with(a, -way * 0.18 * q.w * k, |d| d.image(&page_pic(&book, from, false), i, 12.0)) }
            d.with(k, way * 0.34 * q.w * (1.0 - k), |d| d.image(&page_pic(&book, n, false), i, 12.0));
        });
    }).full().tall();
    pic.swipe = Some(Rc::new(|a, d| turn(a, if d < 0.0 { 1 } else { -1 })));
    pic.clip = true; pic.id = id("picture");

    let playing = r.speaking.as_ref().filter(|s| s.whole).map(|s| s.is_home);
    let lines = crossing(app, &Lines { key: id((serial, n)), home: &home, school: &school, home_lang: &r.home, school_lang: &r.school, step, peek: r.peek, marks: Some(&r.marks), playing, buttons: true }).fade(k).moved(way * 40.0 * (1.0 - k), 0.0);
    let mut words = scroll(id((serial, n, "text")), stack(vec![lines]).justify(if across { Side::Mid } else { Side::Start }).full().tall().pad(6.0, 10.0));
    words.tall = true;
    let mut side = vec![words.grow()];
    if let Some(m) = &r.message { let busy = !matches!(r.ear, Ear::Quiet); side.push(text(m.clone(), if busy { COMPACT } else { BODY }, if busy { p.third } else { p.ink }).pad(6.0, 8.0)) }
    if let Some((name, f)) = r.action.clone() { side.push(stack(vec![app.button(id("reader action"), name, Btn::Plain, Some("mic"), move |a| f(a))]).pads([6.0, 0.0, 0.0, 10.0])) }
    if can {
        let (label, loud) = match &r.ear { Ear::Quiet => (t("reader.aloud"), 0.0), Ear::Listening(m) => (t("ear.listening"), m.loud()), Ear::Thinking => (t("tool.opening"), 0.0) };
        let b = app.mic_button(id("aloud"), label, matches!(r.ear, Ear::Listening(_)), loud, listen).when(!matches!(r.ear, Ear::Thinking));
        side.push(stack(vec![b]).pads([6.0, 0.0, 0.0, 4.0]));
    }
    let side = col(0.0, side);
    let body = if across { row(32.0, vec![pic.share(1.15), side.tall().share(1.0)]).align(Side::Start).full().pads([g, 14.0, g, 0.0]) }
    else { let shape = Some(&r.book.pages[n]).filter(|q| q.h > 0.0).map_or(1.33, |q| q.w / q.h).clamp(1.05, 2.4); col(0.0, vec![pic.high((app.ui.w / shape).min(app.ui.h * 0.46).round()), side.full().pad(g - 6.0, 0.0).grow()]) };
    let size = if app.ui.w < 360.0 { 48.0 } else { 56.0 };
    let back = if n > 0 { app.round(id("turn back"), "back", t("back"), size, Some(Btn::Plain), |a| turn(a, -1)) } else { space(size, size) };
    let steps = app.bridge();
    let next = app.round(id("turn"), "next", t("next"), size, Some(Btn::Gold), |a| turn(a, 1));
    col(0.0, vec![head, body.grow(), row(0.0, vec![back, steps, next]).justify(Side::Between).full().pad(g, 10.0)]).full().tall()
}
