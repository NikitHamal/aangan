//! The board. Teacher and reader draw on it, and core/js/board.js turns that into strokes. New ones are drawn in one after the
//! other; what is there stays still.
use super::{canvas::*, face::curve, kit::{palette, Palette, SLATE}, text::*, *};
use crate::{app::App, store::t, task::*, tools::own};
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};

enum What { Line { w: f32, dash: bool, strokes: Vec<(Vec<(f32, f32)>, f32)> }, Fill { tone: bool, shapes: Vec<Vec<(f32, f32)>> }, Words { text: String, x: f32, y: f32, size: f32, side: f32 } }
/// One thing drawn at one time: strokes, a filled shape or a line of words. `at` and `ms` count from `born`.
pub struct Mark { of: String, colour: String, what: What, pub mine: bool, born: f64, at: f32, ms: f32, top: f32, /** finished, for one size: the size, and where it lies */ kept: RefCell<Option<(f32, i32, i32, Rc<Mask>)>> }
fn long(l: &[(f32, f32)]) -> f32 { l.windows(2).map(|p| (p[1].0 - p[0].0).hypot(p[1].1 - p[0].1)).sum() }
impl Mark {
    fn of(o: &Value, born: f64) -> Rc<Mark> {
        let f = |k: &str, or: f32| o[k].as_f64().map_or(or, |v| v as f32);
        let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
        let d = || o["d"].as_array().into_iter().flatten().filter_map(|d| { let n: Vec<f32> = d.as_array()?.iter().map(|v| v.as_f64().unwrap_or(0.0) as f32).collect(); (n.len() >= 2).then(|| curve(&n, 10)) });
        let what = match o["k"].as_str() {
            Some("words") => What::Words { text: s("text"), x: f("x", 0.0), y: f("y", 0.0), size: f("size", 18.0), side: f("al", 0.0) },
            Some("fill") => What::Fill { tone: o["tone"] == true, shapes: d().collect() },
            _ => What::Line { w: f("w", 1.7), dash: o["dash"] == true, strokes: d().map(|l| { let n = long(&l); (l, n) }).collect() },
        };
        let top = match &what { What::Words { y, size, .. } => y - size, What::Fill { shapes, .. } => shapes.iter().flatten().fold(f32::MAX, |m, p| m.min(p.1)), What::Line { strokes, .. } => strokes.iter().flat_map(|l| &l.0).fold(f32::MAX, |m, p| m.min(p.1)) };
        Rc::new(Mark { of: s("e"), colour: s("c"), what, mine: o["mine"] == true, born, at: f("at", 0.0), ms: f("ms", 0.0), top, kept: RefCell::default() })
    }
    fn part(&self, now: f64) -> f32 { if self.ms <= 0.0 { 1.0 } else { (((now - self.born) as f32 - self.at) / self.ms).clamp(0.0, 1.0) } }
}

/// The board of a call or of an answer.
pub struct Board { raw: RefCell<Value>, wide: f32, turn: Turn, marks: RefCell<Rc<Vec<Rc<Mark>>>>, w: Cell<f32>, h: Cell<f32>, spoken: RefCell<String>, /** the teacher's newest marks: how many changes there were, and their top */ fresh: Cell<(u64, f32)> }
impl Board {
    pub fn new(wide: f32) -> Rc<Board> { Rc::new(Board::kept(Value::Null, wide)) }
    fn kept(raw: Value, wide: f32) -> Board { let w = raw["w"].as_f64().map_or(wide.clamp(270.0, 720.0), |w| w as f32); Board { w: Cell::new(w), raw: RefCell::new(raw), wide, turn: Turn::default(), marks: RefCell::default(), h: Cell::new(0.0), spoken: RefCell::default(), fresh: Cell::default() } }
    /// A board that was saved with the conversation.
    pub fn of(raw: Value) -> Rc<Board> { Rc::new(Board::kept(raw, 340.0)) }
    pub fn raw(&self) -> Value { self.raw.borrow().clone() }
    pub fn some(&self) -> bool { !self.marks.borrow().is_empty() }
    pub fn mine(&self) -> usize { self.marks.borrow().iter().filter(|m| m.mine).count() }
    pub fn spoken(&self) -> String { self.spoken.borrow().clone() }
    pub fn title(&self) -> String { self.raw.borrow()["title"].as_str().unwrap_or("").into() }
    /// `what` is board, draw, ink, rub or undo. Changes come one after the other, whoever makes them. Gives what the teacher is told.
    pub async fn change(&self, what: &str, given: Value) -> Value {
        let _mine = self.turn.take().await;
        let r = own("talk", "board.change", json!([self.raw(), what, given, self.wide])).await;
        if !r["board"].is_object() { return json!({"error": "It did not work."}) }
        let stay = match &r["gone"] { Value::Array(g) => self.marks.borrow().iter().filter(|m| !g.iter().any(|x| x == m.of.as_str())).cloned().collect(), _ => vec![] };
        self.take(&r, stay, on(|a| a.ui.now)).await;
        r["said"].clone()
    }
    /// Brings back the marks of a board that was saved.
    async fn ready(&self) { let _mine = self.turn.take().await; if !self.some() && !self.raw.borrow().is_null() { let r = own("talk", "board.paint", json!([self.raw(), self.wide])).await; if r["board"].is_object() { self.take(&r, vec![], -1e9).await } } }
    async fn take(&self, r: &Value, mut all: Vec<Rc<Mark>>, now: f64) {
        let add: Vec<Rc<Mark>> = r["add"].as_array().into_iter().flatten().map(|m| Mark::of(m, now)).collect();
        let spoken = own("talk", "board.spoken", json!([r["board"]])).await;
        if add.first().is_some_and(|m| !m.mine) { self.fresh.set((self.fresh.get().0 + 1, add.iter().fold(f32::MAX, |t, m| t.min(m.top)))) }
        all.extend(add);
        *self.spoken.borrow_mut() = spoken.as_str().unwrap_or("").into();
        *self.raw.borrow_mut() = r["board"].clone();
        self.w.set(r["board"]["w"].as_f64().unwrap_or(340.0) as f32); self.h.set(r["h"].as_f64().unwrap_or(0.0) as f32);
        *self.marks.borrow_mut() = Rc::new(all);
        on(|a| a.ui.live = true);
    }
    /// The board as a file for Excalidraw.
    async fn file(&self) -> String { let _mine = self.turn.take().await; own("talk", "board.excalidraw", json!([self.raw()])).await.as_str().unwrap_or("").into() }
    /// The board as a picture on white, at most `most` pixels on a side.
    pub fn photo(&self, ui: &mut Ui, most: f32) -> image::Raw {
        let (title, pad) = (self.title(), 24.0);
        let top = if title.is_empty() { 0.0 } else { 44.0 };
        let (w, h) = (self.w.get() + 2.0 * pad, self.h.get() + top + 2.0 * pad);
        let k = (most / w.max(h)).min(3.0);
        let mut c = Canvas::new(((w * k) as usize).max(1), ((h * k) as usize).max(1));
        let all = Rect::new(0.0, 0.0, c.w as f32, c.h as f32);
        c.fill(all, [0.0; 2], rgb(0xFFFFFF));
        let mut d = Painter { c: &mut c, ui, s: k, x: 0.0, y: 0.0, alpha: 1.0, base: (0.0, 0.0), area: None };
        let p = Palette { surface: rgb(0xFFFFFF), ..palette(false) };
        if top > 0.0 { let wide = d.ui.fonts.para(&title, hand(28.0), 1e6, 1).w; d.hand(&title, 28.0 * (self.w.get() / wide).min(1.0), pad, pad + 26.0, 0.0, p.ink, 1.0) }
        d.marks(&self.marks.borrow(), pad, pad + top, 1.0, &p, f64::MAX, false);
        image::Raw { w: c.w, h: c.h, rgba: c.px.iter().flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8, 255]).collect() }
    }
}

/// How one board is looked at: the pen that is out, and the stroke that is being drawn.
#[derive(Default)] pub struct Seen { tool: &'static str, ink: &'static str, open: bool, asked: bool, fresh: u64, wet: Vec<(f32, f32)>, pause: Task, k: f32 }
/// What a call gives the board, where the reader may draw.
#[derive(Clone)] pub struct Hands { /** they paused */ pub drawn: Act, /** Habre should look */ pub look: Act, /** fill the window or not */ pub big: Act, pub is_big: bool }
const COLOURS: [(&str, &str); 4] = [("", "board.ink.dark"), ("red", "board.ink.red"), ("blue", "board.ink.blue"), ("green", "board.ink.green")];
const fn hand(size: f32) -> Type { Type { size, line: 1.36, weight: 3, track: 0.0 } }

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
fn colour(p: &Palette, name: &str, tone: bool) -> Color {
    let (fill, ink) = match name { "red" => (p.voice.fill, p.accent), "green" => (p.translit.fill, p.translit.ink), "blue" => (p.indigo.fill, p.indigo.ink), "gold" => (p.recognition.fill, p.recognition.ink), "grey" => (p.surface2, p.third), "faint" => (p.surface2, p.line), "ground" => (p.surface, p.surface), _ => (p.surface2, p.ink) };
    if tone { fill } else { ink }
}

impl Painter<'_> {
    /// Words in the board's hand, standing on `y`. `side` 0 starts at x, 1 ends there. `part` of them is written.
    #[allow(clippy::too_many_arguments)]
    fn hand(&mut self, s: &str, size: f32, x: f32, y: f32, side: f32, c: Color, part: f32) {
        let p = self.ui.fonts.para(s, hand(size), 1e6, 1);
        let (x, up) = (x - p.w * side, self.ui.fonts.base(hand(size)));
        if part >= 1.0 { return self.letters(&p, x, y - up, c, false) }
        self.clipped(Rect::new(x - size, y - size * 1.4, size + (p.w + 6.0) * part, size * 2.2), |d| d.letters(&p, x, y - up, c, false));
    }
    /// Draws marks from x, y on, `k` times as large. True while some are still being drawn.
    #[allow(clippy::too_many_arguments)]
    fn marks(&mut self, all: &[Rc<Mark>], x: f32, y: f32, k: f32, p: &Palette, now: f64, keep: bool) -> bool {
        // On whole pixels, so that what is finished can be kept while the board scrolls
        let (ox, oy) = ((x * self.s + self.x).round(), (y * self.s + self.y).round());
        let scale = k * self.s;
        let old = (self.s, self.x, self.y);
        let mut more = false;
        for m in all {
            let part = m.part(now);
            if part < 1.0 { more = true }
            if part <= 0.0 { continue }
            let c = colour(p, &m.colour, matches!(m.what, What::Fill { tone: true, .. }));
            if let What::Words { text, x, y, size, side } = &m.what { (self.s, self.x, self.y) = (scale, ox, oy); self.hand(text, *size, *x, *y, *side, c, part); (self.s, self.x, self.y) = old; continue }
            let whole = part >= 1.0 || matches!(&m.what, What::Fill { .. } | What::Line { dash: true, .. });
            let c = if part < 1.0 && whole { c.fade(part) } else { c };
            let kept = m.kept.borrow().clone().filter(|q| q.0 == scale && whole);
            let (_, mx, my, mask) = if let Some(q) = kept { q } else {
                let shapes: Vec<Vec<(f32, f32)>> = match &m.what {
                    What::Fill { shapes, .. } => shapes.clone(),
                    What::Line { w, dash: true, strokes } => strokes.iter().flat_map(|(l, n)| (0..(n / 11.0).ceil() as usize).flat_map(|i| stroke(&cut(l, i as f32 * 11.0, i as f32 * 11.0 + 5.0), *w, scale)).collect::<Vec<_>>()).collect(),
                    What::Line { w, strokes, .. } => { let q = part * part * (3.0 - 2.0 * part); strokes.iter().flat_map(|(l, n)| if q >= 1.0 { stroke(l, *w, scale) } else { stroke(&cut(l, 0.0, n * q), *w, scale) }).collect() }
                    What::Words { .. } => continue,
                };
                let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
                for q in shapes.iter().flatten() { x0 = x0.min(q.0); y0 = y0.min(q.1); x1 = x1.max(q.0); y1 = y1.max(q.1) }
                if x0 > x1 { continue }
                let (x0, y0) = ((x0 * scale).floor(), (y0 * scale).floor());
                let (w, h) = ((x1 * scale - x0) as usize + 2, (y1 * scale - y0) as usize + 2);
                if w > 6000 || h > 6000 { continue }
                let at: Vec<Vec<(f32, f32)>> = shapes.into_iter().map(|l| l.into_iter().map(|q| (q.0 * scale - x0, q.1 * scale - y0)).collect()).collect();
                let q = (scale, x0 as i32, y0 as i32, Rc::new(polygon(w, h, &at)));
                if keep && whole { *m.kept.borrow_mut() = Some(q.clone()) }
                q
            };
            self.c.mask(&mask, ox as i32 + mx, oy as i32 + my, c.fade(self.alpha));
        }
        more
    }
}
/// The outline of a line that will be drawn `k` times as large, with as many corners as it needs.
fn stroke(l: &[(f32, f32)], w: f32, k: f32) -> Vec<Vec<(f32, f32)>> { let big: Vec<_> = l.iter().map(|p| (p.0 * k, p.1 * k)).collect(); super::text::stroke(&big, w * k).into_iter().map(|s| s.into_iter().map(|p| (p.0 / k, p.1 / k)).collect()).collect() }

impl App {
    /// `name` tells one board from another. With `hands` it fills its place and can be drawn on; without them it is as high as it is.
    pub fn board(&mut self, name: Id, b: &Rc<Board>, hands: Option<Hands>) -> El {
        // A blackboard, by day too
        let ground = self.p;
        let p = SLATE;
        let (some, roll, k0) = (b.some(), id((name, "roll")), if hands.is_some() { 1.7 } else { 1.35 });
        let v = self.boards.entry(name).or_default();
        if !v.open { v.open = true; v.fresh = b.fresh.get().0; if hands.is_some() && !some { v.tool = "pen" } }
        let (tool, ink) = (v.tool, v.ink);
        if !some && !v.asked && !b.raw.borrow().is_null() { v.asked = true; let b = b.clone(); self.tasks.start(async move { b.ready().await }); }
        let first = self.ui.w.min(672.0) - 2.0 * self.ui.gutter() - 42.0;
        let (bw, wide) = (b.w.get(), self.ui.width_of(name).unwrap_or(first));
        // As large as its place allows, all of it in sight if that needs no shrinking. It keeps its size while the pen is out.
        let room = self.ui.rolls.get(&roll).map_or(0.0, |r| r.room);
        let across = (wide - 12.0) / bw;
        let v = self.boards.get_mut(&name).unwrap();
        if tool.is_empty() || v.k == 0.0 || v.k > across { v.k = across.min(k0).min(if hands.is_some() && room > 0.0 { ((room - 6.0) / (b.h.get() + 8.0)).max(1.0) } else { 9.0 }).max(0.4) }
        let k = v.k;
        if v.fresh != b.fresh.get().0 { v.fresh = b.fresh.get().0; self.ui.rolls.entry(roll).or_default().to = (b.fresh.get().1 * k - 6.0).max(0.0) }

        let mut top = vec![];
        if tool.is_empty() {
            top.push(text(if some { b.title() } else { String::new() }, BODY.at(16.0, 1.35), p.ink).lines(2).grow().pads([6.0, 0.0, 0.0, 0.0]));
            if hands.is_some() { top.push(self.chalk(p, id((name, "pen")), "pen", t("board.pen"), 44.0, None, move |a| a.pick(name, "pen", None))) }
            if let Some(h) = hands.as_ref().filter(|_| some) { let f = h.look.clone(); top.push(self.chalk(p, id((name, "look")), "eye", t("board.look"), 44.0, None, move |a| f(a))) }
            if some { let b = b.clone(); top.push(self.chalk(p, id((name, "save")), "download", t("board.save"), 44.0, None, move |a| save(a, &b))) }
            if let Some(h) = &hands { let f = h.big.clone(); let (i, l) = if h.is_big { ("smaller", "board.smaller") } else { ("bigger", "board.bigger") }; top.push(self.chalk(p, id((name, "big")), i, t(l), 44.0, None, move |a| f(a))) }
        } else if let Some(h) = &hands {
            let (f, chosen) = (h.drawn.clone(), |on: bool| if on { p.surface3 } else { CLEAR });
            for (c, l) in COLOURS { top.push(stack(vec![space(20.0, 20.0).fill(colour(&p, c, false), 10.0)]).mid().size(38.0, 44.0).fill(chosen(tool == "pen" && ink == c), 19.0).named(t(l)).on(&mut self.ui, id((name, "ink", c)), move |a| a.pick(name, "pen", Some(c)))) }
            let mut e = self.chalk(p, id((name, "rub")), "rub", t("board.rub"), 44.0, None, move |a| a.pick(name, "rub", None)); e.fill = chosen(tool == "rub"); top.push(e);
            let (b, g) = (b.clone(), f.clone());
            top.push(self.chalk(p, id((name, "undo")), "undo", t("board.undo"), 44.0, None, move |a| { let b = b.clone(); a.tasks.start(async move { b.change("undo", json!({})).await; }); a.paused(name, &g) }));
            top.push(self.chalk(p, id((name, "done")), "check", t("board.done"), 44.0, None, move |a| a.pick(name, "", None)));
        }
        let head = if tool.is_empty() { row(0.0, top).full().least(0.0, 48.0) } else { row(0.0, top).justify(Side::Between).full().most(360.0).least(0.0, 48.0) };

        let (marks, wet) = (b.marks.borrow().clone(), self.boards[&name].wet.clone());
        let left = ((wide - bw * k) / 2.0).max(0.0);
        let high = if tool.is_empty() { (b.h.get() + 8.0) * k + 6.0 } else { ((b.h.get() + 160.0) * k).max(room) };
        let mut sheet = draw(move |d, r| {
            d.ui.measured(name, r.w);
            let now = if d.ui.still { f64::MAX } else { d.ui.now };
            if d.marks(&marks, r.x + left, r.y + 6.0, k, &p, now, true) { d.ui.live = true }
            if !wet.is_empty() { let l: Vec<_> = wet.iter().map(|q| (r.x + left + q.0 * k, r.y + 6.0 + q.1 * k)).collect(); d.line(&l, 3.6 * k, colour(&p, ink, false)) }
        }).full().high(high).named(b.spoken());
        let Some(h) = hands else { return col(0.0, vec![head, stack(vec![sheet]).full().pads([0.0, 0.0, 6.0, 0.0])]).full().pads([20.0, 14.0, 16.0, 18.0]).fill(p.surface, 14.0).border(8.0, ground.wood) };
        if !tool.is_empty() {
            let b = b.clone();
            sheet.id = id((name, "sheet"));
            sheet.pen = Some(Rc::new(move |a, step, x, y| {
                let q = ((x - left) / k, (y - 6.0) / k);
                let v = a.boards.entry(name).or_default();
                a.ui.live = true;
                let far = v.wet.last().map_or(true, |l| (q.0 - l.0).hypot(q.1 - l.1) > 1.2);
                if v.tool == "rub" { if step < 2 { let (b, g) = (b.clone(), json!({"x": q.0, "y": q.1, "r": 12.0 / k})); a.tasks.start(async move { b.change("rub", g).await; }); } }
                else if step == 0 { v.wet = vec![q] } else if far && !v.wet.is_empty() { v.wet.push(q) }
                if step < 2 { return }
                let l = v.wet.clone();
                if v.tool == "pen" && !l.is_empty() {
                    let (b, g) = (b.clone(), json!({"p": l.iter().flat_map(|q| [q.0, q.1]).collect::<Vec<f32>>(), "ink": v.ink, "w": 3.4}));
                    a.tasks.start(async move { b.change("ink", g).await; on(|a| if let Some(v) = a.boards.get_mut(&name) { if v.wet == l { v.wet.clear() } }) });
                }
                a.paused(name, &h.drawn);
            }));
        }
        let mut s = scroll(roll, sheet).grow(); s.tall = true;
        col(0.0, vec![head, stack(vec![s]).full().tall().pads([0.0, 0.0, 6.0, 0.0]).grow()]).full().tall().pads([20.0, 14.0, 16.0, 18.0]).fill(p.surface, 14.0).border(8.0, ground.wood)
    }
    /// A round sign on the blackboard.
    fn chalk(&mut self, p: Palette, name: Id, mark: &'static str, label: String, size: f32, _: Option<kit::Btn>, f: impl Fn(&mut App) + 'static) -> El { stack(vec![icon(mark, p.ink, 22.0)]).mid().size(size, size).round(size / 2.0).named(label).on(&mut self.ui, name, f) }
    fn pick(&mut self, name: Id, tool: &'static str, ink: Option<&'static str>) { let v = self.boards.entry(name).or_default(); v.tool = tool; if let Some(i) = ink { v.ink = i } self.ui.live = true }
    /// The reader lifted the pen. When they leave it for a moment, the teacher sees the board.
    fn paused(&mut self, name: Id, drawn: &Act) {
        let f = drawn.clone();
        self.boards.entry(name).or_default().pause.clone().cancel(self);
        let wait = self.tasks.start(async move { sleep(1200.0).await; on(|a| f(a)) });
        self.boards.entry(name).or_default().pause = wait;
    }
}
fn save(app: &mut App, b: &Rc<Board>) {
    let b = b.clone();
    app.show(t("board.save"), |_| {}, move |a| {
        let name: String = b.title().chars().map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { ' ' } else { c }).collect::<String>().trim().into();
        let name = if name.is_empty() { t("call.board") } else { name };
        let (x, y, png, file) = (b.clone(), b.clone(), format!("{name}.png"), format!("{name}.excalidraw"));
        vec![
            a.button(id("board png"), t("board.picture"), kit::Btn::Plain, Some("image"), move |a| { a.close(); if let Some(to) = a.shell.clone().save_as(&png) { let r = x.photo(&mut a.ui, 2400.0); if std::fs::write(to, image::png(&r)).is_err() { a.say(t("error.file")) } } }),
            a.button(id("board file"), t("board.file"), kit::Btn::Plain, Some("shapes"), move |a| { a.close(); if let Some(to) = a.shell.clone().save_as(&file) { let y = y.clone(); a.tasks.start(async move { let s = y.file().await; if std::fs::write(to, s).is_err() { on(|a| a.say(t("error.file"))) } }); } }),
        ]
    });
}
