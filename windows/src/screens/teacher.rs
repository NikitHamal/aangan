//! Habre's own screen: setting up the key, then a call, a new chat, three things to start with and the chats so far. A chat opens on a
//! screen of its own.
use super::{settings::setting, *};
use crate::{app::*, bring, hand, net, store::*, task::{away, on}, teacher::{self as core, Answer, Message}, tools, ui::{kit::*, parts::{say_it, Box1}, text::*}};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::Rc, sync::Arc};

const KEYS: &str = "https://aistudio.google.com/apikey";
const LIMITS: &str = "https://aistudio.google.com/usage";

/// What is written and not sent yet.
#[derive(Default)] pub struct Chat { text: String, photo: String, turn: u64, tail: Id, until: f64, pub heard: Id }

/// Sends a question to Habre: in the call when there is one, or in a chat of its own.
pub fn ask_habre(app: &mut App, s: String) {
    if app.teacher.call.is_some() { return core::write_to(app, &s) }
    if !app.teacher.ready() { return app.go(View::Teacher) }
    core::fresh(app); app.above(View::Chat); core::ask(app, &s, String::new());
}

pub fn view(app: &mut App) -> El { if app.teacher.ready() { home(app) } else { meet(app) } }

fn meet(app: &mut App) -> El {
    let p = app.p;
    let (g, wide, side) = (app.ui.gutter(), app.ui.wide(), inside(app) >= 700.0);
    let size = if side { (inside(app) * 0.3).min(app.ui.h * 0.5).clamp(180.0, 320.0) } else { (app.ui.h * 0.24).clamp(110.0, 190.0) };
    let face = app.face(id("meet"), size, "happy");
    let words = col(16.0, vec![text(t("teacher.setup"), TITLE.at(if side { 32.0 } else { 25.0 }, if english() { 1.2 } else { 1.4 }), p.ink), app.lead(t("teacher.setup.text")).most(460.0), app.button(id("setup"), t("teacher.setup.start"), Btn::Gold, None, setup), text(t("teacher.adults"), COMPACT, p.second).most(460.0)]);
    let pad = if side { 52.0 } else { 22.0 };
    let desk = if side { row(40.0, vec![words.share(1.3), stack(vec![face]).mid().share(1.0)]).full() } else { col(18.0, vec![face, words]).full() };
    let desk = stack(vec![desk]).justify(Side::Mid).full().tall().pad(pad, pad).fill(p.indigo.fill, 26.0);
    let mut e = scroll(id("meet"), desk).pads([g, if wide { 26.0 } else { 14.0 }, g, if wide { 26.0 } else { 14.0 }]);
    e.tall = true;
    e
}

fn home(app: &mut App) -> El {
    let p = app.p;
    let (wide, room) = (app.ui.wide(), inside(app).min(1400.0));
    let side = room >= 780.0;
    let h = if side { (app.ui.w * 0.2).clamp(196.0, 272.0) } else { (room * 0.52).clamp(190.0, 250.0) };
    let w = if side { (room - 36.0) * 2.1 / 5.1 } else { room };
    let calling = app.teacher.call.is_some();
    let call = app.disc(id("call"), "phone", t(if calling { "call.back" } else { "teacher.call" }), true, |a| { if a.teacher.call.is_none() { core::fresh(a) } call(a) });
    let new = app.disc(id("new chat"), "chat", t("teacher.new"), false, |a| { core::fresh(a); a.go(View::Chat); a.ui.focus = Some(id(("ask", a.chat.turn))) });
    let size = (h * 0.8).min(w * 0.46);
    let mood = app.teacher.mood();
    let face = app.face(id("home face"), size, &mood);
    let art = stack(vec![face]).align(Side::End).justify(Side::End).full().tall().pads([0.0, 0.0, w * 0.035, h * 0.06]);
    let talk = pages::hero(app, p.indigo_paper(), t("teacher.hello"), vec![call, new], art, h, w * 0.94);
    let lh = if side { h } else { (room / 3.0).clamp(112.0, 190.0) };
    let starts: Vec<El> = [("c-water", p.red), ("growing", p.green), ("c-parts", p.blue)].into_iter().enumerate().map(|(i, (art, ground))| pages::leaf(app, id(("starts", i)), art, t(&format!("teacher.do{}", i + 1)), ground, lh, true, move |a| ask_habre(a, t(&format!("teacher.ask{}", i + 1)))).grow()).collect();
    let bring = if side { let mut all = vec![talk.share(2.1)]; all.extend(starts); row(12.0, all).full() } else { let gap = if wide { 12.0 } else { 8.0 }; col(gap, vec![talk, row(gap, starts).full()]).full() };
    let head = row(8.0, vec![app.title(t("nav.teacher")).grow(), app.round(id("options"), "settings", t("teacher.options"), 44.0, None, options)]).full();
    let mut kids = vec![head, bring];
    let chats = app.teacher.chats();
    if !chats.is_empty() {
        let n = ((room + 8.0) / 330.0).clamp(1.0, 3.0) as usize;
        let l = chats.into_iter().enumerate().map(|(i, c)| {
            let sign = stack(vec![icon(if c.spoken { "phone" } else { "chat" }, p.indigo.ink, 20.0)]).mid().size(44.0, 44.0).fill(p.indigo.fill, 14.0);
            let mut words = vec![text(c.title.clone(), LABEL, p.ink).lines(1)];
            if !c.last.is_empty() { words.push(text(c.last.clone(), COMPACT, p.second).lines(1)) }
            let n = c.id;
            row(14.0, vec![sign, col(1.0, words).grow()]).full().least(0.0, 68.0).pads([12.0, 10.0, 16.0, 10.0]).fill(p.surface, 20.0).named(c.title.clone()).on(&mut app.ui, id(("chat", n)), move |a| { core::open_chat(a, n); a.go(View::Chat) })
                .menu(move |a, _| { let mut l = vec![at_hand::deed("chat", "menu.open", move |a| { core::open_chat(a, n); a.go(View::Chat) })]; if a.teacher.call.is_none() { l.push(at_hand::deed("trash", "teacher.chat.delete", move |a| drop_chat(a, n)).danger()) } l })
                .arrive(&mut app.ui, id(("chat in", n)), i)
        }).collect();
        kids.push(col(12.0, vec![app.head(t("teacher.chats")), grid(n, 8.0, 8.0, l).full()]).full());
    }
    page(app, id("teacher home"), 1400.0, if wide { 28.0 } else { 22.0 }, kids)
}
/// Asks, and then takes a chat away.
fn drop_chat(app: &mut App, n: u64) {
    let title = app.teacher.chats().into_iter().find(|c| c.id == n).map_or(String::new(), |c| c.title);
    app.show(t("teacher.chat.delete"), |_| {}, move |a| vec![a.lead(title.clone()), flow(10.0, 8.0, vec![
        a.button(id("chat drop"), t("delete"), Btn::Danger, None, move |a| { a.close(); core::drop_chat(a, n); if matches!(&*a.view(), View::Chat) { a.back() } }), a.button(id("chat keep"), t("cancel"), Btn::Plain, None, |a| a.close())])]);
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
    row(14.0, vec![stack(vec![text(number(n), LABEL, p.ink)]).mid().size(34.0, 34.0).fill(p.amber.deep, 17.0), col(12.0, kids).pads([0.0, 5.0, 0.0, 0.0]).grow()]).align(Side::Start).full()
}
fn setup(app: &mut App) {
    let s = Rc::new(Setup::default());
    app.ui.edits.remove(&id("key"));
    app.show(t("teacher.setup.start"), |a| { a.ui.edits.remove(&id("key")); }, move |a| {
        let p = a.p;
        let open = a.button(id("keys page"), t("teacher.step1.open"), Btn::Plain, Some("link"), |a| a.shell.clone().open_link(KEYS));
        // What Google's page looks like, so it stays in English
        let near = a.ui.w < 390.0;
        let mock = |mark, s: &str| row(if near { 6.0 } else { 8.0 }, vec![icon(mark, p.indigo.ink, 18.0), text(s, SMALL, p.indigo.ink)]).pad(if near { 8.0 } else { 14.0 }, 8.0).fill(p.indigo.fill, 20.0);
        let mut three = vec![];
        let (x, y, z) = (s.clone(), s.clone(), s.clone());
        three.push(a.field(id("key"), Field { name: t("teacher.key"), hint: t("teacher.key"), hide: true, enter: Some(act(move |a| save(a, &y))), ..Field::default() }, move |_, v| { *x.key.borrow_mut() = v; x.wrong.borrow_mut().clear() }));
        if !s.wrong.borrow().is_empty() { three.push(text(t(&format!("teacher.error.{}", s.wrong.borrow())), SMALL, p.accent)) }
        let x = s.clone();
        three.push(a.check(id("adult"), s.adult.get(), t("teacher.adult"), move |a| { x.adult.set(!x.adult.get()); a.ui.live = true }));
        three.push(a.fine(t("teacher.privacy")));
        let ok = s.adult.get() && !s.busy.get() && !s.key.borrow().trim().is_empty();
        three.push(a.button(id("key save"), t(if s.busy.get() { "teacher.checking" } else { "teacher.save" }), Btn::Gold, None, move |a| save(a, &z)).when(ok));
        vec![step(a, 1, "teacher.step1", vec![open]), step(a, 2, "teacher.step2", vec![flow(if near { 5.0 } else { 10.0 }, 8.0, vec![mock("plus", "Create API key"), icon("next", p.second, 18.0), mock("copy", "Copy")])]), step(a, 3, "teacher.step3", three)]
    });
}

fn options(app: &mut App) {
    app.go_on(core::count(Value::Null));
    app.show(t("teacher.options"), |a| { core::stop_preview(a); core::clear_preview_error(a); }, |a| {
        let p = a.p;
        let (voice, model, voices, models) = (a.state.voice.clone(), a.state.model.clone(), a.teacher.voices(), a.teacher.models());
        let active_voice = voices.iter().find(|v| v.id == voice).or_else(|| voices.first()).cloned();
        let active_model = models.iter().find(|m| m.id == model).or_else(|| models.first()).cloned();
        let mut voice_kids = vec![setting(a, "teacher.voice", voices.iter().map(|v| (v.id.clone(), t(&v.label))).collect(), &voice, |a, v| {
            a.state.voice = v; a.state.save(); core::stop_preview(a); core::clear_preview_error(a);
        })];
        let status = a.teacher.preview.as_ref().map(|x| x.status.borrow().clone()).unwrap_or_else(|| "idle".into());
        let busy = status != "idle";
        let listen_label = t(match status.as_str() { "playing" => "teacher.voice.stop", "loading" => "teacher.voice.loading", _ => "teacher.voice.listen" });
        let listen = a.button(id("voice preview"), listen_label, Btn::Voice, Some(if busy { "stop" } else { "speaker" }), move |a| {
            if a.teacher.preview.is_some() { core::stop_preview(a) } else { let v = a.state.voice.clone(); core::preview_voice(a, v) }
        });
        let mut detail = vec![];
        if let Some(v) = &active_voice { detail.push(a.fine(format!("{} {}", t(&v.about), t("teacher.voice.next"))).most(420.0)) }
        detail.push(listen);
        voice_kids.push(flow(16.0, 10.0, detail).justify(Side::Between).full());
        if !a.teacher.preview_error.is_empty() { voice_kids.push(text(t(&format!("teacher.error.{}", a.teacher.preview_error)), SMALL, p.accent)) }
        let mut kids = vec![col(10.0, voice_kids).full()];
        let mut model_kids = vec![setting(a, "teacher.model", models.iter().map(|m| (m.id.clone(), t(&m.label))).collect(), &model, |a, v| { a.state.model = v; a.state.save() })];
        if let Some(m) = &active_model { model_kids.push(a.fine(format!("{} {}", t(&m.about), t("teacher.model.next")))) }
        kids.push(col(10.0, model_kids).full());
        let used = a.teacher.used.clone();
        let mut l = vec![a.name(t("teacher.used"))];
        match used["models"].as_object().filter(|m| !m.is_empty()) {
            None => l.push(a.lead(t("teacher.used.none"))),
            Some(all) => for (k, m) in all {
                let s = m["seconds"].as_u64().unwrap_or(0);
                l.push(a.small(models.iter().find(|x| x.id == *k).map_or_else(|| t("teacher.call"), |x| t(&x.label))));
                let what = if s > 0 { tf("teacher.used.call", &[("n", number(((s + 30) / 60).max(1)))]) } else { tf("teacher.used.chat", &[("n", number(m["requests"].as_u64().unwrap_or(0)))]) };
                l.push(a.body(format!("{what} · {}", tf("teacher.used.tokens", &[("n", number(m["tokens"].as_u64().unwrap_or(0)))]))));
                if m["full"] == true { l.push(text(t("teacher.used.full"), NAME, p.accent)) }
            }
        }
        if let Some(next) = used["next"].as_i64() { let m = (next / 60_000 + hand::local()).rem_euclid(1440); l.push(a.fine(tf("teacher.used.next", &[("time", clock(m as u64))]))) }
        l.push(a.button(id("limits"), t("teacher.limits"), Btn::Plain, Some("link"), |a| a.shell.clone().open_link(LIMITS)));
        kids.push(col(8.0, l).full());
        kids.push(flow(10.0, 8.0, vec![a.button(id("key remove"), t("teacher.key.remove"), Btn::Quiet, None, |a| { core::forget(a); a.close(); a.say(t("teacher.key.removed")) })]));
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

/// One conversation, on a screen of its own.
pub fn chat(app: &mut App) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let all = app.teacher.thread.clone();
    let answer = app.teacher.answer.clone();
    let calling = app.teacher.call.is_some();
    let mut head = vec![app.round(id("chat back"), "back", t("back"), 44.0, None, |a| a.back()), app.name(t("teacher.name")).lines(1).grow()];
    if !calling && !all.is_empty() { head.push(app.round(id("chat bin"), "trash", t("teacher.chat.delete"), 44.0, None, |a| { let n = core::chat_now(a); drop_chat(a, n) })) }
    if !calling { head.push(stack(vec![icon("phone", p.voice.ink, 22.0)]).mid().size(44.0, 44.0).fill(p.voice.fill, 22.0).named(t("teacher.call")).on(&mut app.ui, id("chat call"), call)) }
    let mut kids = vec![row(4.0, head).full().most(780.0).high(60.0).moved(if app.ui.w < 840.0 { -10.0 } else { 0.0 }, 0.0)];
    if all.is_empty() {
        let face = app.face(id("hello"), (app.ui.h * 0.2).clamp(96.0, 150.0), "idle");
        kids.push(stack(vec![col(14.0, vec![face, text(t("teacher.hello"), HEAD, p.ink).middle()]).align(Side::Mid)]).mid().full().tall().grow());
    } else {
        // Follows what is new, unless nothing is
        let last = all.last().unwrap();
        let tail = id((all.len(), last.text.borrow().len() / 40, last.board.borrow().as_ref().map_or(0, |b| usize::from(b.some())), last.error.borrow().len(), answer.is_none()));
        // What is written comes a moment after the message itself
        if tail != app.chat.tail || app.ui.since(id("chat seen")) < 1.0 { app.chat.tail = tail; app.chat.until = app.ui.now + 700.0 }
        if app.ui.now < app.chat.until { app.ui.live = true; app.ui.rolls.entry(id("chat")).or_default().to = f32::MAX }
        let mut l: Vec<El> = vec![];
        for (i, m) in all.iter().enumerate() { let now = answer.clone().filter(|a| Rc::ptr_eq(&a.reply, m)); l.push(said(app, m, now, i)) }
        if answer.is_some() { let mood = app.teacher.mood(); l.push(app.face(id("answering"), 48.0, &mood)) }
        let mut e = scroll(id("chat"), col(0.0, vec![col(18.0, l).full().most(760.0)]).align(Side::Mid).full().pad(0.0, 12.0));
        e.tall = true;
        kids.push(e.grow());
    }
    if calling { kids.push(app.button(id("back to call"), t("call.back"), Btn::Voice, Some("phone"), |a| a.go(View::Call)).moved(0.0, 4.0)) }
    else {
        let mut foot = vec![];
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
        // The way to send comes when there is something to send
        let after = if busy || !app.chat.text.trim().is_empty() || !app.chat.photo.is_empty() { vec![app.round(id("send"), if busy { "stop" } else { "send" }, t(if busy { "teacher.stop" } else { "teacher.send" }), 44.0, Some(Btn::Gold), |a| match a.teacher.answer.clone() { Some(x) => x.stop(a), None => send(a) })] } else { vec![] };
        let turn = app.chat.turn;
        foot.push(app.writing(id(("ask", turn)), t("teacher.write"), Box1 { first: app.chat.text.clone(), low: true, before: vec![camera], after, enter: Some(act(send)), ..Box1::default() }, |a, s| a.chat.text = s));
        kids.push(col(8.0, foot).full().most(760.0).pads([0.0, 6.0, 0.0, 0.0]));
    }
    col(0.0, kids).align(Side::Mid).full().tall().pads([g, 0.0, g, dock::high(app) + 14.0])
}

fn said(app: &mut App, m: &Rc<Message>, now: Option<Rc<Answer>>, i: usize) -> El {
    let p = app.p;
    let s = m.text.borrow().clone();
    if m.who == "me" {
        let mut l = vec![];
        if m.photo { l.push(icon("image", p.second, 22.0)) }
        l.push(app.body(s));
        let most = (app.ui.w * 0.8).min(560.0);
        return stack(vec![row(10.0, l).align(Side::Start).pad(16.0, 10.0).most(most).fill(p.indigo.fill, 20.0)]).align(Side::End).full();
    }
    if m.blocks.borrow().0 != s {
        m.blocks.borrow_mut().0 = s.clone();
        let (m, s) = (m.clone(), s.clone());
        app.go_on(async move { let v = tools::ask("marks", json!([s])).await; m.blocks.borrow_mut().1 = v; on(|a| a.ui.live = true) });
    }
    let writing = now.is_some();
    let mut kids = vec![];
    let style = BODY.at(15.0, 1.7);
    for b in m.blocks.borrow().1.as_array().into_iter().flatten() {
        let (mut s, mut strong) = (String::new(), vec![]);
        for r in b["runs"].as_array().into_iter().flatten() { let from = s.len(); s.push_str(r["t"].as_str().unwrap_or("")); if r["b"] == true { strong.push((from, s.len())) } }
        let mut e = text(s, style, p.ink);
        if let Kind::Text { bold, .. } = &mut e.kind { *bold = strong }
        let n = b["n"].as_str().map(str::to_string).or_else(|| b["n"].as_u64().map(|n| n.to_string())).unwrap_or_default();
        kids.push(if b["kind"] == "li" { row(10.0, vec![text(if n.is_empty() { "–".into() } else { format!("{}.", number(n)) }, style, p.third), e.grow()]).align(Side::Start).full() } else { e });
    }
    if !m.error.borrow().is_empty() { kids.push(text(t(&format!("teacher.error.{}", m.error.borrow())), BODY, p.accent)) }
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
    let e = col(10.0, kids).full().most(672.0);
    if s.is_empty() || writing { return e }
    let (a, b, c) = (s.replace("**", ""), s.clone(), s.replace("**", ""));
    e.menu(move |_, _| { let (a, b, c) = (a.clone(), b.clone(), c.clone()); vec![
        at_hand::deed("speaker", "reader.listen", move |x| { let s = a.clone(); x.go_on(async move { say_it(&s).await }); }),
        at_hand::deed("copy", "page.copy", move |x| { (x.ui.clip_set)(&b); x.say(t("page.copied")) }),
        at_hand::deed("plus", "page.keep", move |x| { let s = c.clone(); x.go_on(async move { pages::opening(bring::text("", &s)).await; }); })] })
}
