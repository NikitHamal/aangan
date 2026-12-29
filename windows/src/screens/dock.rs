//! What goes on while the reader is somewhere else: long work, and a call or an answer from Habre.
use super::*;
use crate::{app::*, store::*, teacher::{hang_up, mute}, ui::{canvas::*, text::*}, work::{Is, Work}};
use std::rc::Rc;

fn talks(app: &App) -> bool { let v = app.view(); if app.teacher.call.is_some() { !matches!(&*v, View::Call) } else { app.teacher.answer.is_some() && !matches!(&*v, View::Teacher) } }
/// How much room it takes above the foot of the window.
pub fn high(app: &App) -> f32 { let n = app.works.list.len() as f32; let h = n * 68.0 + if talks(app) { 78.0 } else { 0.0 }; if h > 0.0 { h + 12.0 } else { 0.0 } }

pub fn view(app: &mut App, _: &View) -> Option<El> {
    let mut kids = vec![];
    for w in app.works.list.clone() { let n = Rc::as_ptr(&w) as usize; let e = job(app, &w, n); kids.push(come(app, id(("job", n)), e)) }
    if talks(app) { let e = talk(app); kids.push(come(app, id("talk row"), e)) }
    if kids.is_empty() { return None }
    Some(col(8.0, kids).full().most(400.0))
}
fn come(app: &mut App, name: Id, e: El) -> El { let c = app.ui.enter(name, 0.0, 420.0); e.fade(c).moved(0.0, (1.0 - c) * 34.0) }

fn job(app: &mut App, w: &Rc<Work>, n: usize) -> El {
    let p = app.p;
    let failed = w.state.get() == Is::Failed;
    let paused = w.state.get() == Is::Paused;
    let part = app.ui.anim(id(("job part", n)), if failed { 0.0 } else { w.part() }, 300.0);
    let words = col(0.0, vec![text(w.name(), LABEL, p.ink).lines(1), text(w.says(), COMPACT, if failed { p.accent } else { p.second }).lines(if failed { 2 } else { 1 })]).grow();
    let (a, b) = (w.clone(), w.clone());
    let (first, second) = if failed {
        (
            app.round(id(("job retry", n)), "again", t("again"), 44.0, None, move |x| a.retry(x)),
            app.round(id(("job dismiss", n)), "close", t("close"), 44.0, None, move |x| b.dismiss(x)),
        )
    } else {
        (
            app.round(id(("job hold", n)), if paused { "play" } else { "pause" }, t(if paused { "job.continue" } else { "job.pause" }), 44.0, None, move |x| { a.pause(!paused); x.ui.live = true }),
            app.round(id(("job end", n)), "close", t("job.cancel"), 44.0, None, move |x| b.cancel(x)),
        )
    };
    let row = row(10.0, vec![icon(match w.kind { "read" => "text", "translate" => "translate", _ => "download" }, if failed { p.accent } else { p.ink }, 24.0), words, first, second]).full().least(0.0, 60.0).pads([16.0, 6.0, 6.0, 6.0]);
    let mut e = col(0.0, vec![draw(move |d, r| { d.fill(r, 22.0, p.ground); if !failed { d.clipped(Rect::new(r.x, r.b() - 4.0, r.w * part, 4.0), |d| d.fill(r, 22.0, p.translit.ink)); } d.border(r, 22.0, 1.0, p.line) }).full(), row]).full();
    e.kind = Kind::Under;
    e
}
fn talk(app: &mut App) -> El {
    let p = app.p;
    let (call, answer) = (app.teacher.call.clone(), app.teacher.answer.clone());
    let mood = app.teacher.mood();
    let doing = match (&call, &answer) { (Some(c), _) => c.busy.borrow().clone(), (_, Some(a)) if *a.state.borrow() == "working" => a.doing.borrow().clone(), _ => String::new() };
    let said = match (&call, &answer) { (Some(c), _) => c.lines.borrow().last().filter(|l| l.0 != "me").map_or(String::new(), |l| l.1.clone()), (_, Some(a)) => a.reply.text.borrow().clone(), _ => String::new() };
    let words = if !doing.is_empty() { t(&format!("did.{doing}")) } else if !said.is_empty() { let n = said.chars().count(); said.chars().skip(n.saturating_sub(110)).collect() } else { t(&format!("state.{}", match mood.as_str() { "happy" => "speaking", "idle" => "listening", m => m })) };
    let on = call.is_some();
    let face = app.face(id("dock face"), 56.0, &mood);
    let who = row(12.0, vec![face, text(words, SMALL.at(15.0, 1.4), p.ink).lines(2).grow()]).full().named(t(if on { "call.back" } else { "nav.teacher" })).on(&mut app.ui, id("dock talk"), move |a| a.go(if on { View::Call } else { View::Teacher }));
    let mut kids = vec![who.grow()];
    let mut button = |mark: &'static str, name: &'static str, fill: Color, ink: Color, f: Act| kids.push(stack(vec![icon(mark, ink, 24.0)]).mid().size(44.0, 44.0).fill(fill, 22.0).named(t(name)).on(&mut app.ui, id(("dock", mark)), move |a| f(a)));
    if let Some(c) = call {
        let off = c.muted.get();
        if off { button("mic-off", "call.unmute", p.voice.fill, p.voice.ink, act(|a| mute(a, false))) } else { button("mic", "call.mute", CLEAR, p.ink, act(|a| mute(a, true))) }
        button("phone-end", "call.end", p.accent, p.ground, act(hang_up));
    } else if let Some(x) = answer { button("stop", "teacher.stop", CLEAR, p.ink, act(move |a| x.stop(a))) }
    row(4.0, kids).full().pad(6.0, 6.0).fill(p.ground, 36.0).border(1.0, p.line)
}
