//! The teacher: setting up the key, and then the conversation.
use super::{settings::setting, *};
use crate::{app::*, bring, hand, net, store::*, task::{away, on}, teacher::{self as core, Answer, Message, VOICES}, tools, ui::{kit::*, parts::{say_it, Box1}, text::*}};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::Rc, sync::Arc};

const KEYS: &str = "https://aistudio.google.com/apikey";
const LIMITS: &str = "https://aistudio.google.com/usage";

/// What is written and not sent yet.
#[derive(Default)] pub struct Chat { text: String, photo: String, turn: u64, tail: Id, until: f64, pub heard: Id }

/// Sends a question to Habre, in the call when there is one, or queues it when unconfigured or busy.
pub fn ask_habre(app: &mut App, s: String) {
    if s.trim().is_empty() { return }
    if app.teacher.call.is_some() { core::write_to(app, &s); app.say(t("teacher.sent")); return }
    if !app.teacher.ready() || app.teacher.answer.is_some() { app.teacher.queue(&s); app.ui.live = true; app.go(View::Teacher); return }
    app.go(View::Teacher);
    core::ask(app, &s, String::new());
}

fn queued_bar(app: &mut App, label_key: &'static str) -> El {
    let p = app.p;
    let body = col(2.0, vec![text(t(label_key), COMPACT, p.second).lines(1), text(app.teacher.pending.clone(), SMALL, p.ink).lines(1)]).grow();
    let cancel = app.round(id(("queued cancel", label_key)), "close", t("cancel"), 44.0, None, |a| { a.teacher.clear_queue(); a.ui.live = true });
    row(8.0, vec![body, cancel]).full().pads([14.0, 6.0, 4.0, 6.0]).fill(p.surface, 12.0).border(1.0, p.line)
}

pub fn view(app: &mut App) -> El { if app.teacher.ready() { chat(app) } else { meet(app) } }

fn meet(app: &mut App) -> El {
    let p = app.p;
    let face = app.face(id("meet"), if app.ui.h < 680.0 { 150.0 } else { 220.0 }, "happy");
    let mut kids = vec![face, app.title(t("teacher.setup")).middle(), app.lead(t("teacher.setup.text")).middle()];
    if !app.teacher.pending.is_empty() { kids.push(queued_bar(app, "teacher.saved")) }
    kids.push(app.button(id("setup"), t("teacher.setup.start"), Btn::Gold, None, setup));
    kids.push(text(t("teacher.adults"), COMPACT, p.third).middle());
    let g = app.ui.gutter();
    let mut e = scroll(id("meet"), stack(vec![col(18.0, kids).align(Side::Mid).most(640.0)]).mid().full().tall().pad(g, 28.0));
    e.tall = true;
    e
}

#[derive(Default)] struct Setup { key: RefCell<String>, adult: Cell<bool>, busy: Cell<bool>, wrong: RefCell<String> }
fn save(app: &mut App, s: &Rc<Setup>) {
    if !s.adult.get() || s.busy.get() || s.key.borrow().trim().is_empty() { return }
    s.busy.set(true); s.wrong.borrow_mut().clear();
    let (s, sheet) = (s.clone(), app.sheet());
    app.go_on(async move {
        let key = s.key.borrow().clone();
        let r = core::save_key(key).await;
        s.busy.set(false);
        on(|a| if r.is_empty() { a.close_only(sheet); a.say(t("teacher.ready")) } else { a.ui.live = true });
        *s.wrong.borrow_mut() = r;
    });
}
fn step(app: &App, n: usize, s: &str, mut inside: Vec<El>) -> El {
    let p = app.p;
    let mut kids = vec![app.body(t(s))];
    kids.append(&mut inside);
    row(14.0, vec![stack(vec![text(number(n), NAME, p.recognition.ink)]).mid().size(40.0, 40.0).fill(p.recognition.fill, 20.0), col(12.0, kids).pads([0.0, 7.0, 0.0, 0.0]).grow()]).align(Side::Start).full()
}
fn setup(app: &mut App) {
    let s = Rc::new(Setup::default());
    app.ui.edits.remove(&id("key"));
    app.show(t("teacher.setup.start"), |a| { a.ui.edits.remove(&id("key")); }, move |a| {
        let p = a.p;
        let open = a.button(id("keys page"), t("teacher.step1.open"), Btn::Plain, Some("link"), |a| a.shell.clone().open_link(KEYS));
        // What Google's page looks like, so it stays in English
        let mock = |mark, s: &str| row(8.0, vec![icon(mark, p.indigo.ink, 18.0), text(s, SMALL, p.indigo.ink)]).pad(14.0, 8.0).fill(p.indigo.fill, 20.0);
        let mut three = vec![];
        let (x, y, z) = (s.clone(), s.clone(), s.clone());
        three.push(a.field(id("key"), Field { name: t("teacher.key"), hint: t("teacher.key"), hide: true, enter: Some(act(move |a| save(a, &y))), ..Field::default() }, move |_, v| { *x.key.borrow_mut() = v; x.wrong.borrow_mut().clear() }));
        if !s.wrong.borrow().is_empty() { three.push(text(t(&format!("teacher.error.{}", s.wrong.borrow())), SMALL, p.accent)) }
        let x = s.clone();
        three.push(a.check(id("adult"), s.adult.get(), t("teacher.adult"), move |a| { x.adult.set(!x.adult.get()); a.ui.live = true }));
        three.push(a.fine(t("teacher.privacy")));
        let ok = s.adult.get() && !s.busy.get() && !s.key.borrow().trim().is_empty();
        three.push(a.button(id("key save"), t(if s.busy.get() { "teacher.checking" } else { "teacher.save" }), Btn::Gold, None, move |a| save(a, &z)).when(ok));
        vec![step(a, 1, "teacher.step1", vec![open]), step(a, 2, "teacher.step2", vec![flow(10.0, 8.0, vec![mock("plus", "Create API key"), icon("next", p.second, 18.0), mock("copy", "Copy")])]), step(a, 3, "teacher.step3", three)]
    });
}

fn options(app: &mut App) {
    app.go_on(core::count(Value::Null));
    app.show(t("teacher.options"), |_| {}, |a| {
        let p = a.p;
        let (voice, model, models) = (a.state.voice.clone(), a.state.model.clone(), a.teacher.models());
        let mut kids = vec![setting(a, "teacher.voice", VOICES.iter().map(|v| (v.to_string(), v.to_string())).collect(), &voice, |a, v| { a.state.voice = v; a.state.save() })];
        kids.push(setting(a, "teacher.model", models.iter().map(|m| (m.0.clone(), m.1.rsplit(' ').next().unwrap_or("").to_string())).collect(), &model, |a, v| { a.state.model = v; a.state.save() }));
        let used = a.teacher.used.clone();
        let mut l = vec![a.name(t("teacher.used"))];
        match used["models"].as_object().filter(|m| !m.is_empty()) {
            None => l.push(a.lead(t("teacher.used.none"))),
            Some(all) => for (k, m) in all {
                let s = m["seconds"].as_u64().unwrap_or(0);
                l.push(a.small(models.iter().find(|x| x.0 == *k).map_or_else(|| t("teacher.call"), |x| x.1.clone())));
                let what = if s > 0 { tf("teacher.used.call", &[("n", number(((s + 30) / 60).max(1)))]) } else { tf("teacher.used.chat", &[("n", number(m["requests"].as_u64().unwrap_or(0)))]) };
                l.push(a.body(format!("{what} · {}", tf("teacher.used.tokens", &[("n", number(m["tokens"].as_u64().unwrap_or(0)))]))));
                if m["full"] == true { l.push(text(t("teacher.used.full"), NAME, p.accent)) }
            }
        }
        if let Some(next) = used["next"].as_i64() { let m = (next / 60_000 + hand::local()).rem_euclid(1440); l.push(a.fine(tf("teacher.used.next", &[("time", clock(m as u64))]))) }
        l.push(a.menu("link", t("teacher.limits"), p.ink, |a| a.shell.clone().open_link(LIMITS)));
        kids.push(col(8.0, l).full());
        kids.push(flow(10.0, 8.0, vec![a.button(id("new chat"), t("teacher.new"), Btn::Plain, None, |a| { core::clear(a); a.close() }), a.button(id("key remove"), t("teacher.key.remove"), Btn::Quiet, None, |a| { core::forget(a); a.close(); a.say(t("teacher.key.removed")) })]));
        kids
    });
}
fn call(app: &mut App) { app.go_on(async { if core::start_call().await { on(|a| a.go(View::Call)) } }); }

fn send(app: &mut App) {
    if app.teacher.answer.is_some() || app.chat.text.trim().is_empty() && app.chat.photo.is_empty() { return }
    let (s, p) = (std::mem::take(&mut app.chat.text), std::mem::take(&mut app.chat.photo));
    app.chat.turn += 1;
    app.ui.focus = Some(id(("ask", app.chat.turn)));
    core::ask(app, &s, p);
}

fn chat(app: &mut App) -> El {
    let p = app.p;
    let (g, wide) = (app.ui.gutter(), app.ui.wide());
    let all = app.teacher.thread.clone();
    let answer = app.teacher.answer.clone();
    let calling = app.teacher.call.is_some();
    let mut head = vec![app.title(t("teacher.name")).grow()];
    if !calling { head.push(app.button(id("call"), t("teacher.call"), Btn::Voice, Some("phone"), call)) }
    head.push(app.round(id("options"), "settings", t("teacher.options"), 44.0, None, options));
    let mut kids = vec![row(8.0, head).full().most(760.0).pads([0.0, 0.0, 0.0, 8.0])];
    if all.is_empty() {
        let face = app.face(id("hello"), if app.ui.h < 680.0 { 110.0 } else { 190.0 }, "idle");
        let asks = (1..=3).map(|n| { let s = t(&format!("teacher.ask{n}")); stack(vec![text(s.clone(), SMALL, p.ink)]).mid().least(0.0, 44.0).pad(16.0, 10.0).fill(p.surface, 12.0).on(&mut app.ui, id(("asks", n)), move |a| core::ask(a, &s, String::new())) }).collect();
        let hello = col(14.0, vec![face, app.head(t("teacher.hello")).middle(), app.lead(t("teacher.hello.text")).middle(), flow(8.0, 8.0, asks).justify(Side::Mid)]).align(Side::Mid).most(640.0);
        let mut e = scroll(id("hello"), stack(vec![hello]).mid().full().tall());
        e.tall = true;
        kids.push(e.grow());
    } else {
        // Follows what is new, unless nothing is
        let last = all.last().unwrap();
        let tail = id((all.len(), last.text.borrow().len() / 40, last.board.borrow().as_ref().map_or(0, |b| usize::from(b.some())), last.error.borrow().len(), answer.is_none()));
        // What is written comes a moment after the message itself
        if tail != app.chat.tail || app.ui.since(id("chat seen")) < 1.0 { app.chat.tail = tail; app.chat.until = app.ui.now + 700.0 }
        if app.ui.now < app.chat.until { app.ui.live = true; app.ui.rolls.entry(id("chat")).or_default().to = f32::MAX }
        let mut l: Vec<El> = vec![];
        for (i, m) in all.iter().enumerate() { let now = answer.clone().filter(|a| Rc::ptr_eq(&a.reply, m)); l.push(said(app, m, now, i)) }
        if answer.is_some() { let mood = app.teacher.mood(); l.push(app.face(id("answering"), 72.0, &mood)) }
        let mut e = scroll(id("chat"), col(0.0, vec![col(20.0, l).full().most(760.0)]).align(Side::Mid).full().pad(0.0, 12.0));
        e.tall = true;
        kids.push(e.grow());
    }
    if calling { kids.push(app.button(id("back to call"), t("call.back"), Btn::Voice, Some("phone"), |a| a.go(View::Call))) }
    else {
        let mut foot = vec![];
        if !app.teacher.pending.is_empty() { foot.push(queued_bar(app, "teacher.queued")) }
        if !app.chat.photo.is_empty() {
            let s: Arc<str> = app.chat.photo.as_str().into();
            let pic = picture(Pic { key: format!("photo/{}", id(&s)), read: Arc::new(move || Some(net::from_base64(&s))), crop: true }).tall().round(14.0);
            let drop = app.round(id("photo drop"), "close", t("delete"), 44.0, None, |a| { a.chat.photo.clear(); a.ui.live = true }).fill(p.ground, 22.0);
            foot.push(stack(vec![pic, stack(vec![drop]).align(Side::End).full().tall()]).size(128.0, 96.0).fill(p.surface, 14.0));
        }
        let camera = app.round(id("photo add"), "camera", t("teacher.photo"), 44.0, None, |a| {
            let Some(f) = a.shell.clone().pick(true).into_iter().next() else { return };
            a.go_on(async move { let d = away(move || std::fs::read(f).ok()).await; let s = match d { Some(d) => bring::small(d, 1600).await, None => None }; on(|a| match s { Some(s) => { a.chat.photo = s; a.ui.live = true } None => a.say(t("bring.bad")) }) });
        });
        let busy = answer.is_some();
        let some = busy || !app.chat.text.trim().is_empty() || !app.chat.photo.is_empty();
        let go = app.round(id("send"), if busy { "stop" } else { "send" }, t(if busy { "teacher.stop" } else { "teacher.send" }), 44.0, Some(Btn::Gold), |a| match a.teacher.answer.clone() { Some(x) => x.stop(a), None => send(a) }).fade(if some { 1.0 } else { 0.45 });
        let turn = app.chat.turn;
        foot.push(app.writing(id(("ask", turn)), t("teacher.write"), Box1 { first: app.chat.text.clone(), low: true, before: vec![camera], after: vec![go], enter: Some(act(send)), ..Box1::default() }, |a, s| a.chat.text = s));
        kids.push(col(8.0, foot).full().most(760.0).pads([0.0, 8.0, 0.0, 0.0]));
    }
    let bottom = dock::high(app) + if wide { 20.0 } else { 10.0 };
    col(0.0, kids).align(Side::Mid).full().tall().pads([g, if wide { 28.0 } else { 12.0 }, g, bottom])
}

fn said(app: &mut App, m: &Rc<Message>, now: Option<Rc<Answer>>, i: usize) -> El {
    let p = app.p;
    let s = m.text.borrow().clone();
    if m.who == "me" {
        let mut l = vec![];
        if m.photo { l.push(icon("image", p.second, 24.0)) }
        l.push(app.body(s));
        let most = (app.ui.w * 0.8).min(560.0);
        return stack(vec![row(10.0, l).align(Side::Start).pad(18.0, 12.0).most(most).fill(p.surface, 22.0)]).align(Side::End).full();
    }
    if m.blocks.borrow().0 != s {
        m.blocks.borrow_mut().0 = s.clone();
        let (m, s) = (m.clone(), s.clone());
        app.go_on(async move { let v = tools::ask("marks", json!([s])).await; m.blocks.borrow_mut().1 = v; on(|a| a.ui.live = true) });
    }
    let mut kids = vec![];
    let style = BODY.at(BODY.size, 29.0 / BODY.size);
    for b in m.blocks.borrow().1.as_array().into_iter().flatten() {
        let (mut s, mut strong) = (String::new(), vec![]);
        for r in b["runs"].as_array().into_iter().flatten() { let from = s.len(); s.push_str(r["t"].as_str().unwrap_or("")); if r["b"] == true { strong.push((from, s.len())) } }
        let mut e = text(s, style, p.ink);
        if let Kind::Text { bold, .. } = &mut e.kind { *bold = strong }
        let n = b["n"].as_str().map(str::to_string).or_else(|| b["n"].as_u64().map(|n| n.to_string())).unwrap_or_default();
        kids.push(if b["kind"] == "li" { row(10.0, vec![text(if n.is_empty() { "–".into() } else { format!("{}.", number(n)) }, style, p.third), e.grow()]).align(Side::Start).full() } else { e });
    }
    let err = m.error.borrow().clone();
    if !err.is_empty() {
        kids.push(text(t(&format!("teacher.error.{err}")), BODY, p.accent));
        if now.is_none() && app.teacher.can_retry(&err) {
            let locked = app.teacher.answer.is_some() || app.teacher.call.is_some();
            let (m1, m2) = (m.clone(), m.clone());
            let again = row(8.0, vec![icon("again", p.ink, 18.0), text(t("again"), LABEL, p.ink)]).least(0.0, 44.0).pad(14.0, 8.0).fill(p.surface, 12.0).border(1.0, p.line).named(t("again")).on(&mut app.ui, id(("retry", i)), move |a| core::retry(a, m1.clone())).when(!locked);
            let edit = row(8.0, vec![icon("write", p.second, 18.0), text(t("teacher.edit"), LABEL, p.second)]).least(0.0, 44.0).pad(12.0, 8.0).round(12.0).named(t("teacher.edit")).on(&mut app.ui, id(("edit", i)), move |a| {
                if let Some((raw, pic)) = core::payload_of(a, &m2) {
                    a.chat.text = raw;
                    a.chat.photo = pic;
                    a.chat.turn += 1;
                    a.ui.focus = Some(id(("ask", a.chat.turn)));
                    a.ui.live = true;
                }
            });
            kids.push(flow(8.0, 8.0, vec![again, edit]));
        }
    }
    let board = m.board.borrow().clone();
    if let Some(b) = board { kids.push(app.board(id(("said", Rc::as_ptr(&b) as usize)), &b, None)) }
    let found = m.found.borrow().clone();
    if !found.is_empty() { kids.push(app.found_rows(&found, |_| {})) }
    match now {
        Some(a) => if *a.state.borrow() == "working" { kids.push(app.fine(t(&format!("did.{}", a.doing.borrow())))) },
        None if !s.is_empty() => {
            let (a, b, c) = (s.replace("**", ""), s.clone(), s.replace("**", ""));
            let l = vec![
                app.round(id(("said speaker", i)), "speaker", t("reader.listen"), 44.0, None, move |x| { let s = a.clone(); x.go_on(async move { say_it(&s).await }); }),
                app.round(id(("said copy", i)), "copy", t("page.copy"), 44.0, None, move |x| { (x.ui.clip_set)(&b); x.say(t("page.copied")) }),
                app.round(id(("said keep", i)), "plus", t("page.keep"), 44.0, None, move |x| { let s = c.clone(); x.go_on(async move { pages::opening(bring::text("", &s)).await; }); }),
            ];
            kids.push(row(0.0, l.into_iter().map(|e| e.fade(0.7)).collect()).moved(-10.0, 0.0));
        }
        None => {}
    }
    col(10.0, kids).full().most(672.0)
}
