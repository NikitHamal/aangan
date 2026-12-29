//! Habre. The shapes come from core/js/avatar.js, frame by frame; the colours of the ground come from the theme.
use super::{canvas::*, *};
use crate::{app::App, task::on};
use std::cell::Cell;

#[derive(Clone, Copy)] enum Ink { Tone(usize), Is(Color) }
struct Piece { fill: Option<Ink>, line: Option<Ink>, w: f32, points: Vec<(f32, f32)> }
const TONES: [&str; 11] = ["rest", "rest-far", "listen", "listen-far", "think", "think-far", "speak", "speak-far", "happy", "happy-far", "mark"];
pub struct Face { n: u64, now: Rc<Vec<Piece>>, asked: bool, last: f64, was: String, pub seen: f64 }

/// Points along a start point and cubic curves of six numbers each.
pub fn curve(n: &[f32], steps: usize) -> Vec<(f32, f32)> {
    let mut out = vec![(n[0], n[1])];
    let mut at = (n[0], n[1]);
    for c in n[2..].chunks_exact(6) {
        for i in 1..=steps { let t = i as f32 / steps as f32; let u = 1.0 - t; let q = |a: f32, b: f32, c: f32, d: f32| u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d; out.push((q(at.0, c[0], c[2], c[4]), q(at.1, c[1], c[3], c[5]))) }
        at = (c[4], c[5]);
    }
    out
}
fn ink(s: &str) -> Option<Ink> { if s.is_empty() { None } else if let Some(h) = s.strip_prefix('#') { u32::from_str_radix(h, 16).ok().map(|v| Ink::Is(rgb(v))) } else { TONES.iter().position(|t| *t == s).map(Ink::Tone) } }
/// One frame as the script writes it: fill|line|width|ten times each number, and ; between shapes.
fn pieces(s: &str) -> Vec<Piece> {
    s.trim_matches('"').split(';').filter_map(|p| {
        let mut f = p.split('|');
        let (fill, line, w) = (ink(f.next()?), ink(f.next()?), f.next()?.parse::<f32>().ok()? / 10.0);
        let n: Vec<f32> = f.next()?.split(' ').filter_map(|v| v.parse::<f32>().ok()).map(|v| v / 10.0).collect();
        (n.len() >= 8).then(|| Piece { fill, line, w, points: curve(&n, 9) })
    }).collect()
}
thread_local! { static COUNT: Cell<u64> = const { Cell::new(0) } }

impl App {
    pub fn face(&mut self, name: Id, size: f32, mood: &str) -> El {
        let (now, still) = (self.ui.now, self.ui.still);
        let f = self.faces.entry(name).or_insert_with(|| Face { n: COUNT.with(|c| { c.set(c.get() + 1); c.get() }), now: Rc::default(), asked: false, last: 0.0, was: String::new(), seen: now });
        f.seen = now;
        if !f.asked && if still { f.was != mood } else { now - f.last >= 30.0 } {
            let (loud, bright) = self.teacher.call.as_ref().map_or((0.0, 0.5), |c| (if mood == "speaking" || mood == "happy" { c.voice() } else { c.mic() }, c.bright()));
            let given = serde_json::json!([f.n, ((now - f.last) / 1000.0).min(0.05), {"mood": mood, "loud": loud, "bright": bright, "still": still}]).to_string();
            f.asked = true; f.last = now; f.was = mood.into();
            let told = self.tools.call("face", move |m| m.ask("face", &given).map(|s| pieces(&s)));
            self.tasks.start(async move { let r = told.await; on(|a| if let Some(f) = a.faces.get_mut(&name) { f.asked = false; if let Some(Ok(p)) = r { f.now = Rc::new(p) } a.ui.live = true }) });
        }
        if !still { self.ui.live = true }
        let (all, p) = (self.faces[&name].now.clone(), self.p);
        let tones = [p.surface2, p.surface, p.voice.tide, p.voice.fill, p.indigo.tide, p.indigo.fill, p.recognition.tide, p.recognition.fill, p.translit.tide, p.translit.fill, p.second];
        draw(move |d, r| {
            let k = r.w / 200.0;
            let of = |i: Ink| match i { Ink::Tone(n) => tones[n], Ink::Is(c) => c };
            for x in all.iter() {
                let points: Vec<_> = x.points.iter().map(|q| (r.x + q.0 * k, r.y + q.1 * k)).collect();
                if let Some(c) = x.line { let c = of(c); if let Some(f) = x.fill { d.shape(std::slice::from_ref(&points), of(f)) } d.line(&points, x.w * k, c) } else if let Some(f) = x.fill { d.shape(&[points], of(f)) }
            }
        }).size(size, size)
    }
}
