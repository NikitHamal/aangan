//! The teacher's board. New lines and strokes are drawn in one after the other; what is there stays still.
use super::{face::curve, text::*, *};
use crate::{app::App, store::number};
use serde_json::Value;

pub struct Shape { colour: String, strokes: Vec<Vec<(f32, f32)>>, dash: bool, full: bool, text: String, x: f32, y: f32 }
/// kind is text, step, sum, answer, ask or drawing.
pub struct Chalk { kind: String, n: String, text: String, shapes: Rc<Vec<Shape>>, h: f32 }
pub struct Board { pub raw: Value, title: String, turn: u64, pub items: Vec<Chalk> }
impl Board {
    pub fn of(raw: Value) -> Board {
        let s = |v: &Value| match v { Value::String(s) => s.clone(), Value::Number(n) => n.to_string(), _ => String::new() };
        let f = |v: &Value| v.as_f64().unwrap_or(0.0) as f32;
        let items = raw["items"].as_array().into_iter().flatten().map(|o| Chalk { kind: s(&o["kind"]), n: s(&o["n"]), text: s(&o["text"]), h: if o["h"].is_null() { 60.0 } else { f(&o["h"]) }, shapes: Rc::new(o["shapes"].as_array().into_iter().flatten().map(|x| Shape {
            colour: s(&x["colour"]), strokes: x["d"].as_array().into_iter().flatten().filter_map(|d| { let n: Vec<f32> = d.as_array()?.iter().map(f).collect(); (n.len() >= 2).then(|| curve(&n, 28)) }).collect(), dash: x["dash"] == true, full: x["full"] == true, text: s(&x["text"]), x: f(&x["x"]), y: f(&x["y"]),
        }).collect()) }).collect();
        Board { title: s(&raw["title"]), turn: raw["turn"].as_u64().unwrap_or(0), items, raw }
    }
}
/// How many lines were there before the newest ones came.
#[derive(Default)] pub struct Seen { old: usize, all: usize, turn: u64 }

fn long(l: &[(f32, f32)]) -> f32 { l.windows(2).map(|p| (p[1].0 - p[0].0).hypot(p[1].1 - p[0].1)).sum() }
/// A stretch of a line, by length.
fn cut(l: &[(f32, f32)], from: f32, to: f32) -> Vec<(f32, f32)> {
    let (mut out, mut at) = (vec![], 0.0);
    for p in l.windows(2) {
        let n = (p[1].0 - p[0].0).hypot(p[1].1 - p[0].1);
        if n > 0.0 && at + n > from && at < to {
            let on = |d: f32| { let t = ((d - at) / n).clamp(0.0, 1.0); (p[0].0 + (p[1].0 - p[0].0) * t, p[0].1 + (p[1].1 - p[0].1) * t) };
            if out.is_empty() { out.push(on(from)) }
            out.push(on(to));
        }
        at += n;
    }
    out
}

impl App {
    /// `live` draws it in as it comes. `name` tells one board from another.
    pub fn board(&mut self, name: Id, b: &Rc<Board>, live: bool, scrolls: bool) -> El {
        let p = self.p;
        let old = if live { let s = self.boards.entry(name).or_default(); if s.turn != b.turn { *s = Seen { turn: b.turn, ..Seen::default() } } if s.all != b.items.len() { s.old = s.all.min(b.items.len()); s.all = b.items.len(); if scrolls { self.ui.rolls.entry(id((name, "roll"))).or_default().to = f32::MAX } } s.old } else { usize::MAX };
        let mut kids = vec![];
        if !b.title.is_empty() { kids.push(self.head(b.title.clone())) }
        for i in 0..b.items.len() {
            let at = id((name, b.turn, i));
            let wait = if i < old { None } else { Some((i - old) as f32 * 260.0) };
            let x = &b.items[i];
            if x.kind == "drawing" { let e = self.drawing(at, x, wait); kids.push(e); continue }
            let body = BODY.at(19.0, 1.53);
            let line = match x.kind.as_str() {
                "step" => row(12.0, vec![stack(vec![text(number(&x.n), LABEL, p.indigo.ink)]).mid().size(32.0, 32.0).fill(p.indigo.fill, 16.0), text(x.text.clone(), body, p.ink).grow()]).align(Side::Start).full(),
                "sum" => text(x.text.clone(), Type { size: 25.0, line: 1.52, ..HEAD }, p.ink),
                k @ ("answer" | "ask") => { let tone = if k == "answer" { p.translit } else { p.recognition }; let mut l = vec![]; if k == "answer" { l.push(icon("check", tone.ink, 24.0).moved(0.0, 2.0)) } l.push(text(x.text.clone(), Type { weight: 2, ..body }, tone.ink)); row(12.0, l).align(Side::Start).pad(18.0, 12.0).fill(tone.fill, 18.0) }
                _ => text(x.text.clone(), body, p.ink),
            };
            let come = wait.map_or(1.0, |w| self.ui.enter(at, w, 620.0));
            let mut line = line.fade((come * 2.0).min(1.0)).moved(0.0, (1.0 - come) * 12.0);
            line.wipe = come;
            kids.push(line);
        }
        let inside = col(14.0, kids).full().pad(24.0, 22.0);
        if scrolls { let mut e = scroll(id((name, "roll")), inside).fill(p.surface, 26.0); e.tall = true; e } else { inside.fill(p.surface, 26.0) }
    }

    fn drawing(&mut self, name: Id, x: &Chalk, wait: Option<f32>) -> El {
        let p = self.p;
        // The strokes one after the other, each overlapping the next a little
        let mut all = 0.0;
        let pens: Vec<(usize, usize, f32, f32)> = x.shapes.iter().enumerate().flat_map(|(i, s)| s.strokes.iter().enumerate().map(move |(k, l)| (i, k, long(l)))).map(|(i, k, n)| { let ms = (160.0 + n * 5.0).min(700.0); let from = all; all += ms * 0.8; (i, k, from, ms) }).collect();
        let whole = all + 700.0;
        let at = wait.map_or(whole, |w| if self.ui.still { whole } else { (self.ui.since(name) as f32 - w).clamp(0.0, whole) });
        if at < whole { self.ui.live = true }
        let (shapes, h) = (x.shapes.clone(), x.h);
        let w = (self.ui.w - 2.0 * self.ui.gutter() - 48.0).min(560.0); // its height follows from its width, which is known once it was drawn
        let w = self.ui.width_of(name).unwrap_or(w);
        let mut e = draw(move |d, r| {
            d.ui.measured(name, r.w);
            let k = r.w / 104.0;
            let ink = |c: &str| match c { "red" => p.accent, "green" => p.translit.ink, "blue" => p.indigo.ink, "gold" => p.recognition.ink, _ => p.ink };
            let to = |l: &[(f32, f32)]| l.iter().map(|q| (r.x + (q.0 + 2.0) * k, r.y + (q.1 + 2.0) * k)).collect::<Vec<_>>();
            for &(i, n, from, ms) in &pens {
                let (s, l) = (&shapes[i], &shapes[i].strokes[n]);
                let part = ((at - from) / ms).clamp(0.0, 1.0);
                if part <= 0.0 { continue }
                let c = ink(&s.colour);
                if s.full { d.shape(&[to(l)], c.fade(part)) }
                else if s.dash { let n = long(l); let mut f = 0.0; while f < n { d.line(&to(&cut(l, f, f + 1.4)), 0.8 * k, c.fade(part)); f += 3.4 } }
                else { let l = if part >= 1.0 { to(l) } else { to(&cut(l, 0.0, long(l) * part)) }; d.line(&l, 0.8 * k, c) }
            }
            let shown = ((at - all) / 500.0).clamp(0.0, 1.0);
            if shown > 0.0 { for s in shapes.iter().filter(|s| !s.text.is_empty()) { d.words(&s.text, BODY.at(4.4 * k, 1.36), r.x + (s.x + 2.0) * k, r.y + (s.y + 2.0) * k, ink(&s.colour).fade(shown)) } }
        }).full().most(560.0).high(w * (h + 4.0) / 104.0);
        e.id = 0;
        e
    }
}
