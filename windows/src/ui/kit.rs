//! Colours and controls: web/css/tokens.css and app.css in Rust. docs/design.md explains them.
use super::{canvas::*, text::*, *};
use crate::app::App;

#[derive(Clone, Copy)] pub struct Tone { pub fill: Color, pub ink: Color, pub tide: Color }
/// A coloured ground for something you can pick up, and the deeper colour of its fold or its spine.
#[derive(Clone, Copy)] pub struct Paper { pub fill: Color, pub deep: Color }
#[derive(Clone, Copy)] pub struct Palette { pub ground: Color, pub surface: Color, pub surface2: Color, pub surface3: Color, pub ink: Color, pub second: Color, pub third: Color, pub line: Color, pub strong: Color, pub accent: Color, pub select: Color, pub scrim: Color, pub wall: Color, pub translit: Tone, pub voice: Tone, pub recognition: Tone, pub indigo: Tone,
    pub blue: Paper, pub red: Paper, pub green: Paper, pub amber: Paper, pub pink: Paper, /** white paper */ pub sheet: Color, pub wood: Color, pub wall_red: Color, pub book: Color, pub sun: Color }

const fn tone(fill: u32, ink: u32, tide: u32) -> Tone { Tone { fill: rgb(fill), ink: rgb(ink), tide: rgb(tide) } }
const fn paper(fill: u32, deep: u32) -> Paper { Paper { fill: rgb(fill), deep: rgb(deep) } }
const LIGHT: Palette = Palette { ground: rgb(0xFFFFFF), surface: rgb(0xF6F6F8), surface2: rgb(0xEDEDF1), surface3: rgb(0xDEDFE5), ink: rgb(0x16120E), second: rgb(0x484951), third: rgb(0x676873), line: rgb(0xDEDFE5), strong: rgb(0xC3C5CE), accent: rgb(0xC4391D), select: rgb(0xF7D58E), scrim: Color(0x16120E, 0.42), wall: rgb(0xFFFFFF),
    translit: tone(0xE4F0E3, 0x2C6741, 0xBFDFC1), voice: tone(0xFBE5E6, 0xA3384E, 0xF5C3D0), recognition: tone(0xFCF0D5, 0x9A5E08, 0xF7DC9C), indigo: tone(0xDDE5F8, 0x1C3276, 0xC3D1F3),
    blue: paper(0xE8EDFA, 0xC6D3F6), red: paper(0xFCE6E6, 0xF8C4C8), green: paper(0xE4F0E3, 0xBFDFC1), amber: paper(0xFCF0D5, 0xF7DC9C), pink: paper(0xFBE5EA, 0xF5C3D0), sheet: rgb(0xFFFFFF), wood: rgb(0xC98B4A), wall_red: rgb(0xD01F42), book: rgb(0x1F3C9F), sun: rgb(0xE4993A) };
const NIGHT: Palette = Palette { ground: rgb(0x0B0C10), surface: rgb(0x17181E), surface2: rgb(0x212229), surface3: rgb(0x30323B), ink: rgb(0xF4EFE7), second: rgb(0xC6C7CD), third: rgb(0xA6A8B4), line: rgb(0x32343E), strong: rgb(0x4A4C58), accent: rgb(0xF07454), select: rgb(0x6B4B12), scrim: Color(0x000000, 0.6), wall: rgb(0xFBF8F3),
    translit: tone(0x162419, 0x9AD2A8, 0x234A30), voice: tone(0x2D1A20, 0xF3A8B8, 0x56273A), recognition: tone(0x2C2311, 0xF1C267, 0x4F3B14), indigo: tone(0x1E2C4E, 0xB4CBFF, 0x2B4070),
    blue: paper(0x141A2E, 0x24335F), red: paper(0x2A1519, 0x57202B), green: paper(0x142218, 0x234A30), amber: paper(0x2A2111, 0x4F3B14), pink: paper(0x2B181F, 0x56273A), sheet: rgb(0x1C1D24), wood: rgb(0x6D4A26), wall_red: rgb(0xF43F63), book: rgb(0x4D74EA), sun: rgb(0xF4B04B) };
/// Habre's board is a blackboard by day too.
pub const SLATE: Palette = Palette { ground: rgb(0x1C3A30), surface: rgb(0x1C3A30), surface2: rgb(0x33503F), surface3: rgb(0x446152), ink: rgb(0xF4F1E8), second: rgb(0xCDD8CF), third: rgb(0xA9BAB0), line: rgb(0x52695F), wood: rgb(0xC98B4A), ..NIGHT };
pub const fn palette(dark: bool) -> Palette { if dark { NIGHT } else { LIGHT } }
impl Palette { /** the ground of everything that is Habre's */ pub fn indigo_paper(&self) -> Paper { Paper { fill: self.indigo.fill, deep: self.indigo.tide } } }
pub const ACTION: Color = rgb(0x171411);
pub const GOLD: Color = rgb(0xC08B33);
pub const HOME: Color = rgb(0x4FA96A);
pub const SCHOOL: Color = rgb(0xE6A52E);
/// Light on a picture of a page.
pub const LIT: Color = Color(0xE6A52E, 0.302);
pub const WHITE: Color = rgb(0xFFFFFF);

#[derive(Clone, Copy, PartialEq)] pub enum Btn { Plain, Gold, Quiet, Danger, Bare, Voice }

/// How a field looks and starts.
pub struct Field { pub name: String, pub hint: String, pub first: String, pub multi: bool, pub hide: bool, /** without a frame, in a box that has one */ pub bare: bool, /** room at its end for signs */ pub room: f32, pub style: Type, pub least: f32, pub most: f32, pub enter: Option<Act> }
impl Default for Field { fn default() -> Field { Field { name: String::new(), hint: String::new(), first: String::new(), multi: false, hide: false, bare: false, room: 0.0, style: BODY, least: 50.0, most: f32::MAX, enter: None } } }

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
        let (fill, ink) = match look { Btn::Plain => (p.surface2, p.ink), Btn::Gold => (ACTION, WHITE), Btn::Quiet => (CLEAR, p.second), Btn::Danger => (p.accent, p.ground), Btn::Bare => (p.ground, p.ink), Btn::Voice => (p.voice.fill, p.voice.ink) };
        let mut kids: Vec<El> = mark.map(|m| icon(m, ink, 20.0)).into_iter().collect();
        kids.push(text(label, LABEL, ink));
        let b = row(9.0, kids).justify(Side::Mid).least(0.0, 46.0).pad(if look == Btn::Quiet { 14.0 } else { 20.0 }, 8.0).fill(fill, 23.0);
        if look == Btn::Gold { b.border(1.0, GOLD) } else { b }.on(&mut self.ui, name, f)
    }
    pub fn round(&mut self, name: Id, mark: &'static str, label: impl Into<String>, size: f32, look: Option<Btn>, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let b = stack(vec![icon(mark, if look == Some(Btn::Gold) { WHITE } else { p.ink }, 24.0)]).mid().size(size, size).fill(match look { Some(Btn::Gold) => ACTION, Some(_) => p.surface2, None => CLEAR }, size / 2.0).named(label);
        if look == Some(Btn::Gold) { b.border(1.0, GOLD) } else { b }.on(&mut self.ui, name, f)
    }
    /// The chosen one of a few is filled and rounder. `make` draws the inside in the colour it is given.
    pub fn chosen(&mut self, name: Id, on: bool, tone: (Color, Color, Color), f: impl Fn(&mut App) + 'static, make: impl FnOnce(Color) -> El) -> El {
        let shape = self.ui.anim(id((name, "shape")), f32::from(on), 350.0);
        let color = self.ui.anim(id((name, "color")), f32::from(on), 160.0);
        let rest = self.p.ink;
        stack(vec![make(rest.mix(tone.1, color))]).mid().fill(tone.2.mix(tone.0, color), 18.0 + 6.0 * shape).on(&mut self.ui, name, f)
    }
    pub fn segments<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
        let f = Rc::new(f);
        let p = self.p;
        // On a narrow window the choices stand closer, so that none of them is cut
        let n = options.len() as f32;
        let words: f32 = options.iter().map(|o| self.ui.fonts.para(&o.1, LABEL, 1e5, 1).w).sum();
        let pad = ((self.ui.w - 46.0 - 2.0 * (n - 1.0) - words) / (2.0 * n)).clamp(5.0, 15.0);
        let kids = options.into_iter().enumerate().map(|(i, (v, label))| { let (on, f) = (v == *now, f.clone()); self.chosen(id((name, i)), on, (p.ink, p.ground, CLEAR), move |a| f(a, v.clone()), |ink| text(label, if on { LABEL } else { SMALL }, ink)).pad(pad, 0.0).least(44.0, 44.0) }).collect();
        across(name, row(2.0, kids).pad(3.0, 3.0)).fill(p.ground, 25.0).border(1.0, p.line)
    }
    fn chip_list<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> Vec<El> {
        let f = Rc::new(f);
        let p = self.p;
        options.into_iter().enumerate().map(|(i, (v, label))| { let (on, f) = (v == *now, f.clone()); self.chosen(id((name, i)), on, (p.recognition.fill, p.recognition.ink, p.surface), move |a| f(a, v.clone()), |ink| text(label, if on { LABEL } else { SMALL }, ink)).pad(16.0, 0.0).least(0.0, 44.0) }).collect()
    }
    pub fn chips<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El { let k = self.chip_list(name, options, now, f); across(name, row(8.0, k)) }
    pub fn chip_flow<T: Clone + PartialEq + 'static>(&mut self, name: Id, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El { let k = self.chip_list(name, options, now, f); flow(8.0, 8.0, k) }

    pub fn meter(&mut self, name: Id, part: f32, h: f32, radius: f32) -> El { let at = self.ui.anim(name, part, 400.0); let p = self.p; draw(move |d, r| { d.fill(r, radius, p.surface3); d.bar(Rect::new(r.x, r.y, r.w * at, r.h), radius, p.translit.ink) }).full().high(h) }

    /// A field. Its text is `ui.edits[name]`; `typed` is told of every change, and `enter` of the Enter key.
    pub fn field(&mut self, name: Id, f: Field, typed: impl Fn(&mut App, String) + 'static) -> El {
        let p = self.p;
        self.ui.edit(name, &f.first);
        self.ui.typed.insert(name, Rc::new(move |a, i| { let s = a.ui.edits[&i].text.clone(); typed(a, s) }));
        match f.enter { Some(x) => { self.ui.enters.insert(name, x); } None => { self.ui.enters.remove(&name); } }
        let color = self.ui.anim(id((name, "line")), f32::from(self.ui.focus == Some(name)), 160.0);
        let mut e = el(Kind::Edit { style: f.style, color: p.ink, multi: f.multi, hide: f.hide, hint: f.hint }, vec![]).full();
        e = if f.bare { e.pad(4.0, 10.0) } else { e.pads([18.0, 10.0, 18.0 + f.room, 10.0]).fill(p.sheet, if f.multi { 18.0 } else { 25.0 }).border(1.0, p.line.mix(p.ink, color)) };
        e.id = name; e.name = Some(f.name);
        let h = if f.multi { let w = self.ui.edits[&name].text.clone(); (self.ui.lines(&w, f.style, name) * f.style.size * f.style.line + 20.0).clamp(f.least, f.most) } else { f.least };
        e.high(h)
    }
    pub fn check(&mut self, name: Id, on: bool, label: String, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let mark = stack(if on { vec![icon("check", p.ground, 18.0)] } else { vec![] }).mid().size(26.0, 26.0).fill(if on { p.ink } else { p.surface3 }, 8.0);
        let l = text(label, SMALL, p.ink).grow();
        row(12.0, vec![mark, l]).align(Side::Start).full().least(0.0, 44.0).pad(0.0, 6.0).on(&mut self.ui, name, f)
    }
    pub fn link(&mut self, name: Id, label: impl Into<String>, style: Type, color: Color, f: impl Fn(&mut App) + 'static) -> El { stack(vec![text(label, style, color).under()]).justify(Side::Mid).least(0.0, 44.0).on(&mut self.ui, name, f) }
}

impl Ui {
    /// How many lines a text takes in a field that was last seen with some width.
    fn lines(&mut self, s: &str, style: Type, name: Id) -> f32 {
        let w = self.hits.iter().find(|h| h.id == name).map_or(400.0, |h| h.rect.w) - 36.0;
        self.fonts.para(s, style, w, usize::MAX).lines.len() as f32
    }
}
