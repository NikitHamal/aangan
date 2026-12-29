//! A call with Habre: the face, the board, what is being said, and the few things a call needs.
use super::*;
use crate::{app::*, camera::Camera, store::*, task::*, teacher::{hang_up, mute, show_board, write_to, Call}, ui::{board::Hands, canvas::*, kit::*, parts::Box1, text::*}};
use std::{cell::RefCell, rc::Rc, sync::Arc};

pub fn view(app: &mut App) -> El {
    let Some(c) = app.teacher.call.clone() else { return stack(vec![]).full().tall() };
    let p = app.p;
    let (w, h, g) = (app.ui.w, app.ui.h, app.ui.gutter());
    let board = c.open.get().then(|| c.board.clone());
    let (x, is_big) = (c.clone(), c.big.get());
    let hands = Some(Hands { drawn: act(|a| show_board(a, false)), look: act(|a| show_board(a, true)), big: act(move |a| { x.big.set(!x.big.get()); a.ui.live = true }), is_big });
    let wide = w >= 900.0;
    let mood = app.teacher.mood();
    let state = if c.busy.borrow().is_empty() { t(&format!("state.{}", if mood == "happy" { c.state.borrow().clone() } else { mood.clone() })) } else { t(&format!("did.{}", c.busy.borrow())) };
    let head = row(12.0, vec![app.round(id("away"), "down", t("call.away"), 44.0, None, |a| a.back()), app.name(t("teacher.name")), text(state, BODY, p.second).lines(1).grow(), text(clock(c.seconds()), SMALL, p.third)]).full().least(0.0, 64.0).pads([g - 10.0, 0.0, g, 0.0]);
    let big = 320.0f32.min(w * 0.74).min(h * 0.44);
    let size = app.ui.anim(id("face size"), match &board { Some(_) if wide => big.min(w * 0.28), Some(_) => 104.0, None => big }, 500.0);
    let who = who(app, &c, size, &mood);
    let name = id(("board", Rc::as_ptr(&c) as usize));
    let body = match board {
        Some(b) if is_big => stack(vec![app.board(name, &b, hands)]).full().tall().pads([g, 0.0, g, 12.0]),
        Some(b) if wide => { let (b, s) = (app.board(name, &b, hands), captions(app, &c, true)); row(28.0, vec![stack(vec![b]).full().tall().pads([0.0, 0.0, 0.0, 12.0]).share(1.5), col(20.0, vec![who, s]).mid().full().tall().share(1.0)]).align(Side::Start).full().pad(g, 0.0) }
        Some(b) => { let (b, s) = (app.board(name, &b, hands), captions(app, &c, false)); col(10.0, vec![row(14.0, vec![who, s.grow()]).full(), b.grow()]).full().pads([g, 0.0, g, 12.0]) }
        None => { let s = captions(app, &c, true); col(20.0, vec![who, s]).mid().full().pad(g, 0.0) }
    };
    let (muted, eye) = (c.muted.get(), c.camera.get());
    let acts = vec![
        deed(app, if muted { "mic-off" } else { "mic" }, "call.mic", muted, false, |a| { let on = a.teacher.call.as_ref().is_some_and(|c| c.muted.get()); mute(a, !on) }),
        deed(app, "camera", "call.camera", eye, false, camera),
        deed(app, "write", "call.write", false, false, write),
        deed(app, "board", "call.board", c.open.get(), false, |a| { if let Some(c) = &a.teacher.call { c.open.set(!c.open.get()) } a.ui.live = true }),
        deed(app, "phone-end", "call.end", false, true, hang_up),
    ];
    let foot = col(0.0, vec![row(0.0, acts.into_iter().map(El::grow).collect()).full().most(520.0).pads([8.0, 10.0, 8.0, 14.0])]).align(Side::Mid).full();
    col(0.0, vec![head, body.grow(), foot]).full().tall()
}
fn deed(app: &mut App, mark: &'static str, name: &'static str, on: bool, end: bool, f: impl Fn(&mut App) + 'static) -> El {
    let p = app.p;
    let shape = app.ui.anim(id((name, "shape")), f32::from(on || end), 350.0);
    let (fill, ink) = if end { (p.accent, p.ground) } else if on { (p.voice.fill, p.voice.ink) } else { (p.surface2, p.ink) };
    stack(vec![col(5.0, vec![stack(vec![icon(mark, ink, 24.0)]).mid().size(64.0, 48.0).fill(fill, 14.0 + 10.0 * shape), text(t(name), COMPACT, p.second).lines(1)]).align(Side::Mid)]).mid().named(t(name)).on(&mut app.ui, id(name), f)
}
fn write(app: &mut App) {
    let s = Rc::new(RefCell::new(String::new()));
    app.ui.edits.remove(&id("call text"));
    app.show(t("teacher.write"), |_| {}, move |a| {
        let (x, y) = (s.clone(), s.clone());
        let send = act(move |a| { let s = y.borrow().trim().to_string(); if !s.is_empty() { write_to(a, &s); a.close() } });
        let go = send.clone();
        let some = !s.borrow().trim().is_empty();
        vec![a.writing(id("call text"), t("teacher.write"), Box1 { enter: Some(send), ..Box1::default() }, move |_, v| *x.borrow_mut() = v), a.button(id("call send"), t("teacher.send"), Btn::Gold, Some("send"), move |a| go(a)).when(some)]
    });
    app.ui.focus = Some(id("call text"));
}
fn captions(app: &mut App, c: &Rc<Call>, middle: bool) -> El {
    let p = app.p;
    let lines = c.lines.borrow();
    let last = &lines[lines.len().saturating_sub(3)..];
    let mine = last.iter().rev().find(|l| l.0 == "me").map_or("", |l| &l.1).trim().to_string();
    let theirs = last.iter().rev().find(|l| l.0 != "me").map_or("", |l| &l.1).trim().to_string();
    let heard = id(&theirs);
    if heard != app.chat.heard { app.chat.heard = heard; app.ui.rolls.entry(id("captions")).or_default().to = f32::MAX }
    let mut kids = vec![];
    if middle && !mine.is_empty() { kids.push(text(mine, BODY, p.third).middle()) }
    if !theirs.is_empty() { let e = text(theirs, if middle { BODY.at(20.0, 1.6) } else { BODY }, p.ink); kids.push(if middle { e.middle() } else { e }) }
    let mut e = scroll(id("captions"), col(10.0, kids).align(if middle { Side::Mid } else { Side::Start }).full()).most(672.0);
    // Never more than its share of the window
    e.max_h = if middle { app.ui.h * 0.34 } else { 104.0 };
    e
}
fn who(app: &mut App, c: &Rc<Call>, size: f32, mood: &str) -> El {
    let mut kids = vec![app.face(id("call face"), size, mood)];
    if c.camera.get() {
        let w = size * if size < 150.0 { 0.6 } else { 0.38 };
        let eyes = c.eye.borrow().clone();
        let ground = app.p.ground;
        // The picture before stays under the new one until that is ready
        kids.push(stack(vec![draw(move |d, r| {
            d.fill(r, 18.0, rgb(0x0B0C10));
            for (n, b) in &eyes { let b = b.clone(); d.image(&Pic { key: format!("eye/{n}"), read: Arc::new(move || Some(b.to_vec())), crop: true }, r, 18.0) }
            d.border(r, 18.0, 3.0, ground);
        }).size(w, w * 0.75).moved(12.0, 0.0)]).align(Side::End).justify(Side::End).size(size, size));
    }
    stack(kids).size(size, size)
}

/// Turns the camera on or off. The teacher gets a picture every second.
fn camera(app: &mut App) { let on = app.teacher.call.as_ref().is_some_and(|c| !c.camera.get()); look(app, on) }
pub fn look(app: &mut App, yes: bool) {
    let Some(c) = app.teacher.call.clone() else { return };
    if c.camera.replace(yes) || !yes { app.ui.live = true; return }
    app.ui.live = true;
    app.go_on(async move {
        let (send, mut take) = queue();
        let eye = Camera::open(c.want.clone(), move |f| send.send(f));
        let mut n = 0;
        while c.camera.get() && on(|a| a.teacher.call.as_ref().is_some_and(|x| Rc::ptr_eq(x, &c))) {
            let Some(f) = take.next().await else { break };
            let Some(f) = f else { on(|a| a.say(t("camera.denied"))); break };
            n += 1;
            { let mut e = c.eye.borrow_mut(); if e.len() > 2 { e.remove(0); } e.push((n, f.small)) }
            if f.full.is_some() { *c.full.borrow_mut() = f.full }
            if let Some(b) = f.large { c.picture(&b) }
            on(|a| { a.ui.pics.forget(&format!("eye/{}", n.saturating_sub(4))); a.ui.live = true });
        }
        drop(eye);
        c.camera.set(false); c.eye.borrow_mut().clear();
        on(|a| { a.ui.pics.forget("eye/"); a.ui.live = true });
    });
}
