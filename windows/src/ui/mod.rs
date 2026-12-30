//! A small interface kit: a screen is a tree of elements that is built anew for every frame, laid out, and drawn.
//! What lasts between frames (movement, scrolling, focus, typed text) is kept here under the element's id.
pub mod canvas;
pub mod image;
pub mod text;
pub mod kit;
pub mod board;
pub mod face;
pub mod parts;
pub mod look;
pub mod at_hand;

use crate::app::{App, Jobs};
use canvas::*;
use std::{cell::RefCell, collections::{HashMap, HashSet, VecDeque}, hash::{Hash, Hasher}, rc::Rc, sync::{Arc, Condvar, Mutex}};
use text::*;

pub type Id = u64;
pub type Act = Rc<dyn Fn(&mut App)>;
pub fn id(of: impl Hash) -> Id { let mut h = std::collections::hash_map::DefaultHasher::new(); of.hash(&mut h); h.finish() }
pub fn act(f: impl Fn(&mut App) + 'static) -> Act { Rc::new(f) }

/// cubic-bezier(.2,.8,.2,1), the curve everything settles with.
pub fn ease(t: f32) -> f32 { bezier(t, 0.2, 0.8, 0.2, 1.0) }
pub fn bezier(t: f32, x1: f32, y1: f32, x2: f32, y2: f32) -> f32 {
    if t <= 0.0 { return 0.0 }
    if t >= 1.0 { return 1.0 }
    let at = |a: f32, b: f32, u: f32| { let v = 1.0 - u; 3.0 * v * v * u * a + 3.0 * v * u * u * b + u * u * u };
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..18 { let m = (lo + hi) / 2.0; if at(x1, x2, m) < t { lo = m } else { hi = m } }
    at(y1, y2, (lo + hi) / 2.0)
}

#[derive(Clone, Copy, PartialEq)] pub enum Side { Start, Mid, End, Between }

/// A picture to show: `key` names it, `read` fetches its bytes on another thread.
#[derive(Clone)] pub struct Pic { pub key: String, pub read: Arc<dyn Fn() -> Option<Vec<u8>> + Send + Sync>, pub crop: bool }

pub enum Kind {
    Col, Row, /** the first child is drawn behind the second, at its size */ Under, /** the second child is drawn above the first, at its size */ Over, Flow(f32), Stack, Grid(usize, f32),
    Text { text: String, style: Type, color: Color, lines: usize, para: Option<Rc<Para>>, under: bool, marks: Vec<(usize, usize, Color)>, bold: Vec<(usize, usize)>, /** every line in the middle */ mid: bool, tap: Option<(Vec<usize>, Rc<dyn Fn(&mut App, usize)>)> },
    Icon(&'static str, Color),
    Pic(Pic),
    Draw(Rc<dyn Fn(&mut Painter, Rect)>),
    Scroll { across: bool },
    Edit { style: Type, color: Color, multi: bool, hide: bool, hint: String },
}

pub type Pen = Rc<dyn Fn(&mut App, u8, f32, f32)>;
/// Gives the rows of the menu at hand. For a text it is told which word was under the pointer.
pub type Menu = Rc<dyn Fn(&mut App, Option<usize>) -> Vec<at_hand::Deed>>;
/// A corner that is turned down: how large, its colour, and what lies behind the page.
#[derive(Clone, Copy)] pub struct Fold { pub size: f32, pub deep: Color, pub behind: Color }
pub struct El {
    pub kind: Kind, pub kids: Vec<El>,
    pub id: Id, pub act: Option<Act>, pub name: Option<String>, pub off: bool, pub swipe: Option<Rc<dyn Fn(&mut App, f32)>>, pub modal: bool,
    pub w: Option<f32>, pub h: Option<f32>, pub min_w: f32, pub max_w: f32, pub min_h: f32, pub max_h: f32, pub full: bool, pub tall: bool, pub grow: f32,
    pub pad: [f32; 4], pub gap: f32, pub align: Side, pub justify: Side,
    pub fill: Color, pub line: (f32, Color), pub radius: [f32; 2],
    pub alpha: f32, pub shift: (f32, f32), pub scale: f32, pub clip: bool, /** moves from where it stood before: its id and its letter size */ pub flip: Option<(Id, f32)>, pub flip_root: bool,
    /** how much of it is uncovered, from the left */ pub wipe: f32, /** text that scrolls into view when the first number changes */ pub seek: Option<(u64, usize, usize)>, /** told where it was pressed: place, and its own size */ pub point: Option<Rc<dyn Fn(&mut App, [f32; 4])>>, /** told of a pen on it: 0 down, 1 moved, 2 lifted, and the place */ pub pen: Option<Pen>, pub menu: Option<Menu>, pub fold: Option<Fold>, /** how far the pointer has lit it */ glow: f32,
    size: (f32, f32), at: (f32, f32),
}

pub fn el(kind: Kind, kids: Vec<El>) -> El {
    El { kind, kids, id: 0, act: None, name: None, off: false, swipe: None, modal: false, w: None, h: None, min_w: 0.0, max_w: f32::MAX, min_h: 0.0, max_h: f32::MAX, full: false, tall: false, grow: 0.0, pad: [0.0; 4], gap: 0.0, align: Side::Start, justify: Side::Start,
        fill: CLEAR, line: (0.0, CLEAR), radius: [0.0; 2], alpha: 1.0, shift: (0.0, 0.0), scale: 1.0, clip: false, flip: None, flip_root: false, wipe: 1.0, seek: None, point: None, pen: None, menu: None, fold: None, glow: 0.0, size: (0.0, 0.0), at: (0.0, 0.0) }
}
pub fn col(gap: f32, kids: Vec<El>) -> El { let mut e = el(Kind::Col, kids); e.gap = gap; e }
pub fn row(gap: f32, kids: Vec<El>) -> El { let mut e = el(Kind::Row, kids); e.gap = gap; e.align = Side::Mid; e }
pub fn flow(gap: f32, below: f32, kids: Vec<El>) -> El { let mut e = el(Kind::Flow(below), kids); e.gap = gap; e.align = Side::Mid; e }
pub fn stack(kids: Vec<El>) -> El { el(Kind::Stack, kids) }
pub fn grid(columns: usize, gap: f32, below: f32, kids: Vec<El>) -> El { let mut e = el(Kind::Grid(columns, below), kids); e.gap = gap; e }
pub fn text(s: impl Into<String>, style: Type, color: Color) -> El { el(Kind::Text { text: s.into(), style, color, lines: usize::MAX, para: None, under: false, marks: vec![], bold: vec![], mid: false, tap: None }, vec![]) }
pub fn icon(name: &'static str, color: Color, size: f32) -> El { el(Kind::Icon(name, color), vec![]).size(size, size) }
pub fn picture(p: Pic) -> El { el(Kind::Pic(p), vec![]).full() }
pub fn draw(f: impl Fn(&mut Painter, Rect) + 'static) -> El { el(Kind::Draw(Rc::new(f)), vec![]) }
pub fn space(w: f32, h: f32) -> El { el(Kind::Stack, vec![]).size(w, h) }
pub fn scroll(name: Id, kid: El) -> El { let mut e = el(Kind::Scroll { across: false }, vec![kid]); e.id = name; e.clip = true; e.full() }
pub fn across(name: Id, kid: El) -> El { let mut e = el(Kind::Scroll { across: true }, vec![kid]); e.id = name; e.clip = true; e }

impl El {
    pub fn size(mut self, w: f32, h: f32) -> El { self.w = Some(w); self.h = Some(h); self }
    pub fn high(mut self, h: f32) -> El { self.h = Some(h); self }
    pub fn width(mut self, w: f32) -> El { self.w = Some(w); self }
    pub fn full(mut self) -> El { self.full = true; self }
    pub fn tall(mut self) -> El { self.tall = true; self }
    pub fn most(mut self, w: f32) -> El { self.max_w = w; self }
    pub fn least(mut self, w: f32, h: f32) -> El { self.min_w = w; self.min_h = h; self }
    pub fn grow(mut self) -> El { self.grow = 1.0; self }
    pub fn share(mut self, n: f32) -> El { self.grow = n; self }
    pub fn pad(mut self, x: f32, y: f32) -> El { self.pad = [x, y, x, y]; self }
    pub fn pads(mut self, p: [f32; 4]) -> El { self.pad = p; self }
    pub fn align(mut self, s: Side) -> El { self.align = s; self }
    pub fn justify(mut self, s: Side) -> El { self.justify = s; self }
    pub fn mid(self) -> El { self.align(Side::Mid).justify(Side::Mid) }
    pub fn fill(mut self, c: Color, radius: f32) -> El { self.fill = c; self.radius = [radius; 2]; self }
    pub fn round(mut self, radius: f32) -> El { self.radius = [radius; 2]; self }
    pub fn border(mut self, w: f32, c: Color) -> El { self.line = (w, c); self }
    pub fn fade(mut self, a: f32) -> El { self.alpha *= a; self }
    pub fn moved(mut self, x: f32, y: f32) -> El { self.shift = (self.shift.0 + x, self.shift.1 + y); self }
    pub fn clip(mut self) -> El { self.clip = true; self }
    pub fn lines(mut self, n: usize) -> El { if let Kind::Text { lines, .. } = &mut self.kind { *lines = n } self }
    pub fn under(mut self) -> El { if let Kind::Text { under, .. } = &mut self.kind { *under = true } self }
    pub fn middle(mut self) -> El { if let Kind::Text { mid, .. } = &mut self.kind { *mid = true } self }
    pub fn named(mut self, name: impl Into<String>) -> El { self.name = Some(name.into()); self }
    pub fn flip(mut self, name: Id, size: f32) -> El { self.flip = Some((name, size)); self }
    /// Makes it a button, which gives way a little while it is pressed.
    pub fn on(mut self, ui: &mut Ui, name: Id, f: impl Fn(&mut App) + 'static) -> El {
        let down = ui.pressed == Some(name);
        self.scale *= 1.0 - 0.03 * ui.anim(id((name, "press")), f32::from(down), if down { 80.0 } else { 250.0 });
        self.glow = ui.over(name);
        self.id = name; self.act = Some(act(f)); self
    }
    /// What a right click, Shift+F10 or a long press on it offers.
    pub fn menu(mut self, f: impl Fn(&mut App, Option<usize>) -> Vec<at_hand::Deed> + 'static) -> El { self.menu = Some(Rc::new(f)); self }
    pub fn fold(mut self, size: f32, deep: Color, behind: Color) -> El { self.fold = Some(Fold { size, deep, behind }); self }
    /// It answers the pointer in its own way.
    pub fn plain(mut self) -> El { self.glow = 0.0; self }
    pub fn when(mut self, on: bool) -> El { if !on { self.off = true; self.alpha *= 0.45 } self }
    /// Comes in a moment after the one before it.
    pub fn arrive(self, ui: &mut Ui, name: Id, order: usize) -> El { let p = ui.enter(name, order.min(12) as f32 * 40.0, 500.0); self.fade(p).moved(0.0, (1.0 - p) * 16.0) }

    fn measure(&mut self, f: &mut Fonts, most: (f32, f32)) {
        let mw = self.w.unwrap_or(most.0.min(self.max_w)).max(0.0);
        let mh = self.h.unwrap_or(most.1.min(self.max_h)).max(0.0);
        let (px, py) = (self.pad[0] + self.pad[2], self.pad[1] + self.pad[3]);
        let inner = ((mw - px).max(0.0), (mh - py).max(0.0));
        let gaps = self.gap * self.kids.len().saturating_sub(1) as f32;
        let got = match &mut self.kind {
            Kind::Col => {
                let mut rest = inner.1 - gaps;
                let share: f32 = self.kids.iter().map(|k| k.grow).sum();
                for k in self.kids.iter_mut().filter(|k| k.grow == 0.0) { k.measure(f, (inner.0, rest.max(0.0))); rest -= k.size.1 }
                for k in self.kids.iter_mut().filter(|k| k.grow > 0.0) { let h = rest.max(0.0) * k.grow / share; if h.is_finite() { k.tall = true; k.measure(f, (inner.0, h)) } else { k.measure(f, (inner.0, f32::INFINITY)) } }
                (self.kids.iter().fold(0.0f32, |m, k| m.max(k.size.0)), self.kids.iter().map(|k| k.size.1).sum::<f32>() + gaps)
            }
            Kind::Row => {
                let mut rest = inner.0 - gaps;
                let share: f32 = self.kids.iter().map(|k| k.grow).sum();
                for k in self.kids.iter_mut().filter(|k| k.grow == 0.0) { k.measure(f, (rest.max(0.0), inner.1)); rest -= k.size.0 }
                for k in self.kids.iter_mut().filter(|k| k.grow > 0.0) { k.full = true; k.measure(f, (rest.max(0.0) * k.grow / share, inner.1)) }
                (self.kids.iter().map(|k| k.size.0).sum::<f32>() + gaps, self.kids.iter().fold(0.0f32, |m, k| m.max(k.size.1)))
            }
            Kind::Flow(below) => {
                let (mut x, mut y, mut line, mut wide) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
                for k in &mut self.kids {
                    k.measure(f, inner);
                    if x > 0.0 && x + self.gap + k.size.0 > inner.0 + 0.5 { y += line + *below; x = 0.0; line = 0.0 }
                    x += if x > 0.0 { self.gap } else { 0.0 } + k.size.0;
                    line = line.max(k.size.1); wide = wide.max(x);
                }
                (wide, y + line)
            }
            Kind::Grid(n, below) => {
                let n = (*n).max(1);
                let w = (inner.0 - self.gap * (n - 1) as f32) / n as f32;
                let mut h = 0.0;
                for (i, r) in self.kids.chunks_mut(n).enumerate() {
                    for k in r.iter_mut() { k.full = true; k.measure(f, (w, f32::INFINITY)) }
                    // Things that lie side by side are equally high
                    let most = r.iter().fold(0.0f32, |m, k| m.max(k.size.1));
                    for k in r.iter_mut().filter(|k| k.h.is_none() && k.size.1 < most - 0.5) { k.h = Some(most); k.measure(f, (w, f32::INFINITY)) }
                    h += r.iter().fold(0.0f32, |m, k| m.max(k.size.1)) + if i > 0 { *below } else { 0.0 };
                }
                (inner.0, h)
            }
            Kind::Under => { if let Some(h) = self.h { self.kids[1].h = Some(h) } self.kids[1].measure(f, inner); let s = self.kids[1].size; self.kids[0].h = Some(s.1); self.kids[0].measure(f, (s.0, s.1)); s }
            Kind::Over => { let (full, tall) = (self.full, self.tall); self.kids[0].full |= full; self.kids[0].tall |= tall; if self.min_h > 0.0 { self.kids[0].min_h = self.kids[0].min_h.max(self.min_h) } self.kids[0].measure(f, inner); let s = self.kids[0].size; self.kids[1].measure(f, s); s }
            Kind::Stack | Kind::Draw(_) | Kind::Pic(_) => { for k in &mut self.kids { k.measure(f, inner) } self.kids.iter().fold((0.0f32, 0.0f32), |m, k| (m.0.max(k.size.0), m.1.max(k.size.1))) }
            Kind::Text { text, style, lines, para, bold, .. } => { let p = f.para_with(text, *style, inner.0, *lines, bold, true); let s = (p.w, p.h); *para = Some(p); s }
            Kind::Edit { .. } => (inner.0, 0.0),
            Kind::Icon(..) => (0.0, 0.0),
            Kind::Scroll { across } => {
                let k = &mut self.kids[0];
                if *across { k.measure(f, (f32::INFINITY, inner.1)); (k.size.0.min(inner.0), k.size.1) }
                else { let room = inner.1; k.min_h = k.min_h.max(if room.is_finite() && self.tall { if k.tall { room } else { 0.0 } } else { 0.0 }); k.tall = false; k.measure(f, (inner.0, f32::INFINITY)); (k.size.0, k.size.1.min(room)) }
            }
        };
        self.size = (
            self.w.unwrap_or(if self.full && mw.is_finite() { mw } else { (got.0 + px).min(mw) }).max(self.min_w),
            self.h.unwrap_or(if self.tall && mh.is_finite() { mh } else { got.1 + py }).max(self.min_h),
        );
    }

    fn place(&mut self, x: f32, y: f32) {
        self.at = (x, y);
        let (ix, iy) = (x + self.pad[0], y + self.pad[1]);
        let (iw, ih) = (self.size.0 - self.pad[0] - self.pad[2], self.size.1 - self.pad[1] - self.pad[3]);
        let off = |s: Side, room: f32| match s { Side::Mid => room / 2.0, Side::End => room, _ => 0.0 };
        let (align, justify, gap) = (self.align, self.justify, self.gap);
        let n = self.kids.len();
        let spread = |room: f32| if justify == Side::Between && n > 1 { (0.0, gap + room.max(0.0) / (n - 1) as f32) } else { (off(justify, room.max(0.0)), gap) };
        match &self.kind {
            Kind::Col => { let (mut at, step) = spread(ih - self.kids.iter().map(|k| k.size.1).sum::<f32>() - gap * n.saturating_sub(1) as f32); for k in &mut self.kids { k.place(ix + off(align, iw - k.size.0), iy + at); at += k.size.1 + step } }
            Kind::Row => { let (mut at, step) = spread(iw - self.kids.iter().map(|k| k.size.0).sum::<f32>() - gap * n.saturating_sub(1) as f32); for k in &mut self.kids { k.place(ix + at, iy + off(align, ih - k.size.1)); at += k.size.0 + step } }
            Kind::Flow(below) => {
                let (mut i, mut y) = (0, iy);
                while i < n {
                    let (mut j, mut w, mut h) = (i, 0.0f32, 0.0f32);
                    while j < n && (j == i || w + gap + self.kids[j].size.0 <= iw + 0.5) { w += if j > i { gap } else { 0.0 } + self.kids[j].size.0; h = h.max(self.kids[j].size.1); j += 1 }
                    let (mut x, step) = if justify == Side::Between && j - i > 1 { (ix, gap + (iw - w) / (j - i - 1) as f32) } else { (ix + if justify == Side::Between { 0.0 } else { off(justify, iw - w) }, gap) };
                    for k in &mut self.kids[i..j] { k.place(x, y + off(align, h - k.size.1)); x += k.size.0 + step }
                    y += h + below; i = j;
                }
            }
            Kind::Grid(c, below) => { let c = (*c).max(1); let w = (iw - gap * (c - 1) as f32) / c as f32; let mut y = iy; for r in self.kids.chunks_mut(c) { let h = r.iter().fold(0.0f32, |m, k| m.max(k.size.1)); for (i, k) in r.iter_mut().enumerate() { k.place(ix + i as f32 * (w + gap), y) } y += h + below } }
            _ => for k in &mut self.kids { k.place(ix + off(align, iw - k.size.0), iy + off(justify, ih - k.size.1)) },
        }
    }
}

#[derive(Default)] struct Move { from: f32, to: f32, start: f64, ms: f32, seen: u64 }
struct Flip { from: (f32, f32, f32), to: (f32, f32, f32), start: f64, seen: u64 }
#[derive(Default)] pub struct Roll { pub at: f32, pub to: f32, pub most: f32, room: f32, seen: u64, shown: f64 }

/// Text that is being typed.
#[derive(Default, Clone)] pub struct Edit { pub text: String, pub caret: usize, anchor: usize, seen: u64, blink: f64 }
impl Edit {
    pub fn of(text: &str) -> Edit { Edit { text: text.into(), caret: text.len(), anchor: text.len(), ..Edit::default() } }
    fn range(&self) -> (usize, usize) { (self.caret.min(self.anchor), self.caret.max(self.anchor)) }
    pub fn put(&mut self, s: &str) { let (a, b) = self.range(); self.text.replace_range(a..b, s); self.caret = a + s.len(); self.anchor = self.caret }
    pub fn replace(&mut self, from: usize, was: &str, now: &str) -> bool {
        if self.text.get(from..from + was.len()) != Some(was) { return false }
        self.text.replace_range(from..from + was.len(), now);
        let to = |p: usize| if p >= from + was.len() { p + now.len() - was.len() } else if p > from { from + now.len() } else { p };
        self.caret = to(self.caret); self.anchor = self.caret; true
    }
    /// The next place a caret may stand. A sign stays with the vowel marks after it.
    fn step(&self, at: usize, ahead: bool) -> usize {
        let mark = |c: char| matches!(c, '\u{900}'..='\u{903}' | '\u{93A}'..='\u{93C}' | '\u{93E}'..='\u{94F}' | '\u{951}'..='\u{957}' | '\u{962}' | '\u{963}' | '\u{200C}' | '\u{200D}' | '\u{300}'..='\u{36F}');
        if ahead {
            let mut i = self.text[at..].char_indices().skip(1);
            loop { match i.next() { None => return self.text.len(), Some((k, c)) => if !mark(c) { return at + k } } }
        }
        let mut p = at;
        while let Some(c) = self.text[..p].chars().next_back() { p -= c.len_utf8(); if !mark(c) { break } }
        p
    }
}

#[derive(Clone, Copy, PartialEq, Debug)] pub enum Key { Left, Right, Up, Down, Home, End, PageUp, PageDown, Enter, Back, Delete, Tab, Escape, Letter(char) }
#[derive(Clone, Copy, Default)] pub struct Mods { pub ctrl: bool, pub shift: bool }
#[derive(Clone)] pub enum Event { /** a right click there, or the menu key */ Menu(Option<(f32, f32)>), Down(f32, f32, bool), Move(f32, f32), Up(f32, f32), Wheel(f32, bool), Key(Key, Mods), Char(char), Leave }
#[derive(Clone, Copy, PartialEq, Debug)] pub enum Cursor { Arrow, Hand, Text }

enum Touch { Act(Act), Point(Rc<dyn Fn(&mut App, [f32; 4])>, (f32, f32), (f32, f32)), Words(Rc<Para>, (f32, f32), Vec<usize>, Rc<dyn Fn(&mut App, usize)>), Edit(Rc<Para>, (f32, f32), bool), Scroll(bool), Swipe(Rc<dyn Fn(&mut App, f32)>), Pen(Pen, (f32, f32)), Block }
struct Hit { id: Id, rect: Rect, off: bool, name: Option<String>, /** only its name says what it does */ sign: bool, touch: Touch }
struct Offer { rect: Rect, make: Menu, words: Option<(Rc<Para>, (f32, f32), Vec<usize>)> }

/// Called after a change by typing, with the id of the field.
pub type Typed = Rc<dyn Fn(&mut App, Id)>;

pub struct Ui {
    pub now: f64, pub w: f32, pub h: f32, pub scale: f32, pub still: bool,
    /// Something is moving, so another frame is needed.
    pub live: bool,
    fonts: Fonts, icons: HashMap<&'static str, Vec<Vec<(f32, f32)>>>, icon_masks: HashMap<(&'static str, u32), Rc<Mask>>, pub dark: bool, pub pics: Pics,
    frame: u64, moves: HashMap<Id, Move>, flips: HashMap<Id, Flip>, pub rolls: HashMap<Id, Roll>, pub edits: HashMap<Id, Edit>, pub typed: HashMap<Id, Typed>, /** what Enter does in a field */ pub enters: HashMap<Id, Act>, sought: u64, widths: HashMap<Id, f32>,
    hits: Vec<Hit>, menus: Vec<Offer>, hover: Id, hover_from: f64, /** the word under the pointer: its text, and where it begins and ends */ word: Option<(Id, usize, usize)>, held: f64, modal: usize, pub pressed: Option<Id>, down: Option<(f32, f32)>, last: (f32, f32), last_time: f64, speed: (f32, f32), dragging: Option<Id>, selecting: Option<Id>, /** a pen that is down, and the place it counts from */ pen: Option<(Pen, (f32, f32))>, touch: bool,
    pub focus: Option<Id>, pub ring: bool, pub cursor: Cursor,
    /// Where the caret is, so that the shell can place the keyboard's own window.
    pub caret: Option<Rect>,
    pub clip_get: Box<dyn Fn() -> Option<String>>, pub clip_set: Box<dyn Fn(&str)>,
}

impl Ui {
    pub fn new(jobs: Jobs) -> Ui {
        let kept = Rc::new(RefCell::new(String::new()));
        let k = kept.clone();
        Ui { now: 0.0, w: 0.0, h: 0.0, scale: 1.0, still: false, live: false, fonts: Fonts::new(), icons: icons(), icon_masks: HashMap::new(), dark: false, pics: Pics::new(jobs), frame: 1, moves: HashMap::new(), flips: HashMap::new(), rolls: HashMap::new(), edits: HashMap::new(), typed: HashMap::new(), enters: HashMap::new(), sought: 0, widths: HashMap::new(),
            hits: vec![], menus: vec![], hover: 0, hover_from: 0.0, word: None, held: -1.0, modal: 0, pressed: None, down: None, last: (0.0, 0.0), last_time: 0.0, speed: (0.0, 0.0), dragging: None, selecting: None, pen: None, touch: false, focus: None, ring: false, cursor: Cursor::Arrow, caret: None,
            clip_get: Box::new(move || Some(kept.borrow().clone())), clip_set: Box::new(move |s| *k.borrow_mut() = s.into()) }
    }
    /// How wide something was when it was last drawn, for heights that follow from it.
    pub fn width_of(&self, name: Id) -> Option<f32> { self.widths.get(&name).copied() }
    pub fn measured(&mut self, name: Id, w: f32) { if self.widths.len() > 400 { self.widths.clear() } if self.widths.insert(name, w) != Some(w) { self.live = true } }
    pub fn wide(&self) -> bool { self.w >= 700.0 }
    pub fn gutter(&self) -> f32 { (self.w * 0.025).clamp(16.0, 34.0) }

    /// A number that moves to its target. The first time it is there at once.
    pub fn anim(&mut self, name: Id, to: f32, ms: f32) -> f32 { self.moving(name, to, ms, ease) }
    pub fn moving(&mut self, name: Id, to: f32, ms: f32, curve: fn(f32) -> f32) -> f32 {
        let (now, frame, still) = (self.now, self.frame, self.still);
        let m = self.moves.entry(name).or_insert(Move { from: to, to, start: now, ms: 0.0, seen: frame });
        let part = |m: &Move| if still || m.ms <= 0.0 { 1.0 } else { (((now - m.start) as f32) / m.ms).clamp(0.0, 1.0) };
        if m.to != to { let p = curve(part(m)); m.from += (m.to - m.from) * p; m.to = to; m.start = now; m.ms = ms }
        m.seen = frame;
        let p = part(m);
        if p < 1.0 { self.live = true }
        let m = &self.moves[&name];
        m.from + (m.to - m.from) * curve(p)
    }
    /// From 0 to 1 after the first frame it is seen in.
    pub fn enter(&mut self, name: Id, wait: f32, ms: f32) -> f32 {
        let (now, frame) = (self.now, self.frame);
        let m = self.moves.entry(name).or_insert(Move { start: now, ..Move::default() });
        m.seen = frame;
        let p = if self.still { 1.0 } else { (((now - m.start) as f32 - wait) / ms).clamp(0.0, 1.0) };
        if p < 1.0 { self.live = true }
        ease(p)
    }
    /// From 0 to 1 while the pointer is over it.
    pub fn over(&mut self, name: Id) -> f32 { let on = self.hover == name; self.anim(id((name, "over")), f32::from(on), 220.0) }
    pub fn wide_of(&mut self, s: &str, style: Type) -> f32 { self.fonts.para(s, style, 1e5, 1).w }
    pub fn since(&mut self, name: Id) -> f64 { let (now, frame) = (self.now, self.frame); let m = self.moves.entry(name).or_insert(Move { start: now, ..Move::default() }); m.seen = frame; now - m.start }
    /// The text of a field, which starts as `first`.
    pub fn edit(&mut self, name: Id, first: &str) -> &mut Edit { let frame = self.frame; let e = self.edits.entry(name).or_insert_with(|| Edit::of(first)); e.seen = frame; e }

    pub fn paint(&mut self, c: &mut Canvas, mut root: El) {
        root.measure(&mut self.fonts, (self.w, self.h));
        root.place(0.0, 0.0);
        self.hits.clear(); self.menus.clear(); self.modal = 0; self.caret = None;
        c.clip = Rect::new(0.0, 0.0, c.w as f32, c.h as f32);
        let s = self.scale;
        Painter { c, ui: self, s, x: 0.0, y: 0.0, alpha: 1.0, base: (0.0, 0.0), area: None }.el(&root);
        self.hint(c);
        let f = self.frame;
        self.moves.retain(|_, m| m.seen == f); self.flips.retain(|_, m| m.seen == f); self.rolls.retain(|_, r| r.seen == f); self.edits.retain(|_, e| e.seen == f);
        let edits = &self.edits; self.typed.retain(|k, _| edits.contains_key(k)); self.enters.retain(|k, _| edits.contains_key(k));
        self.pics.tidy(f);
        self.frame += 1;
        self.aim(self.last.0, self.last.1);
        // Wheels and flicks settle over a few frames
        let step = 1.0 - (-0.018 * 16.0f32).exp();
        for r in self.rolls.values_mut() { r.to = r.to.clamp(0.0, r.most); let d = r.to - r.at; if d.abs() < 0.4 { r.at = r.to } else { r.at += if self.still { d } else { d * step }; self.live = true } }
    }

    fn aim(&mut self, x: f32, y: f32) {
        let hit = self.hits.iter().rev().find(|h| h.rect.has(x, y));
        self.cursor = match hit.map(|h| (&h.touch, h.off)) { Some((Touch::Act(_) | Touch::Words(..) | Touch::Point(..), false)) => Cursor::Hand, Some((Touch::Edit(..), _)) => Cursor::Text, _ => Cursor::Arrow };
        let word = match hit { Some(Hit { id, touch: Touch::Words(p, at, starts, _), off: false, .. }) if !self.touch => starts.windows(2).find(|w| p.boxes(w[0], w[1]).iter().any(|b| b.grow(2.0).has(x - at.0, y - at.1))).map(|w| (*id, w[0], w[1])), _ => None };
        if word != self.word { self.word = word; self.live = true }
        let now = match hit { Some(h) if !self.touch && !h.off && matches!(h.touch, Touch::Act(_)) => h.id, _ => 0 };
        if now != self.hover { self.hover = now; self.hover_from = self.now; self.live = true }
    }
    /// The name of a sign, when the pointer rests on it.
    fn hint(&mut self, c: &mut Canvas) {
        let (hover, rest) = (self.hover, self.now - self.hover_from);
        if hover == 0 || self.down.is_some() { return }
        let Some(h) = self.hits.iter().rev().find(|h| h.id == hover && h.sign) else { return };
        if rest < 600.0 { self.live = true; return }
        let (at, name) = (h.rect, h.name.clone().unwrap_or_default());
        let come = if self.still { 1.0 } else { ((rest - 600.0) / 140.0).clamp(0.0, 1.0) as f32 };
        if come < 1.0 { self.live = true }
        let p = kit::palette(self.dark);
        let words = self.fonts.para(&name, COMPACT, 260.0, 2);
        let (w, h) = (words.w + 22.0, words.h + 12.0);
        let x = (at.x + (at.w - w) / 2.0).clamp(8.0, (self.w - w - 8.0).max(8.0));
        let y = if at.b() + h + 14.0 < self.h { at.b() + 6.0 } else { at.y - h - 6.0 };
        c.clip = Rect::new(0.0, 0.0, c.w as f32, c.h as f32);
        let s = self.scale;
        let mut d = Painter { c, ui: self, s, x: 0.0, y: 0.0, alpha: come, base: (0.0, 0.0), area: None };
        d.fill(Rect::new(x, y, w, h), 12.0, p.ink);
        d.letters(&words, x + 11.0, y + 6.0, p.ground, false);
    }
    /// A finger that stays in one place asks for the menu, as a right click does.
    pub fn held(&mut self) -> Option<(f32, f32)> {
        let d = self.down.filter(|_| self.touch && self.dragging.is_none() && self.held >= 0.0)?;
        if (self.last.0 - d.0).hypot(self.last.1 - d.1) > 8.0 { return None }
        if self.now - self.held < 520.0 { self.live = true; return None }
        self.held = -1.0;
        if self.menus.iter().any(|m| m.rect.has(d.0, d.1)) { self.down = None; self.pressed = None; Some(d) } else { None }
    }

    /// Things that can be named on the screen, for tests.
    pub fn names(&self) -> Vec<(String, Rect)> { self.hits.iter().skip(self.modal).filter(|h| !h.off).filter_map(|h| Some((h.name.clone()?, h.rect))).collect() }
    pub fn act_of(&self, name: &str) -> Option<Act> { self.hits.iter().skip(self.modal).rev().find_map(|h| match &h.touch { Touch::Act(a) if !h.off && h.name.as_deref() == Some(name) => Some(a.clone()), _ => None }) }

    fn roll(&mut self, name: Id, d: f32) { if let Some(r) = self.rolls.get_mut(&name) { r.to = (r.to + d).clamp(0.0, r.most); r.shown = self.now; self.live = true } }
}

/// Handles one event. Things to do run at once, on the app.
pub fn event(app: &mut App, e: Event) {
    let ui = &mut app.ui;
    match e {
        Event::Move(x, y) => {
            let (dx, dy) = (x - ui.last.0, y - ui.last.1);
            let dt = (ui.now - ui.last_time).max(1.0) as f32;
            ui.speed = (dx / dt, dy / dt); ui.last = (x, y); ui.last_time = ui.now;
            if let Some((f, o)) = ui.pen.clone() { return f(app, 1, x - o.0, y - o.1) }
            if let Some(name) = ui.selecting {
                let to = ui.hits.iter().find_map(|h| match &h.touch { Touch::Edit(p, at, _) if h.id == name => Some(p.at(x - at.0, y - at.1)), _ => None });
                if let (Some(to), Some(e)) = (to, ui.edits.get_mut(&name)) { e.caret = to.min(e.text.len()); ui.live = true }
                return;
            }
            if let Some(d) = ui.down {
                if ui.dragging.is_none() && ui.touch && (x - d.0).hypot(y - d.1) > 8.0 {
                    let flat = (x - d.0).abs() > (y - d.1).abs();
                    let area = ui.hits.iter().skip(ui.modal).rev().find(|h| matches!(h.touch, Touch::Scroll(a) if a == flat) && h.rect.has(d.0, d.1)).map(|h| h.id);
                    if let Some(a) = area { ui.dragging = Some(a); ui.pressed = None }
                }
                if let Some(a) = ui.dragging { if let Some(r) = ui.rolls.get_mut(&a) { let flat = ui.hits.iter().any(|h| h.id == a && matches!(h.touch, Touch::Scroll(true))); r.at = (r.at - if flat { dx } else { dy }).clamp(0.0, r.most); r.to = r.at; ui.live = true } }
            }
            ui.aim(x, y);
        }
        Event::Down(x, y, touch) => {
            ui.last = (x, y); ui.last_time = ui.now; ui.speed = (0.0, 0.0); ui.touch = touch; ui.held = ui.now; ui.down = Some((x, y)); ui.ring = false; ui.live = true;
            let hit = ui.hits.iter().rev().find(|h| h.rect.has(x, y) && !matches!(h.touch, Touch::Scroll(_)));
            ui.focus = None;
            if let Some(Touch::Pen(f, o)) = hit.map(|h| &h.touch) { let (f, o) = (f.clone(), *o); ui.down = None; ui.pen = Some((f.clone(), o)); return f(app, 0, x - o.0, y - o.1) }
            if let Some(h) = hit { if !h.off {
                ui.pressed = Some(h.id);
                if let Touch::Edit(p, at, _) = &h.touch { let to = p.at(x - at.0, y - at.1); let name = h.id; ui.focus = Some(name); ui.selecting = Some(name); let now = ui.now; if let Some(e) = ui.edits.get_mut(&name) { e.caret = to.min(e.text.len()); e.anchor = e.caret; e.blink = now } }
            } }
        }
        Event::Up(x, y) => {
            if let Some((f, o)) = ui.pen.take() { return f(app, 2, x - o.0, y - o.1) }
            let (down, pressed, drag) = (ui.down.take(), ui.pressed.take(), ui.dragging.take());
            ui.selecting = None; ui.live = true;
            if let Some(a) = drag { let v = if ui.now - ui.last_time < 60.0 { ui.speed } else { (0.0, 0.0) }; let flat = ui.hits.iter().any(|h| h.id == a && matches!(h.touch, Touch::Scroll(true))); ui.roll(a, -(if flat { v.0 } else { v.1 }) * 320.0); return }
            let Some(d) = down else { return };
            let far = x - d.0;
            let swipe = (far.abs() > 60.0).then(|| ui.hits.iter().rev().find_map(|h| match &h.touch { Touch::Swipe(f) if h.rect.has(d.0, d.1) => Some(f.clone()), _ => None })).flatten();
            if let Some(f) = swipe { return f(app, far) }
            let hit = ui.hits.iter().rev().find(|h| h.rect.has(x, y) && !matches!(h.touch, Touch::Scroll(_)));
            let Some(h) = hit.filter(|h| Some(h.id) == pressed && !h.off) else { return };
            match &h.touch {
                Touch::Act(f) => { let f = f.clone(); f(app) }
                Touch::Point(f, at, size) => { let (f, p) = (f.clone(), [x - at.0, y - at.1, size.0, size.1]); f(app, p) }
                Touch::Words(p, at, starts, f) => {
                    let (px, py) = (x - at.0, y - at.1);
                    let n = starts.windows(2).position(|w| p.boxes(w[0], w[1]).iter().any(|b| b.grow(2.0).has(px, py)));
                    if let Some(n) = n { let f = f.clone(); f(app, n) }
                }
                _ => {}
            }
        }
        Event::Leave => { ui.last = (-1.0, -1.0); ui.cursor = Cursor::Arrow; if ui.hover != 0 || ui.word.is_some() { ui.hover = 0; ui.word = None; ui.live = true } }
        Event::Menu(at) => {
            // From the keyboard it opens at what has the focus
            let by_key = at.is_none();
            let (x, y) = at.unwrap_or_else(|| ui.focus.and_then(|f| ui.hits.iter().find(|h| h.id == f)).map_or((ui.w / 2.0, ui.h / 3.0), |h| (h.rect.x + h.rect.w / 2.0, h.rect.y + h.rect.h / 2.0)));
            if ui.hits.iter().rev().find(|h| h.rect.has(x, y)).is_some_and(|h| matches!(h.touch, Touch::Edit(..) | Touch::Pen(..))) { return }
            let found = ui.menus.iter().rev().find(|m| m.rect.has(x, y)).map(|m| (m.make.clone(), m.words.as_ref().and_then(|(p, o, starts)| starts.windows(2).position(|w| p.boxes(w[0], w[1]).iter().any(|b| b.grow(3.0).has(x - o.0, y - o.1))))));
            app.at_hand(x, y, by_key, found);
        }
        Event::Wheel(d, flat) => { let (x, y) = ui.last; let area = ui.hits.iter().skip(ui.modal).rev().find(|h| matches!(h.touch, Touch::Scroll(a) if a == flat) && h.rect.has(x, y) && ui.rolls.get(&h.id).is_some_and(|r| r.most > 0.0)).map(|h| h.id); if let Some(a) = area { ui.roll(a, d) } }
        Event::Char(c) => { if let Some(name) = ui.focus.filter(|n| ui.edits.contains_key(n)) { if !c.is_control() { ui.edits.get_mut(&name).unwrap().put(&c.to_string()); changed(app, name) } } }
        Event::Key(k, m) => key(app, k, m),
    }
}

fn changed(app: &mut App, name: Id) { let now = app.ui.now; if let Some(e) = app.ui.edits.get_mut(&name) { e.blink = now } app.ui.live = true; if let Some(f) = app.ui.typed.get(&name).cloned() { f(app, name) } }

fn key(app: &mut App, k: Key, m: Mods) {
    let ui = &mut app.ui;
    ui.live = true;
    let (k, m) = match k { Key::Down if app.has_menu() => (Key::Tab, Mods::default()), Key::Up if app.has_menu() => (Key::Tab, Mods { shift: true, ctrl: false }), k => (k, m) };
    let ui = &mut app.ui;
    if k == Key::Tab {
        let all: Vec<(Id, Rect)> = ui.hits.iter().skip(ui.modal).filter(|h| !h.off && h.id != 0 && matches!(h.touch, Touch::Act(_) | Touch::Edit(..))).map(|h| (h.id, h.rect)).collect();
        if all.is_empty() { return }
        let at = ui.focus.and_then(|f| all.iter().position(|(i, _)| *i == f));
        let (next, rect) = all[match at { None => if m.shift { all.len() - 1 } else { 0 }, Some(i) => (i + if m.shift { all.len() - 1 } else { 1 }) % all.len() }];
        ui.focus = Some(next); ui.ring = true;
        // Brings it into view
        let area = ui.hits.iter().skip(ui.modal).find(|h| matches!(h.touch, Touch::Scroll(false))).map(|h| (h.id, h.rect));
        if let Some((a, r)) = area { if rect.y < r.y + 12.0 { ui.roll(a, rect.y - r.y - 60.0) } else if rect.b() > r.b() - 12.0 { ui.roll(a, rect.b() - r.b() + 60.0) } }
        return;
    }
    if let Some(name) = ui.focus.filter(|n| ui.edits.contains_key(n)) {
        let (para, multi) = ui.hits.iter().find_map(|h| match &h.touch { Touch::Edit(p, _, multi) if h.id == name => Some((Some(p.clone()), *multi)), _ => None }).unwrap_or((None, false));
        let copied = if m.ctrl && k == Key::Letter('V') { (ui.clip_get)() } else { None };
        let now = ui.now;
        let e = ui.edits.get_mut(&name).unwrap();
        e.blink = now;
        let go = |e: &mut Edit, to: usize| { e.caret = to; if !m.shift { e.anchor = to } };
        let (a, b) = e.range();
        match k {
            Key::Left => { let to = if a != b && !m.shift { a } else { e.step(e.caret, false) }; go(e, to) }
            Key::Right => { let to = if a != b && !m.shift { b } else if e.caret < e.text.len() { e.step(e.caret, true) } else { e.caret }; go(e, to) }
            Key::Up | Key::Down => if let Some(p) = para { let (x, l) = p.caret(e.caret); let l = l as f32 + if k == Key::Up { -0.5 } else { 1.5 }; let to = if l < 0.0 { 0 } else if l > p.lines.len() as f32 { e.text.len() } else { p.at(x, l * p.line_height()).min(e.text.len()) }; go(e, to) }
            Key::Home => { let to = para.map_or(0, |p| p.lines[p.caret(e.caret).1].from); go(e, to) }
            Key::End => { let n = e.text.len(); let to = para.map_or(n, |p| p.lines[p.caret(e.caret).1].to); go(e, to) }
            Key::Back => { if a == b { let p = e.text[..a].chars().next_back().map_or(0, char::len_utf8); e.anchor = a - p; } if a != b || a > 0 { e.put(""); return changed(app, name) } }
            Key::Delete => { if a == b && b < e.text.len() { e.anchor = e.step(b, true) } if e.anchor != e.caret { e.put(""); return changed(app, name) } }
            Key::Enter if !m.shift && ui.enters.contains_key(&name) => { let f = ui.enters[&name].clone(); return f(app) }
            Key::Enter => if multi { e.put("\n"); return changed(app, name) },
            Key::Letter('A') if m.ctrl => { e.anchor = 0; e.caret = e.text.len() }
            Key::Letter(c @ ('C' | 'X')) if m.ctrl && a != b => { let s = e.text[a..b].to_string(); if c == 'X' { e.put("") } (ui.clip_set)(&s); if c == 'X' { return changed(app, name) } }
            Key::Letter('V') if m.ctrl => if let Some(s) = copied { let s: String = s.replace("\r\n", "\n").chars().filter(|c| !c.is_control() || *c == '\n' && multi).collect(); e.put(&s); return changed(app, name) },
            // In a sheet it closes the sheet at once
            Key::Escape => { ui.focus = None; if app.sheet() > 0 { app.close() } }
            _ => {}
        }
        return;
    }
    if k == Key::Enter || k == Key::Letter(' ') {
        let f = ui.focus.and_then(|n| ui.hits.iter().find_map(|h| match &h.touch { Touch::Act(f) if h.id == n && !h.off => Some(f.clone()), _ => None }));
        if let Some(f) = f { ui.ring = true; return f(app) }
    }
    if app.key(k) { return }
    let ui = &mut app.ui;
    let area = ui.hits.iter().skip(ui.modal).find(|h| matches!(h.touch, Touch::Scroll(false))).map(|h| (h.id, h.rect.h));
    if let Some((a, h)) = area { let d = match k { Key::Down => 80.0, Key::Up => -80.0, Key::PageDown | Key::Letter(' ') => h * 0.85, Key::PageUp => -h * 0.85, Key::Home => -1e6, Key::End => 1e6, _ => 0.0 }; if d != 0.0 { ui.roll(a, d) } }
}

pub struct Painter<'a> { c: &'a mut Canvas, pub ui: &'a mut Ui, /** pixels in one unit here */ s: f32, x: f32, y: f32, alpha: f32, base: (f32, f32), /** the page this is on, which scrolls: its id, top and height */ area: Option<(Id, f32, f32)> }

impl Painter<'_> {
    fn px(&self, r: Rect) -> Rect { Rect::new(r.x * self.s + self.x, r.y * self.s + self.y, r.w * self.s, r.h * self.s) }
    fn seen(&self, r: Rect) -> bool { !r.meet(&self.c.clip).empty() }
    pub fn fill(&mut self, r: Rect, radius: f32, c: Color) { let r = self.px(r).snap(); self.c.fill(r, [radius * self.s; 2], c.fade(self.alpha)) }
    /// A bar whose end lies between pixels, for things that move slowly.
    pub fn bar(&mut self, r: Rect, radius: f32, c: Color) { let r = self.px(r); self.c.fill(r, [radius * self.s; 2], c.fade(self.alpha)) }
    pub fn border(&mut self, r: Rect, radius: f32, w: f32, c: Color) { let r = self.px(r).snap(); self.c.frame(r, radius * self.s, (w * self.s).max(1.0), c.fade(self.alpha)) }
    pub fn mask(&mut self, m: &Mask, x: f32, y: f32, c: Color) { let (x, y) = ((x * self.s + self.x).round() as i32, (y * self.s + self.y).round() as i32); self.c.mask(m, x, y, c.fade(self.alpha)) }
    pub fn scale(&self) -> f32 { self.s }
    /// Fills outlines whose points are in units.
    pub fn shape(&mut self, all: &[Vec<(f32, f32)>], c: Color) {
        let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        let at: Vec<Vec<(f32, f32)>> = all.iter().map(|l| l.iter().map(|p| { let q = (p.0 * self.s + self.x, p.1 * self.s + self.y); x0 = x0.min(q.0); y0 = y0.min(q.1); x1 = x1.max(q.0); y1 = y1.max(q.1); q }).collect()).collect();
        if x0 > x1 || !self.seen(Rect::new(x0, y0, x1 - x0 + 1.0, y1 - y0 + 1.0)) { return }
        let (x0, y0) = (x0.floor(), y0.floor());
        let (w, h) = ((x1 - x0) as usize + 2, (y1 - y0) as usize + 2);
        if w > 4000 || h > 4000 { return }
        let at: Vec<Vec<(f32, f32)>> = at.into_iter().map(|l| l.into_iter().map(|p| (p.0 - x0, p.1 - y0)).collect()).collect();
        self.c.mask(&polygon(w, h, &at), x0 as i32, y0 as i32, c.fade(self.alpha));
    }
    /// A line through points in units, `w` wide.
    pub fn line(&mut self, points: &[(f32, f32)], w: f32, c: Color) { let s = stroke(points, w); self.shape(&s, c) }
    /// Turns the upper right corner of a page down.
    pub fn corner(&mut self, r: Rect, f: Fold) {
        let (x, y, n) = (r.r(), r.y, f.size);
        self.shape(&[vec![(x - n - 1.0, y - 1.0), (x + 1.0, y - 1.0), (x + 1.0, y + n + 1.0)]], f.behind);
        let c = (n * 0.36).min(9.0);
        let mut flap = vec![(x - n, y), (x, y + n), (x - n + c, y + n)];
        flap.extend((1..=6).map(|i| { let t = (90.0 + 15.0 * i as f32).to_radians(); (x - n + c + c * t.cos(), y + n - c + c * t.sin()) }));
        self.shape(&[flap], f.deep);
    }
    /// Words at the place of their first letter, standing on `y`.
    pub fn words(&mut self, s: &str, style: Type, x: f32, y: f32, c: Color) { let p = self.ui.fonts.para(s, style, 1e5, 1); self.letters(&p, x, y - p.h * 0.72, c, false) }
    /// Draws a picture that was loaded before, `w` by `h` units large.
    pub fn image(&mut self, p: &Pic, r: Rect, radius: f32) {
        // Asked for at its size at rest, so that a picture that moves or is pressed is not made anew for every frame
        let (k, rest) = (self.s, self.ui.scale);
        let q = self.px(r);
        let at = Rect::new(q.x.round(), q.y.round(), (r.w * k).round(), (r.h * k).round());
        if !self.seen(at) || at.empty() { return }
        let Some((b, seen, same)) = self.ui.pics.get(p, (r.w * rest).round().max(1.0) as usize, (r.h * rest).round().max(1.0) as usize, self.ui.frame, self.ui.now) else { return };
        let same = same && k == rest;
        let a = if self.ui.still { 1.0 } else { ((self.ui.now - seen) as f32 / 220.0).clamp(0.0, 1.0) };
        if a < 1.0 { self.ui.live = true }
        let at = if p.crop { at } else { let (w, h) = if same { (b.w as f32, b.h as f32) } else { let k = (at.w / b.w as f32).min(at.h / b.h as f32); (b.w as f32 * k, b.h as f32 * k) }; Rect::new(at.x + (at.w - w) / 2.0, at.y + (at.h - h) / 2.0, w, h).snap() };
        self.c.picture(&b, at, radius * self.s, a * self.alpha);
    }
    /// Draws something paler and moved to the side.
    pub fn with(&mut self, alpha: f32, dx: f32, f: impl FnOnce(&mut Self)) { let old = (self.alpha, self.x); self.alpha *= alpha; self.x += dx * self.s; f(self); (self.alpha, self.x) = old }
    fn within(&mut self, r: Rect, f: impl FnOnce(&mut Self)) { let old = self.c.clip; self.c.clip = old.meet(&r); f(self); self.c.clip = old }
    pub fn clipped(&mut self, r: Rect, f: impl FnOnce(&mut Self)) { let r = self.px(r).snap(); self.within(r, f) }

    fn hit(&mut self, e: &El, r: Rect, touch: Touch) {
        let r = self.px(r).meet(&self.c.clip);
        if r.empty() { return }
        let k = 1.0 / self.ui.scale;
        let sign = e.act.is_some() && e.name.is_some() && !shows(e);
        self.ui.hits.push(Hit { id: e.id, rect: Rect::new(r.x * k, r.y * k, r.w * k, r.h * k), off: e.off, name: e.name.clone().or_else(|| words_of(e)), sign, touch });
    }

    fn el(&mut self, e: &El) {
        let old = (self.s, self.x, self.y, self.alpha, self.base, self.area);
        self.alpha *= e.alpha;
        self.x += e.shift.0 * self.s; self.y += e.shift.1 * self.s;
        let r = Rect::new(e.at.0, e.at.1, e.size.0, e.size.1);
        if e.scale != 1.0 { let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0); self.x += cx * self.s * (1.0 - e.scale); self.y += cy * self.s * (1.0 - e.scale); self.s *= e.scale }
        if e.flip_root { self.base = e.at }
        if let Some((name, size)) = e.flip {
            let to = (r.x - self.base.0, r.y - self.base.1, size);
            let (now, frame, still) = (self.ui.now, self.ui.frame, self.ui.still);
            let f = self.ui.flips.entry(name).or_insert(Flip { from: to, to, start: now - 1e4, seen: frame });
            let at = |f: &Flip| { let p = if still { 1.0 } else { ease((now - f.start) as f32 / 520.0) }; (f.from.0 + (f.to.0 - f.from.0) * p, f.from.1 + (f.to.1 - f.from.1) * p, f.from.2 + (f.to.2 - f.from.2) * p, p) };
            if (f.to.0 - to.0).abs() + (f.to.1 - to.1).abs() + (f.to.2 - to.2).abs() > 0.5 { let v = at(f); f.from = (v.0, v.1, v.2); f.to = to; f.start = now }
            f.seen = frame;
            let v = at(f);
            if v.3 < 1.0 {
                self.ui.live = true;
                self.x += (v.0 - to.0) * self.s; self.y += (v.1 - to.1) * self.s;
                let k = v.2 / to.2;
                self.x += r.x * self.s * (1.0 - k); self.y += r.y * self.s * (1.0 - k); self.s *= k;
            }
        }
        let at = self.px(r);
        let clip = self.c.clip;
        if e.modal { self.ui.modal = self.ui.hits.len(); self.ui.menus.clear() }
        if e.wipe < 1.0 { self.c.clip = clip.meet(&Rect::new(at.x - 4.0, at.y - 60.0, at.w * e.wipe + 4.0, at.h + 120.0)) }
        if self.alpha > 0.004 && (self.seen(at) || !e.clip) {
            let mut fill = e.fill;
            if e.glow > 0.0 && !e.off && e.radius[0] > 0.0 { let p = kit::palette(self.ui.dark); fill = if fill.1 <= 0.0 { p.ink.fade(0.07 * e.glow) } else { let light = (fill.0 >> 8 & 255) > 110; fill.mix(if light { rgb(0x16120E) } else { rgb(0xFFFFFF) }.fade(fill.1), if light { 0.055 } else { 0.09 } * e.glow) } }
            if fill.1 > 0.0 { let q = at.snap(); self.c.fill(q, e.radius.map(|v| v * self.s), fill.fade(self.alpha)) }
            if e.clip { self.c.clip = clip.meet(&at.snap()) }
            if let Some(f) = &e.act { self.hit(e, r, Touch::Act(f.clone())) } else if e.modal { self.hit(e, r, Touch::Block) }
            if let Some(f) = &e.point { let k = 1.0 / self.ui.scale; self.hit(e, r, Touch::Point(f.clone(), (at.x * k, at.y * k), (at.w * k, at.h * k))) }
            if let Some(f) = &e.pen { let k = 1.0 / self.ui.scale; self.hit(e, r, Touch::Pen(f.clone(), (at.x * k, at.y * k))) }
            if let Some(f) = &e.swipe { self.hit(e, r, Touch::Swipe(f.clone())) }
            if let Some(f) = &e.menu {
                let k = 1.0 / self.ui.scale;
                let q = at.meet(&self.c.clip);
                let words = match &e.kind { Kind::Text { para: Some(p), tap: Some((starts, _)), .. } => Some((p.clone(), ((r.x + e.pad[0]) * self.s * k + self.x * k, (r.y + e.pad[1]) * self.s * k + self.y * k), starts.clone())), _ => None };
                if !q.empty() { self.ui.menus.push(Offer { rect: Rect::new(q.x * k, q.y * k, q.w * k, q.h * k), make: f.clone(), words }) }
            }
            self.kind(e, r, at);
            for k in &e.kids { if !matches!(e.kind, Kind::Scroll { .. }) { self.el(k) } }
            if e.line.0 > 0.0 { self.border(r, e.radius[0], e.line.0, e.line.1) }
            if let Some(f) = e.fold { self.corner(r, f); if e.line.0 > 0.0 { let n = f.size; self.line(&[(r.r() - n, r.y + 0.5), (r.r() - 0.5, r.y + n)], e.line.0, e.line.1) } }
            if self.ui.ring && e.id != 0 && self.ui.focus == Some(e.id) && (e.act.is_some() || matches!(e.kind, Kind::Edit { .. })) { let c = self.ui.accent(); self.c.clip = Rect::new(0.0, 0.0, 1e6, 1e6); self.border(r.grow(4.0), e.radius[0].min(r.h / 2.0) + 4.0, 3.0, c) }
        }
        self.c.clip = clip;
        (self.s, self.x, self.y, self.alpha, self.base, self.area) = old;
    }

    fn kind(&mut self, e: &El, r: Rect, at: Rect) {
        let (ix, iy) = (r.x + e.pad[0], r.y + e.pad[1]);
        let (iw, ih) = (r.w - e.pad[0] - e.pad[2], r.h - e.pad[1] - e.pad[3]);
        match &e.kind {
            Kind::Text { color, para: Some(p), under, marks, mid, tap, .. } => {
                if let (Some((key, a, b)), Some((area, top, room))) = (e.seek, self.area) { if self.ui.sought != key {
                    self.ui.sought = key;
                    if let Some(m) = p.boxes(a, b).first() {
                        // Two lines of air above and below
                        let (y, h) = ((iy + m.y) * self.s + self.y - top, m.h * self.s);
                        let d = if y < h * 2.0 { y - h * 2.0 } else if y > room - h * 3.0 { y - room + h * 3.0 } else { 0.0 };
                        if d != 0.0 { let d = d / self.ui.scale; let r = self.ui.rolls.entry(area).or_default(); r.to = (r.at + d).clamp(0.0, r.most); self.ui.live = true }
                    }
                } }
                if !self.seen(at.grow(6.0)) { return }
                let pad = p.style.size * 0.12;
                if let Some((_, a, b)) = self.ui.word.filter(|w| tap.is_some() && w.0 == e.id && !marks.iter().any(|m| m.0 < w.2 && m.1 > w.1)) { let c = kit::palette(self.ui.dark).recognition.tide; let b = a + p.word_end(a, b); for m in p.boxes(a, b) { self.bar(Rect::new(ix + m.x - pad, iy + m.y + pad, m.w + 2.0 * pad, m.h - 2.0 * pad), pad * 2.5, c) } }
                for (a, b, c) in marks { for m in p.boxes(*a, *b) { self.bar(Rect::new(ix + m.x - pad, iy + m.y + pad, m.w + 2.0 * pad, m.h - 2.0 * pad), pad * 2.5, *c) } }
                self.letters(p, ix, iy, *color, *mid);
                if *under { for (i, l) in p.lines.iter().enumerate() { self.bar(Rect::new(ix, iy + (i as f32 + 0.5) * p.line_height() + p.style.size * 0.52, l.wide, 1.0), 0.0, *color) } }
                if let Some((starts, f)) = tap { let k = self.s / self.ui.scale; let o = ((ix * self.s + self.x) / self.ui.scale, (iy * self.s + self.y) / self.ui.scale); if (k - 1.0).abs() < 0.01 { self.hit(e, r, Touch::Words(p.clone(), o, starts.clone(), f.clone())) } }
            }
            Kind::Icon(name, c) => {
                let size = iw.min(ih);
                let m = self.ui.icon(name, size * self.s);
                self.mask(&m, ix, iy, *c);
            }
            Kind::Pic(p) => self.image(p, Rect::new(ix, iy, iw, ih), e.radius[0]),
            Kind::Draw(f) => { let f = f.clone(); f(self, r) }
            Kind::Scroll { across } => {
                let kid = &e.kids[0];
                let most = if *across { kid.size.0 - iw } else { kid.size.1 - ih }.max(0.0);
                let (frame, now) = (self.ui.frame, self.ui.now);
                let o = self.ui.rolls.entry(e.id).or_default();
                o.seen = frame; o.most = most; o.room = if *across { iw } else { ih };
                o.to = o.to.min(most); o.at = o.at.min(most);
                // Whole pixels, so that letters stay sharp while they move
                let (v, shown) = ((o.at * self.s).round(), o.shown);
                self.hit(e, r, Touch::Scroll(*across));
                if *across { self.x -= v } else { self.area = Some((e.id, at.y, at.h)); self.y -= v }
                self.el(kid);
                if *across { self.x += v } else { self.y += v }
                if !*across && most > 0.0 && !self.ui.touch {
                    let a = (1.0 - ((now - shown) as f32 - 900.0) / 400.0).clamp(0.0, 1.0);
                    if a > 0.0 && shown > 0.0 { let k = ih / (ih + most); let c = self.ui.quiet(); self.bar(Rect::new(r.r() - 8.0, iy + 4.0 + (ih - 8.0) * (1.0 - k) * (v / self.s / most), 4.0, (ih - 8.0) * k), 2.0, c.fade(a)); self.ui.live = true }
                }
            }
            Kind::Edit { style, color, multi, hide, hint } => {
                let mut ed = self.ui.edits.get(&e.id).cloned().unwrap_or_default();
                if *hide { ed.text = "*".repeat(ed.text.len()) } // as many bytes, so that the caret stands where it did
                let p = self.ui.fonts.para(&ed.text, *style, if *multi { iw } else { 1e5 }, usize::MAX);
                let focused = self.ui.focus == Some(e.id);
                let (cx, line) = p.caret(ed.caret);
                // A long line moves so that its caret stays in sight
                let slide = if *multi { 0.0 } else { (cx - iw + 8.0).max(0.0) };
                let top = if *multi { iy - ((line + 1) as f32 * p.line_height() - ih).max(0.0) } else { iy + (ih - p.line_height()) / 2.0 };
                let k = self.ui.scale;
                let o = (((ix - slide) * self.s + self.x) / k, (top * self.s + self.y) / k);
                self.hit(e, r, Touch::Edit(p.clone(), o, *multi));
                let area = self.px(Rect::new(ix - 2.0, iy, iw + 4.0, ih));
                let (sel, ink) = (self.ui.select(), self.ui.accent());
                let now = self.ui.now;
                self.within(area, |s| {
                    if focused { let (a, b) = ed.range(); for m in p.boxes(a, b) { s.fill(Rect::new(ix - slide + m.x, top + m.y + 2.0, m.w, m.h - 4.0), 3.0, sel) } }
                    if ed.text.is_empty() && !hint.is_empty() { let h = s.ui.fonts.para(hint, *style, iw, if *multi && ih > 80.0 { 3 } else { 1 }); let c = kit::palette(s.ui.dark).third; s.letters(&h, ix, top, c, false) }
                    s.letters(&p, ix - slide, top, *color, false);
                    let c = Rect::new(ix - slide + cx - 0.75, top + line as f32 * p.line_height() + p.line_height() * 0.16, 1.5, p.line_height() * 0.68);
                    if focused { let q = s.px(c); s.ui.caret = Some(Rect::new(q.x, q.y, q.w, q.h)); if ((now - ed.blink) / 530.0) as i64 % 2 == 0 { s.fill(c, 0.0, ink) } }
                });
            }
            _ => {}
        }
    }

    fn letters(&mut self, p: &Para, x: f32, y: f32, c: Color, mid: bool) {
        let (x, y) = (x * self.s + self.x, y * self.s + self.y);
        let c = c.fade(self.alpha);
        let clip = self.c.clip;
        let out = &mut self.c;
        self.ui.fonts.glyphs(p, x, y, self.s, mid, (clip.y, clip.b()), &mut |m, gx, gy| out.mask(m, gx, gy, c));
    }
}

/// Whether there are words on it.
fn shows(e: &El) -> bool { matches!(e.kind, Kind::Text { .. }) || e.kids.iter().any(shows) }
/// What a button says, when it has no other name.
fn words_of(e: &El) -> Option<String> { if let Kind::Text { text, .. } = &e.kind { return Some(text.clone()) } e.kids.iter().find_map(words_of) }

// Icons are lines on a 24 unit grid, from spec/icons.json, so that all three apps draw the same ones
fn icons() -> HashMap<&'static str, Vec<Vec<(f32, f32)>>> {
    let v: &'static serde_json::Value = Box::leak(Box::new(serde_json::from_str(include_str!("../../../spec/icons.json")).unwrap()));
    v["icons"].as_object().unwrap().iter().map(|(k, parts)| (k.as_str(), parts.as_array().unwrap().iter().map(|p| {
        let n: Vec<f32> = p.as_array().unwrap()[1..].iter().map(|x| x.as_f64().unwrap() as f32).collect();
        let arc = |x: f32, y: f32, r: f32, a: f32, b: f32| (0..=24).map(move |i| { let t = (a + (b - a) * i as f32 / 24.0).to_radians(); (x + r * t.cos(), y + r * t.sin()) });
        match p[0].as_str().unwrap() {
            "L" => n.chunks_exact(2).map(|c| (c[0], c[1])).collect(),
            "B" => (2..n.len() - 5).step_by(6).flat_map(|k| { let n = &n; (0..=16).map(move |i| { let t = i as f32 / 16.0; let u = 1.0 - t; let q = |o: usize| u * u * u * n[k - 2 + o] + 3.0 * u * u * t * n[k + o] + 3.0 * u * t * t * n[k + 2 + o] + t * t * t * n[k + 4 + o]; (q(0), q(1)) }) }).collect(),
            "C" => arc(n[0], n[1], n[2], 0.0, 360.0).collect(),
            "R" => { let (x, y, w, h, r) = (n[0], n[1], n[2], n[3], n[4]); let mut o: Vec<(f32, f32)> = [(x + w - r, y + r, -90.0), (x + w - r, y + h - r, 0.0), (x + r, y + h - r, 90.0), (x + r, y + r, 180.0)].iter().flat_map(|c| arc(c.0, c.1, r, c.2, c.2 + 90.0).step_by(4)).collect(); o.push(o[0]); o }
            _ => arc(n[0], n[1], n[2], n[3], n[4]).collect(),
        }
    }).collect())).collect()
}

impl Ui {
    fn accent(&self) -> Color { kit::palette(self.dark).accent }
    fn quiet(&self) -> Color { kit::palette(self.dark).strong }
    fn select(&self) -> Color { kit::palette(self.dark).select }
    fn icon(&mut self, name: &'static str, size: f32) -> Rc<Mask> {
        let key = (name, (size * 4.0).round() as u32);
        if let Some(m) = self.icon_masks.get(&key) { return m.clone() }
        let n = size.ceil() as usize + 2;
        let k = 24.0 / size;
        let half = (1.7f32 / 2.0).max(0.6 * k);
        let mut a = vec![0u8; n * n];
        for line in self.icons.get(name).into_iter().flatten() {
            for s in line.windows(2) {
                let (p, q) = (s[0], s[1]);
                let (dx, dy) = (q.0 - p.0, q.1 - p.1);
                let len = (dx * dx + dy * dy).max(1e-6);
                let lo = |a: f32, b: f32| (((a.min(b) - half) / k).floor() - 1.0).max(0.0) as usize;
                let hi = |a: f32, b: f32| ((((a.max(b) + half) / k).ceil() + 2.0) as usize).min(n);
                for y in lo(p.1, q.1)..hi(p.1, q.1) { for x in lo(p.0, q.0)..hi(p.0, q.0) {
                    let (fx, fy) = ((x as f32 + 0.5) * k - p.0, (y as f32 + 0.5) * k - p.1);
                    let t = ((fx * dx + fy * dy) / len).clamp(0.0, 1.0);
                    let d = (fx - t * dx).hypot(fy - t * dy);
                    let v = (((half - d) / k + 0.5).clamp(0.0, 1.0) * 255.0) as u8;
                    let o = &mut a[y * n + x];
                    *o = (*o).max(v);
                } }
            }
        }
        let m = Rc::new(Mask { x: 0, y: 0, w: n, h: n, a });
        if self.icon_masks.len() > 500 { self.icon_masks.clear() }
        self.icon_masks.insert(key, m.clone());
        m
    }
}

type Load = Box<dyn FnOnce() + Send>;
struct Shown { b: Rc<Bitmap>, first: f64, seen: u64 }
/// Pictures at the sizes they are shown in. A few threads fetch and size them, the newest request first.
pub struct Pics { jobs: Jobs, /** the window is changing its size, so pictures stretch until it stops */ pub hold: bool, done: HashMap<(String, usize, usize), Shown>, latest: HashMap<String, (usize, usize)>, asked: HashSet<(String, usize, usize)>, failed: HashMap<String, f64>, queue: Arc<(Mutex<VecDeque<Load>>, Condvar)> }

impl Pics {
    fn new(jobs: Jobs) -> Pics {
        let queue: Arc<(Mutex<VecDeque<Load>>, Condvar)> = Arc::default();
        for _ in 0..3 { let q = queue.clone(); std::thread::spawn(move || loop { let f = { let mut l = q.0.lock().unwrap(); loop { if let Some(f) = l.pop_back() { break f } l = q.1.wait(l).unwrap() } }; f() }); }
        Pics { jobs, hold: false, done: HashMap::new(), latest: HashMap::new(), asked: HashSet::new(), failed: HashMap::new(), queue }
    }
    /// The picture, when it was first shown, and whether it has the size that was asked for.
    fn get(&mut self, p: &Pic, w: usize, h: usize, frame: u64, now: f64) -> Option<(Rc<Bitmap>, f64, bool)> {
        let key = (p.key.clone(), w, h);
        if let Some(s) = self.done.get_mut(&key) { s.seen = frame; if s.first < 0.0 { s.first = now } return Some((s.b.clone(), s.first, true)) }
        if !(self.hold && self.latest.contains_key(&p.key)) && !self.asked.contains(&key) && self.failed.get(&p.key).map_or(true, |t| now - t > 4000.0) {
            self.asked.insert(key.clone());
            let (jobs, read, crop) = (self.jobs.clone(), p.read.clone(), p.crop);
            self.queue.0.lock().unwrap().push_back(Box::new(move || {
                let b = read().and_then(|d| image::decode(&d)).map(|r| image::sized(&r, w, h, crop));
                jobs.done(move |app| {
                    let pics = &mut app.ui.pics;
                    pics.asked.remove(&key);
                    match b {
                        // A picture that only changes its size does not fade in again
                        Some(b) => { let first = pics.latest.get(&key.0).and_then(|s| pics.done.get(&(key.0.clone(), s.0, s.1))).map_or(-1.0, |s| s.first); pics.latest.insert(key.0.clone(), (key.1, key.2)); pics.done.insert(key, Shown { b: Rc::new(b), first, seen: 0 }); }
                        None => { let now = app.ui.now; app.ui.pics.failed.insert(key.0, now); }
                    }
                    app.ui.live = true;
                });
            }));
            self.queue.1.notify_one();
        }
        let s = self.latest.get(&p.key)?;
        let old = self.done.get_mut(&(p.key.clone(), s.0, s.1))?;
        old.seen = frame;
        if old.first < 0.0 { old.first = now }
        Some((old.b.clone(), old.first, false))
    }
    fn tidy(&mut self, frame: u64) {
        let size = |s: &Shown| s.b.px.len() * 4;
        let mut all: usize = self.done.values().map(size).sum();
        if all < 80 << 20 { return }
        let mut old: Vec<_> = self.done.iter().filter(|(_, s)| s.seen < frame && s.seen > 0).map(|(k, s)| (s.seen, k.clone())).collect();
        old.sort_unstable_by_key(|x| x.0);
        for (_, k) in old { if all < 60 << 20 { break } if let Some(s) = self.done.remove(&k) { all -= size(&s) } }
    }
    pub fn clear(&mut self) { self.done.clear(); self.latest.clear() }
    pub fn forget(&mut self, start: &str) { self.done.retain(|k, _| !k.0.starts_with(start)); self.failed.retain(|k, _| !k.starts_with(start)) }
}
