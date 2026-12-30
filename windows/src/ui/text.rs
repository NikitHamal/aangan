//! Letters: shaping, line breaking and glyph pictures. Nepali letters join only inside a word, so words are shaped one
//! at a time and kept.
use super::canvas::{Mask, Rect};
use ab_glyph_rasterizer::{point, Point, Rasterizer};
use rustybuzz::{ttf_parser::{GlyphId, OutlineBuilder}, Face, UnicodeBuffer};
use std::{collections::HashMap, rc::Rc};

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Type { pub size: f32, pub line: f32, pub weight: u8, pub track: f32 }
impl Type {
    const fn new(size: f32, line: f32, weight: u8, track: f32) -> Type { Type { size, line, weight, track } }
    pub fn at(self, size: f32, line: f32) -> Type { Type { size, line, ..self } }
}
pub const TITLE: Type = Type::new(24.0, 1.3, 0, -0.03);
pub const WIDE_TITLE: Type = Type::new(33.0, 1.25, 0, -0.035);
pub const HEAD: Type = Type::new(21.0, 1.32, 0, -0.025);
pub const BODY: Type = Type::new(15.0, 1.55, 1, -0.01);
pub const NAME: Type = Type::new(15.0, 1.4, 2, -0.01);
pub const SMALL: Type = Type::new(14.0, 1.45, 1, -0.01);
pub const LABEL: Type = Type::new(14.0, 1.4, 2, -0.01);
pub const COMPACT: Type = Type::new(12.5, 1.5, 1, -0.01);
pub const COMPACT_ON: Type = Type::new(12.5, 1.5, 2, -0.01);

/// A shaped word. Lengths are parts of the letter size.
pub struct Word { glyphs: Vec<(u16, f32, f32)>, wide: f32, /** where each cluster starts: byte, place */ cuts: Vec<(usize, f32)> }

pub struct Placed { word: Rc<Word>, pub x: f32, pub from: usize, pub to: usize, /** clusters of the word that belong to this line */ cut: (usize, usize), weight: u8 }
pub struct Line { pub words: Vec<Placed>, pub wide: f32, pub from: usize, pub to: usize }
/// Text broken into lines. Places are in the same unit as the letter size.
pub struct Para { pub style: Type, pub lines: Vec<Line>, pub w: f32, pub h: f32 }

impl Para {
    pub fn line_height(&self) -> f32 { self.style.size * self.style.line }
    fn x_of(&self, l: &Line, byte: usize) -> f32 {
        for p in &l.words {
            if byte < p.from { return p.x }
            if byte <= p.to { return p.x + self.within(p, byte) }
        }
        l.wide
    }
    fn within(&self, p: &Placed, byte: usize) -> f32 {
        let base = p.word.cuts.get(p.cut.0).map_or(0.0, |c| c.1);
        let i = p.word.cuts.iter().enumerate().skip(p.cut.0).take(p.cut.1 - p.cut.0).find(|(_, c)| c.0 >= byte - p.from + p.word.cuts[p.cut.0].0).map(|(i, c)| (i, c.1));
        let (n, at) = i.unwrap_or((p.cut.1, p.word.cuts.get(p.cut.1).map_or(p.word.wide, |c| c.1)));
        (at - base) * self.style.size + (n - p.cut.0) as f32 * self.style.track * self.style.size
    }
    /// The boxes around a stretch of the text, one for each line it is on.
    pub fn boxes(&self, from: usize, to: usize) -> Vec<Rect> {
        let h = self.line_height();
        self.lines.iter().enumerate().filter(|(_, l)| l.from < to && l.to > from).map(|(i, l)| { let (a, b) = (self.x_of(l, from.max(l.from)), self.x_of(l, to.min(l.to))); Rect::new(a, i as f32 * h, b - a, h) }).collect()
    }
    /// How long the word is that begins at a byte, without the space behind it.
    fn end_of(&self, from: usize) -> Option<usize> { self.lines.iter().flat_map(|l| &l.words).filter(|w| w.from >= from).map(|w| w.to).next() }
    pub fn word_end(&self, from: usize, most: usize) -> usize { self.end_of(from).map_or(most, |e| e.min(most)) - from }
    /// Line and place of a caret.
    pub fn caret(&self, byte: usize) -> (f32, usize) {
        let i = self.lines.iter().rposition(|l| l.from <= byte).unwrap_or(0);
        self.lines.get(i).map_or((0.0, 0), |l| {
            // After the last word the caret stands behind the spaces that were typed
            let end = l.words.last().map_or(l.from, |p| p.to);
            (if byte > end { l.words.last().map_or(0.0, |p| p.x + self.within(p, p.to)) + (byte - end) as f32 * self.space() } else { self.x_of(l, byte) }, i)
        })
    }
    fn space(&self) -> f32 { SPACE.with(|s| s.get()[self.style.weight as usize]) * self.style.size + self.style.track * self.style.size }
    /// The byte nearest to a point.
    pub fn at(&self, x: f32, y: f32) -> usize {
        let Some(l) = self.lines.get(((y / self.line_height()).max(0.0) as usize).min(self.lines.len().saturating_sub(1))) else { return 0 };
        let mut best = (f32::MAX, l.from);
        for p in &l.words {
            let first = p.word.cuts[p.cut.0].0;
            for i in p.cut.0..=p.cut.1 {
                let byte = if i == p.cut.1 { p.to } else { p.from + p.word.cuts[i].0 - first };
                let d = (p.x + self.within(p, byte) - x).abs();
                if d < best.0 { best = (d, byte) }
            }
        }
        best.1
    }
}

thread_local! { static SPACE: std::cell::Cell<[f32; 4]> = const { std::cell::Cell::new([0.25; 4]) } }

struct Font { face: Face<'static>, unit: f32, up: f32, down: f32 }
type GlyphKey = (u8, u16, u32, u8);

pub struct Fonts { fonts: [Font; 4], words: HashMap<(u8, String), Rc<Word>>, glyphs: HashMap<GlyphKey, Rc<Mask>>, paras: HashMap<(String, [u32; 5], usize, Vec<(usize, usize)>), Rc<Para>> }

struct Pen<'a> { r: &'a mut Rasterizer, k: f32, x: f32, y: f32, at: Point, first: Point }
impl Pen<'_> { fn p(&self, x: f32, y: f32) -> Point { point(self.x + x * self.k, self.y - y * self.k) } }
impl OutlineBuilder for Pen<'_> {
    fn move_to(&mut self, x: f32, y: f32) { self.at = self.p(x, y); self.first = self.at }
    fn line_to(&mut self, x: f32, y: f32) { let p = self.p(x, y); self.r.draw_line(self.at, p); self.at = p }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) { let (c, p) = (self.p(a, b), self.p(x, y)); self.r.draw_quad(self.at, c, p); self.at = p }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) { let (m, n, p) = (self.p(a, b), self.p(c, d), self.p(x, y)); self.r.draw_cubic(self.at, m, n, p); self.at = p }
    fn close(&mut self) { self.r.draw_line(self.at, self.first); self.at = self.first }
}

impl Default for Fonts { fn default() -> Self { Fonts::new() } }

impl Fonts {
    pub fn new() -> Fonts {
        let open = |d: &'static [u8]| { let face = Face::from_slice(d, 0).expect("font"); let unit = face.units_per_em() as f32; Font { up: f32::from(face.ascender()) / unit, down: -f32::from(face.descender()) / unit, unit, face } };
        let mut f = Fonts {
            fonts: [open(include_bytes!("../../../spec/fonts/aangan_light.ttf")), open(include_bytes!("../../../spec/fonts/aangan_regular.ttf")), open(include_bytes!("../../../spec/fonts/aangan_medium.ttf")), open(include_bytes!("../../../spec/fonts/aangan_hand.ttf"))],
            words: HashMap::new(), glyphs: HashMap::new(), paras: HashMap::new(),
        };
        let s = [0, 1, 2, 3].map(|w| f.word(w, " ").wide);
        SPACE.with(|c| c.set(s));
        f
    }

    /// How far below its top a line of letters stands.
    pub fn base(&self, s: Type) -> f32 { let f = &self.fonts[s.weight as usize]; (s.size * s.line - (f.up + f.down) * s.size) / 2.0 + f.up * s.size }

    fn word(&mut self, weight: u8, text: &str) -> Rc<Word> {
        let key = (weight, text.to_string());
        if let Some(w) = self.words.get(&key) { return w.clone() }
        let font = &self.fonts[weight as usize];
        let mut b = UnicodeBuffer::new();
        b.push_str(text);
        b.guess_segment_properties();
        let g = rustybuzz::shape(&font.face, &[], b);
        let (mut x, mut glyphs, mut cuts) = (0.0, Vec::new(), Vec::<(usize, f32)>::new());
        for (i, p) in g.glyph_infos().iter().zip(g.glyph_positions()) {
            if cuts.last().map_or(true, |c| c.0 != i.cluster as usize) { cuts.push((i.cluster as usize, x)) }
            // A letter that the font does not have leaves its room empty
            if i.glyph_id != 0 { glyphs.push((i.glyph_id as u16, x + p.x_offset as f32 / font.unit, p.y_offset as f32 / font.unit)) }
            x += p.x_advance as f32 / font.unit;
        }
        if self.words.len() > 6000 { self.words.clear() }
        let w = Rc::new(Word { glyphs, wide: x, cuts });
        self.words.insert(key, w.clone());
        w
    }

    /// Breaks text into lines no wider than `most`. A text that needs more than `lines` ends in an ellipsis.
    pub fn para(&mut self, text: &str, style: Type, most: f32, lines: usize) -> Rc<Para> { self.para_with(text, style, most, lines, &[], false) }
    /// The same, with stretches of the text in a stronger weight.
    pub fn para_with(&mut self, text: &str, style: Type, most: f32, lines: usize, bold: &[(usize, usize)], fair: bool) -> Rc<Para> {
        let key = (text.to_string(), [style.size, style.line, f32::from(style.weight) + if fair { 8.0 } else { 0.0 }, style.track, most.min(1e6)].map(f32::to_bits), lines, bold.to_vec());
        if let Some(p) = self.paras.get(&key) { return p.clone() }
        let p = Rc::new(if lines == usize::MAX && fair { self.fair(text, style, most + 0.01, bold) } else { self.lay(text, style, most + 0.01, lines, bold) });
        if self.paras.len() > 4000 { self.paras.clear() }
        self.paras.insert(key, p.clone());
        p
    }

    /// Breaks a text so that no line looks forgotten: titles and names have lines of about the same length, and no text ends in one
    /// short word on a line of its own.
    fn fair(&mut self, text: &str, mut style: Type, most: f32, bold: &[(usize, usize)]) -> Para {
        // A title gets a little smaller before a long word of it is cut in two
        if style.weight != 1 {
            let long = text.split_whitespace().map(|x| { let w = self.word(style.weight, x); (w.wide + w.cuts.len() as f32 * style.track) * style.size }).fold(0.0f32, f32::max);
            if long > most && most > 0.68 * long { style.size *= most / long * 0.995 }
        }
        let first = self.lay(text, style, most, usize::MAX, bold);
        let n = first.lines.len();
        if n < 2 || n > 12 || most > 1e5 || text.contains('\n') { return first }
        if n <= 4 && style.weight != 1 {
            let whole = |p: &Para| p.lines.iter().flat_map(|l| &l.words).all(|w| w.cut == (0, w.word.cuts.len()));
            let (mut lo, mut hi, mut best) = (most * 0.4, most, first);
            for _ in 0..7 { let m = (lo + hi) / 2.0; let p = self.lay(text, style, m, usize::MAX, bold); if p.lines.len() == n && p.w <= m && whole(&p) { hi = m; best = p } else { lo = m } }
            return best;
        }
        let poor = |p: &Para| p.lines.last().is_some_and(|l| l.wide < most * 0.3 && l.words.len() < 3);
        if !poor(&first) { return first }
        for k in [0.96, 0.92, 0.88, 0.84, 0.8, 0.75, 0.7] { let p = self.lay(text, style, most * k, usize::MAX, bold); if p.lines.len() > n { break } if !poor(&p) { return p } }
        first
    }
    /// Whether a word stays on the line of the word before it: a danda, a unit after its number, a dot between two names.
    fn clings(before: &str, word: &str) -> bool {
        matches!(word, "।" | "॥" | "?" | "!" | ":" | "·" | "–" | "MB" | "KB" | "एमबी" | "केबी") || matches!(before, "·" | "–") && word.chars().count() < 6
    }

    fn lay(&mut self, text: &str, style: Type, most: f32, max: usize, bold: &[(usize, usize)]) -> Para {
        let size = style.size;
        let gap = self.word(style.weight, " ").wide * size + style.track * size;
        let long = |w: &Word, cut: (usize, usize)| { let at = |i: usize| w.cuts.get(i).map_or(w.wide, |c| c.1); (at(cut.1) - at(cut.0)) * size + (cut.1 - cut.0) as f32 * style.track * size };
        let mut out: Vec<Line> = vec![Line { words: vec![], wide: 0.0, from: 0, to: 0 }];
        let mut from = 0;
        let parts: Vec<&str> = text.split_inclusive([' ', '\n']).collect();
        for (i, part) in parts.iter().copied().enumerate() {
            let word = part.trim_end_matches([' ', '\n']);
            // The room that the words need which must not leave this one
            let (mut tail, mut j) = (0.0, i);
            while !parts[j].ends_with('\n') && j + 1 < parts.len() { let (a, b) = (parts[j].trim_end(), parts[j + 1].trim_end_matches([' ', '\n'])); if !Self::clings(a, b) { break } let w = self.word(style.weight, b); tail += gap + long(&w, (0, w.cuts.len())); j += 1 }
            if !word.is_empty() {
                let weight = if bold.iter().any(|b| b.0 < from + word.len() && b.1 > from) { 2 } else { style.weight };
                let w = self.word(weight, word);
                let mut cut = (0, w.cuts.len());
                loop {
                    let l = out.last_mut().unwrap();
                    let x = l.words.last().map_or(0.0, |p| p.x + long(&p.word, p.cut) + gap * (from - p.to) as f32);
                    let byte = |i: usize| from + w.cuts.get(i).map_or(word.len(), |c| c.0);
                    let whole = long(&w, cut);
                    if x + whole + if whole + tail <= most { tail } else { 0.0 } <= most || (l.words.is_empty() && cut.1 - cut.0 <= 1) {
                        l.wide = x + whole;
                        l.to = byte(cut.1);
                        l.words.push(Placed { word: w.clone(), x, from: byte(cut.0), to: byte(cut.1), cut, weight });
                        if cut.1 == w.cuts.len() { break }
                        cut = (cut.1, w.cuts.len());
                        out.push(Line { words: vec![], wide: 0.0, from: byte(cut.0), to: byte(cut.0) });
                    } else if !l.words.is_empty() { let at = byte(cut.0); out.push(Line { words: vec![], wide: 0.0, from: at, to: at }) }
                    else { while cut.1 > cut.0 + 1 && long(&w, cut) > most { cut.1 -= 1 } }
                }
            }
            from += part.len();
            if part.ends_with('\n') { out.push(Line { words: vec![], wide: 0.0, from, to: from }) }
        }
        if out.len() > max {
            out.truncate(max);
            let dots = self.word(style.weight, "…");
            let l = out.last_mut().unwrap();
            let room = most - dots.wide * size;
            while l.words.len() > 1 && l.wide > room { l.words.pop(); l.wide = l.words.last().map_or(0.0, |p| p.x + long(&p.word, p.cut)) }
            l.words.push(Placed { x: l.wide.min(room.max(0.0)), cut: (0, dots.cuts.len()), word: dots.clone(), from: l.to, to: l.to, weight: style.weight });
            l.wide = l.wide.min(room.max(0.0)) + dots.wide * size;
        }
        let w = out.iter().fold(0.0f32, |m, l| m.max(l.wide));
        Para { style, w, h: out.len() as f32 * size * style.line, lines: out }
    }

    /// Calls `put` with every glyph of a paragraph that stands at x, y and is drawn `k` times as large.
    pub fn glyphs(&mut self, p: &Para, x: f32, y: f32, k: f32, mid: bool, seen: (f32, f32), put: &mut dyn FnMut(&Mask, i32, i32)) {
        let (up, down) = { let f = &self.fonts[p.style.weight as usize]; (f.up, f.down) };
        let (size, line) = (p.style.size * k, p.line_height() * k);
        for (i, l) in p.lines.iter().enumerate() {
            let top = y + i as f32 * line;
            if top + line < seen.0 - line || top > seen.1 + line { continue }
            let base = (top + (line - (up + down) * size) / 2.0 + up * size).round();
            let x = x + if mid { (p.w - l.wide) / 2.0 * k } else { 0.0 };
            for w in &l.words {
                let cuts = &w.word.cuts;
                let (a, b) = (cuts.get(w.cut.0).map_or(0.0, |c| c.1), cuts.get(w.cut.1).map_or(f32::MAX, |c| c.1));
                let mut n = 0;
                for (g, gx, gy) in &w.word.glyphs {
                    if *gx < a - 0.3 && w.cut.0 > 0 || *gx >= b - 1e-4 { continue }
                    while w.cut.0 + n + 1 < w.cut.1 && cuts[w.cut.0 + n + 1].1 <= *gx + 1e-4 { n += 1 }
                    let px = x + w.x * k + (gx - a) * size + n as f32 * p.style.track * size;
                    // Four places inside a pixel are enough for even spacing
                    let sub = ((px - px.floor()) * 4.0) as u8;
                    let m = self.glyph(w.weight, *g, size, sub);
                    if m.w > 0 { put(&m, px.floor() as i32, base as i32 - (gy * size).round() as i32) }
                }
            }
        }
    }

    fn glyph(&mut self, weight: u8, g: u16, size: f32, sub: u8) -> Rc<Mask> {
        let key = (weight, g, (size * 16.0).round() as u32, sub);
        if let Some(m) = self.glyphs.get(&key) { return m.clone() }
        let font = &self.fonts[weight as usize];
        let k = size / font.unit;
        let m = match font.face.glyph_bounding_box(GlyphId(g)) {
            None => Mask { x: 0, y: 0, w: 0, h: 0, a: vec![] },
            Some(b) => {
                let dx = f32::from(sub) / 4.0;
                let (x0, y0) = ((f32::from(b.x_min) * k + dx).floor() - 1.0, (-f32::from(b.y_max) * k).floor() - 1.0);
                let (w, h) = (((f32::from(b.x_max) * k + dx).ceil() - x0 + 1.0) as usize, ((-f32::from(b.y_min) * k).ceil() - y0 + 1.0) as usize);
                let mut r = Rasterizer::new(w, h);
                font.face.outline_glyph(GlyphId(g), &mut Pen { r: &mut r, k, x: dx - x0, y: -y0, at: point(0.0, 0.0), first: point(0.0, 0.0) });
                let mut a = vec![0u8; w * h];
                r.for_each_pixel(|i, v| if let Some(p) = a.get_mut(i) { *p = (v.abs().min(1.0) * 255.0).round() as u8 });
                Mask { x: x0 as i32, y: y0 as i32, w, h, a }
            }
        };
        if self.glyphs.len() > 12000 { self.glyphs.clear() }
        let m = Rc::new(m);
        self.glyphs.insert(key, m.clone());
        m
    }
}

/// Fills a polygon into a mask, for shapes that are not letters.
pub fn polygon(w: usize, h: usize, shapes: &[Vec<(f32, f32)>]) -> Mask {
    let mut r = Rasterizer::new(w, h);
    for s in shapes { for i in 0..s.len() { let (a, b) = (s[i], s[(i + 1) % s.len()]); r.draw_line(point(a.0, a.1), point(b.0, b.1)) } }
    let mut a = vec![0u8; w * h];
    r.for_each_pixel(|i, v| if let Some(p) = a.get_mut(i) { *p = (v.abs().min(1.0) * 255.0).round() as u8 });
    Mask { x: 0, y: 0, w, h, a }
}

/// The outline of a line with round ends and corners, for `polygon`.
pub fn stroke(line: &[(f32, f32)], w: f32) -> Vec<Vec<(f32, f32)>> {
    let r = w / 2.0;
    let n = ((r * 3.0) as usize).clamp(8, 32);
    let dot = |p: (f32, f32)| (0..n).map(|i| { let t = i as f32 / n as f32 * std::f32::consts::TAU; (p.0 + r * t.cos(), p.1 + r * t.sin()) }).collect::<Vec<_>>();
    let mut out = vec![];
    if let Some(p) = line.first() { out.push(dot(*p)) }
    for s in line.windows(2) {
        let (a, b) = (s[0], s[1]);
        let len = (b.0 - a.0).hypot(b.1 - a.1);
        if len < 1e-3 { continue }
        let (nx, ny) = (-(b.1 - a.1) / len * r, (b.0 - a.0) / len * r);
        out.push(vec![(a.0 - nx, a.1 - ny), (b.0 - nx, b.1 - ny), (b.0 + nx, b.1 + ny), (a.0 + nx, a.1 + ny)]);
        out.push(dot(b));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn breaks_lines_between_words() {
        let mut f = Fonts::new();
        let text = "दुखवा थारू डुख कैके डेउखरमे ठोरचे जग्गा जोरले रहे ।";
        let one = f.para(text, BODY, 1e5, 99);
        assert_eq!(one.lines.len(), 1);
        let p = f.para(text, BODY, 160.0, 99);
        assert!(p.lines.len() > 1 && p.lines.iter().all(|l| l.wide <= 160.1));
        assert_eq!(p.lines.iter().flat_map(|l| &l.words).map(|w| &text[w.from..w.to]).collect::<Vec<_>>().join(" "), text);
        assert_eq!(f.para(text, BODY, 160.0, 2).lines.len(), 2);
        // A title gets smaller rather than have a word of it cut in two
        let title = f.para_with("Sudurpashchim Province", TITLE, 130.0, usize::MAX, &[], true);
        assert!(title.lines.len() == 2 && title.lines[0].to >= 13 && title.w <= 130.1);
        // Letters are never cut inside a joined sign
        let long = f.para("क्षेत्रीक्षेत्रीक्षेत्री", BODY, 40.0, 99);
        assert!(long.lines.len() > 1 && long.lines.iter().all(|l| l.to > l.from));
        let from = text.find("डुख").unwrap();
        let b = p.boxes(from, from + "डुख".len());
        assert_eq!(b.len(), 1);
        assert_eq!(p.at(b[0].x + 1.0, b[0].y + 3.0), from);
    }
}
