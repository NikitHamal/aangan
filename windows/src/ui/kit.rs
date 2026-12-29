//! Colours and controls: web/css/tokens.css and app.css in Rust. docs/design.md explains them.
use super::{canvas::*, text::*, *};
use crate::{app::App, store::t};

#[derive(Clone, Copy)] pub struct Tone { pub fill: Color, pub ink: Color, pub tide: Color }
#[derive(Clone, Copy)] pub struct Palette { pub ground: Color, pub surface: Color, pub surface2: Color, pub surface3: Color, pub ink: Color, pub second: Color, pub third: Color, pub line: Color, pub strong: Color, pub accent: Color, pub select: Color, pub scrim: Color, pub wall: Color, pub translit: Tone, pub voice: Tone, pub recognition: Tone, pub indigo: Tone }

const fn tone(fill: u32, ink: u32, tide: u32) -> Tone { Tone { fill: rgb(fill), ink: rgb(ink), tide: rgb(tide) } }
const LIGHT: Palette = Palette { ground: rgb(0xFFFFFF), surface: rgb(0xF6F6F8), surface2: rgb(0xEDEDF1), surface3: rgb(0xDEDFE5), ink: rgb(0x16120E), second: rgb(0x484951), third: rgb(0x676873), line: rgb(0xDEDFE5), strong: rgb(0xC3C5CE), accent: rgb(0xC4391D), select: rgb(0xF7D58E), scrim: Color(0x16120E, 0.42), wall: rgb(0xFFFFFF),
    translit: tone(0xE4F0E3, 0x2C6741, 0xBFDFC1), voice: tone(0xFBE5E6, 0xA3384E, 0xF5C3D0), recognition: tone(0xFCF0D5, 0x9A5E08, 0xF7DC9C), indigo: tone(0xDDE5F8, 0x1C3276, 0xC3D1F3) };
const NIGHT: Palette = Palette { ground: rgb(0x0B0C10), surface: rgb(0x17181E), surface2: rgb(0x212229), surface3: rgb(0x30323B), ink: rgb(0xF4EFE7), second: rgb(0xC6C7CD), third: rgb(0xA6A8B4), line: rgb(0x32343E), strong: rgb(0x4A4C58), accent: rgb(0xF07454), select: rgb(0x6B4B12), scrim: Color(0x000000, 0.6), wall: rgb(0xFBF8F3),
    translit: tone(0x162419, 0x9AD2A8, 0x234A30), voice: tone(0x2D1A20, 0xF3A8B8, 0x56273A), recognition: tone(0x2C2311, 0xF1C267, 0x4F3B14), indigo: tone(0x1E2C4E, 0xB4CBFF, 0x2B4070) };
pub const fn palette(dark: bool) -> Palette { if dark { NIGHT } else { LIGHT } }
pub const ACTION: Color = rgb(0x171411);
pub const GOLD: Color = rgb(0xC08B33);
pub const HOME: Color = rgb(0x4FA96A);
pub const SCHOOL: Color = rgb(0xE6A52E);
pub const WHITE: Color = rgb(0xFFFFFF);

#[derive(Clone, Copy, PartialEq)] pub enum Btn { Plain, Gold, Quiet, Danger, Bare }

impl App {
    pub fn title(&self, s: impl Into<String>) -> El { text(s, if self.ui.wide() { WIDE_TITLE } else { TITLE }, self.p.ink) }
    pub fn head(&self, s: impl Into<String>) -> El { text(s, HEAD, self.p.ink) }
    pub fn lead(&self, s: impl Into<String>) -> El { text(s, BODY, self.p.second).most(640.0) }
    pub fn body(&self, s: impl Into<String>) -> El { text(s, BODY, self.p.ink) }
    pub fn name(&self, s: impl Into<String>) -> El { text(s, NAME, self.p.ink) }
    pub fn small(&self, s: impl Into<String>) -> El { text(s, SMALL, self.p.second) }
    pub fn fine(&self, s: impl Into<String>) -> El { text(s, COMPACT, self.p.third) }

    pub fn button(&mut self, name: Id, label: impl Into<String>, look: Btn, mark: Option<&'static str>, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let (fill, ink) = match look { Btn::Plain => (p.surface2, p.ink), Btn::Gold => (ACTION, WHITE), Btn::Quiet => (CLEAR, p.second), Btn::Danger => (p.accent, p.ground), Btn::Bare => (p.ground, p.ink) };
        let mut kids: Vec<El> = mark.map(|m| icon(m, ink, 24.0)).into_iter().collect();
        kids.push(text(label, NAME, ink));
        let b = row(10.0, kids).justify(Side::Mid).least(0.0, 48.0).pad(if look == Btn::Quiet { 12.0 } else { 20.0 }, 10.0).fill(fill, 12.0);
        if look == Btn::Gold { b.border(1.5, GOLD) } else { b }.on(&mut self.ui, name, f)
    }
    pub fn round(&mut self, name: Id, mark: &'static str, label: impl Into<String>, size: f32, look: Option<Btn>, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let b = stack(vec![icon(mark, if look == Some(Btn::Gold) { WHITE } else { p.ink }, 24.0)]).mid().size(size, size).fill(match look { Some(Btn::Gold) => ACTION, Some(_) => p.surface2, None => CLEAR }, size / 2.0).named(label);
        if look == Some(Btn::Gold) { b.border(1.5, GOLD) } else { b }.on(&mut self.ui, name, f)
    }
    /// The chosen one of a few is filled and rounder. `make` draws the inside in the colour it is given.
    pub fn chosen(&mut self, name: Id, on: bool, tone: (Color, Color, Color), f: impl Fn(&mut App) + 'static, make: impl FnOnce(Color) -> El) -> El {
        let shape = self.ui.anim(id((name, "shape")), f32::from(on), 350.0);
        let color = self.ui.anim(id((name, "color")), f32::from(on), 160.0);
        let rest = if tone.2 .1 == 0.0 { self.p.second } else { self.p.ink };
        stack(vec![make(rest.mix(tone.1, color))]).mid().fill(tone.2.mix(tone.0, color), 8.0 + 20.0 * shape).on(&mut self.ui, name, f)
    }
    pub fn segments<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
        let f = Rc::new(f);
        let p = self.p;
        let kids = options.into_iter().enumerate().map(|(i, (v, label))| { let (on, f) = (v == *now, f.clone()); self.chosen(id((name, i)), on, (p.ink, p.ground, CLEAR), move |a| f(a, v.clone()), |ink| text(label, if on { LABEL } else { SMALL }, ink)).pad(14.0, 0.0).least(44.0, 44.0) }).collect();
        across(name, row(4.0, kids).pad(4.0, 4.0)).fill(p.surface, 16.0)
    }
    fn chip_list<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> Vec<El> {
        let f = Rc::new(f);
        let p = self.p;
        options.into_iter().enumerate().map(|(i, (v, label))| { let (on, f) = (v == *now, f.clone()); self.chosen(id((name, i)), on, (p.recognition.fill, p.recognition.ink, p.surface), move |a| f(a, v.clone()), |ink| text(label, if on { LABEL } else { SMALL }, ink)).pad(16.0, 0.0).least(0.0, 44.0) }).collect()
    }
    pub fn chips<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El { let k = self.chip_list(name, options, now, f); let g = self.ui.gutter(); across(name, row(8.0, k).pad(g, 0.0)) }
    pub fn chip_flow<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El { let k = self.chip_list(name, options, now, f); flow(8.0, 8.0, k) }

    /// The four steps from home language to school language, drawn as two bars that trade places.
    pub fn bridge(&mut self) -> El {
        let p = self.p;
        let w = if self.ui.w < 360.0 { 44.0 } else if self.ui.w < 700.0 { 54.0 } else { 60.0 };
        let now = self.state.bridge;
        let kids = (1..=4).map(|n| self.chosen(id(("bridge", n)), n == now, (p.ink, p.ground, p.surface), move |a| a.set_bridge(n), |_| draw(move |d, r| {
            let mut bar = |c: Color, top: f32, h: f32, w: f32| d.fill(Rect::new(r.x, r.y + top, r.w * w, h), 3.0, c);
            match n { 1 => bar(HOME, 2.0, 20.0, 1.0), 2 => { bar(HOME, 1.5, 13.0, 1.0); bar(SCHOOL, 17.5, 5.0, 0.62) } 3 => { bar(HOME, 1.5, 5.0, 0.62); bar(SCHOOL, 9.5, 13.0, 1.0) } _ => bar(SCHOOL, 2.0, 20.0, 1.0) }
        }).size(30.0, 24.0)).size(w, 54.0).named(t(&format!("step.{n}")))).collect();
        row(if self.ui.w < 360.0 { 4.0 } else { 6.0 }, kids)
    }
    pub fn meter(&mut self, name: Id, part: f32, h: f32, radius: f32) -> El { let at = self.ui.anim(name, part, 400.0); let p = self.p; draw(move |d, r| { d.fill(r, radius, p.surface3); d.bar(Rect::new(r.x, r.y, r.w * at, r.h), radius, p.translit.ink) }).full().high(h) }

    /// A field. Its text is `ui.edits[name]`; `typed` is told of every change.
    pub fn field(&mut self, name: Id, label: Option<String>, first: &str, multi: bool, style: Type, typed: impl Fn(&mut App, String) + 'static) -> El {
        let p = self.p;
        self.ui.edit(name, first);
        self.ui.typed.insert(name, Rc::new(move |a, i| { let s = a.ui.edits[&i].text.clone(); typed(a, s) }));
        let mut e = el(Kind::Edit { style, color: p.ink, multi, para: None }, vec![]).full().pad(16.0, 12.0).round(12.0).border(1.5, if self.ui.focus == Some(name) { p.ink } else { p.line });
        e.id = name; e.name = label.clone();
        let h = if multi { let w = self.ui.edits[&name].text.clone(); let n = self.ui.lines(&w, style, name); (n * style.size * style.line + 24.0).max(112.0) } else { 52.0 };
        let e = e.high(h);
        match label { Some(l) if !multi => { let l = self.name(l); col(8.0, vec![l, e]).full() } _ => e }
    }
    pub fn check(&mut self, name: Id, on: bool, label: String, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let mark = stack(if on { vec![icon("check", p.ground, 18.0)] } else { vec![] }).mid().size(26.0, 26.0).fill(if on { p.translit.ink } else { p.surface3 }, 8.0);
        let l = self.body(label).grow();
        row(14.0, vec![mark, l]).align(Side::Start).full().pad(16.0, 16.0).fill(p.surface, 18.0).on(&mut self.ui, name, f)
    }
    pub fn mic_button(&mut self, name: Id, label: String, on: bool, loud: f32, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let (fill, ink) = if on { (p.voice.ink, p.ground) } else { (p.voice.fill, p.voice.ink) };
        let grow = self.ui.anim(id((name, "loud")), 1.0 + loud * 0.6, 90.0);
        let mut m = icon("mic", ink, 24.0); m.scale = grow;
        row(10.0, vec![m, text(label, NAME, ink)]).least(0.0, 48.0).pad(20.0, 10.0).fill(fill, 24.0).on(&mut self.ui, name, f)
    }
    pub fn link(&mut self, name: Id, label: impl Into<String>, style: Type, color: Color, f: impl Fn(&mut App) + 'static) -> El { stack(vec![text(label, style, color).under()]).justify(Side::Mid).least(0.0, 32.0).on(&mut self.ui, name, f) }
}

impl Ui {
    /// How many lines a text takes in a field that was last seen with some width.
    fn lines(&mut self, s: &str, style: Type, name: Id) -> f32 {
        let w = self.hits.iter().find(|h| h.id == name).map_or(400.0, |h| h.rect.w) - 32.0;
        self.fonts.para(s, style, w, usize::MAX).lines.len() as f32
    }
}
