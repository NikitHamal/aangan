//! The look of the app, as web/js/look.js has it: the logo, the plants of the word garden, and the printed pictures. The pictures are
//! drawn by the code in web/ink and kept ready in web/art/plates; they never carry anything that the words do not say.
use super::{canvas::*, kit::*, *};
use crate::{app::App, store::english};

/// The outlines of an SVG path, as lines. Knows M L H V Q C A Z, large and small, and arcs of circles.
fn outline(d: &str) -> Vec<Vec<(f32, f32)>> {
    let (mut n, mut tokens) = (String::new(), vec![]);
    for c in d.chars() {
        if (c == '-' || c == '.' && n.contains('.') || c == ' ' || c == ',' || c.is_ascii_alphabetic()) && !n.is_empty() { tokens.push(std::mem::take(&mut n)) }
        if c.is_ascii_alphabetic() { tokens.push(c.into()) } else if c != ' ' && c != ',' { n.push(c) }
    }
    if !n.is_empty() { tokens.push(n) }
    let (mut out, mut line, mut at, mut i, mut now) = (vec![], Vec::<(f32, f32)>::new(), (0.0f32, 0.0f32), 0, 'M');
    while i < tokens.len() {
        if let Some(c) = tokens[i].chars().next().filter(char::is_ascii_alphabetic) { now = c; i += 1 }
        let count = match now.to_ascii_uppercase() { 'M' | 'L' => 2, 'H' | 'V' => 1, 'Q' => 4, 'C' => 6, 'A' => 7, _ => 0 };
        let v: Vec<f32> = tokens.iter().skip(i).take(count).map(|t| t.parse().unwrap_or(0.0)).collect();
        i += count;
        if v.len() < count { break }
        let o = if now.is_ascii_lowercase() { at } else { (0.0, 0.0) };
        match now.to_ascii_uppercase() {
            'M' => { if line.len() > 1 { out.push(std::mem::take(&mut line)) } line.clear(); at = (o.0 + v[0], o.1 + v[1]); line.push(at); now = if now == 'm' { 'l' } else { 'L' } }
            'L' => { at = (o.0 + v[0], o.1 + v[1]); line.push(at) }
            'H' => { at.0 = o.0 + v[0]; line.push(at) }
            'V' => { at.1 = o.1 + v[0]; line.push(at) }
            'Q' => { let (c, to) = ((o.0 + v[0], o.1 + v[1]), (o.0 + v[2], o.1 + v[3])); for k in 1..=10 { let t = k as f32 / 10.0; let u = 1.0 - t; line.push((u * u * at.0 + 2.0 * u * t * c.0 + t * t * to.0, u * u * at.1 + 2.0 * u * t * c.1 + t * t * to.1)) } at = to }
            'C' => { let q = |i: usize| (o.0 + v[i], o.1 + v[i + 1]); let (a, b, to) = (q(0), q(2), q(4)); for k in 1..=12 { let t = k as f32 / 12.0; let u = 1.0 - t; let f = |s: f32, a: f32, b: f32, e: f32| u * u * u * s + 3.0 * u * u * t * a + 3.0 * u * t * t * b + t * t * t * e; line.push((f(at.0, a.0, b.0, to.0), f(at.1, a.1, b.1, to.1))) } at = to }
            'A' => {
                let to = (o.0 + v[5], o.1 + v[6]);
                let (dx, dy) = (to.0 - at.0, to.1 - at.1);
                let len = dx.hypot(dy).max(1e-4);
                let r = v[0].max(len / 2.0);
                let high = (r * r - len * len / 4.0).max(0.0).sqrt() * if (v[3] != 0.0) == (v[4] != 0.0) { -1.0 } else { 1.0 };
                let mid = ((at.0 + to.0) / 2.0 - dy / len * high, (at.1 + to.1) / 2.0 + dx / len * high);
                let from = (at.1 - mid.1).atan2(at.0 - mid.0);
                let mut turn = (to.1 - mid.1).atan2(to.0 - mid.0) - from;
                let full = std::f32::consts::TAU;
                if v[4] != 0.0 { if turn < 0.0 { turn += full } } else if turn > 0.0 { turn -= full }
                for k in 1..=16 { let a = from + turn * k as f32 / 16.0; line.push((mid.0 + r * a.cos(), mid.1 + r * a.sin())) }
                at = to;
            }
            _ => { if let Some(f) = line.first().copied() { at = f; out.push(std::mem::take(&mut line)); line.push(at) } }
        }
    }
    if line.len() > 1 { out.push(line) }
    out
}

/// The logo: the letter a, made of a yard wall, an open book and the sun.
pub fn logo(size: f32, p: &Palette) -> El {
    thread_local! { static PARTS: Vec<Vec<Vec<(f32, f32)>>> = ["M26 59V41A15 15 0 0 1 41 26H59A15 15 0 0 1 74 41V59H90V40A30 30 0 0 0 60 10H40A30 30 0 0 0 10 40V59Z", "M10 56C25 51.5 42 52.5 48.7 63.3V90H40A30 30 0 0 1 10 60ZM90 56C75 51.5 58 52.5 51.3 63.3V90H84A6 6 0 0 0 90 84Z", "M38.5 43.5a11.5 11.5 0 1 0 23 0a11.5 11.5 0 1 0 -23 0z"].iter().map(|d| outline(d)).collect() }
    let ink = [p.wall_red, p.book, p.sun];
    draw(move |d, r| PARTS.with(|all| { let k = r.w / 100.0; for (part, c) in all.iter().zip(ink) { for s in part { d.shape(&[s.iter().map(|q| (r.x + q.0 * k, r.y + q.1 * k)).collect()], c) } } })).size(size, size)
}

/// How often a saved word was remembered, as a plant: a seed, then a leaf more each time, then a flower.
pub fn sprout(step: usize, w: f32, p: &Palette) -> El {
    let top = 42.0 - step as f32 * 6.4;
    let mut parts: Vec<(Color, Vec<Vec<(f32, f32)>>)> = vec![];
    let stem = outline(&format!("M24 46Q{} {} 24 {top}", if step % 2 == 1 { 21 } else { 27 }, (46.0 + top) / 2.0)).remove(0);
    for i in 0..=step.min(4) {
        let (y, s, r) = (41.0 - i as f32 * 6.2, if i % 2 == 1 { 1.0 } else { -1.0 }, 11.0 - i as f32);
        parts.push((rgb(0x3F9D6D), outline(&format!("M24 {y}q{} {} {} {}q{} {} {} {}z", s * r * 0.3, -r * 0.8, s * r, -r * 0.72, -s * r * 0.1, r * 0.86, -s * r, r * 0.72))));
    }
    let dot = |x: f32, y: f32, r: f32| outline(&format!("M{} {y}a{r} {r} 0 1 0 {} 0a{r} {r} 0 1 0 {} 0z", x - r, 2.0 * r, -2.0 * r));
    if step >= 5 { for i in 0..6 { let a = i as f32 * std::f32::consts::PI / 3.0; parts.push((p.wall_red, dot(24.0 + 4.6 * a.cos(), top + 4.6 * a.sin(), 3.4))) } }
    if step > 3 { parts.push((p.sun, dot(24.0, top, 3.0))) }
    parts.push((p.wall_red, outline("M12 45h24v5h-2l-2.4 12h-15.2l-2.4 -12h-2z")));
    draw(move |d, r| {
        let k = r.w / 48.0;
        let on = |l: &[(f32, f32)]| l.iter().map(|q| (r.x + q.0 * k, r.y + q.1 * k)).collect::<Vec<_>>();
        d.line(&on(&stem), 2.4 * k, rgb(0x2F8A5D));
        for (c, all) in &parts { for s in all { d.shape(&[on(s)], *c) } }
    }).size(w, w * 64.0 / 48.0)
}

macro_rules! kept { ($($n:literal),*) => { fn kept(name: &str, dark: bool) -> &'static [u8] { match (name, dark) { $(($n, false) => include_bytes!(concat!("../../../web/art/plates/", $n, "-light.webp")), ($n, true) => include_bytes!(concat!("../../../web/art/plates/", $n, "-dark.webp")),)*
    // The courtyard for a tall place, with its shade thinned out where the drawing is cut at its sides
    ("yard-tall", false) => include_bytes!("../../art/yard-tall-light.webp"), ("yard-tall", true) => include_bytes!("../../art/yard-tall-dark.webp"), _ => &[] } } } }
kept!("b-scan", "b-file", "b-link", "b-write", "c-water", "c-place", "c-parts", "growing-en", "growing-ne", "t-dict");

impl App {
    /// One of the printed pictures, as large as its place allows.
    pub fn plate(&self, name: &'static str) -> El {
        let name = if name == "growing" { if english() { "growing-en" } else { "growing-ne" } } else { name };
        let dark = self.ui.dark;
        picture(Pic { key: format!("plate/{name}/{dark}"), read: Arc::new(move || Some(kept(name, dark).to_vec())), crop: false }).tall()
    }
    /// The round sign that starts the main thing of a screen.
    pub fn disc(&mut self, name: Id, mark: &'static str, label: String, gold: bool, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        let (fill, ink) = if gold { (ACTION, WHITE) } else { (p.ground, p.ink) };
        let e = stack(vec![icon(mark, ink, 24.0)]).mid().size(56.0, 56.0).fill(fill, 28.0).named(label);
        if gold { e.border(1.0, GOLD) } else { e }.on(&mut self.ui, name, f)
    }
    /// Things to choose from, side by side.
    pub fn tiles(&mut self, all: Vec<El>) -> El {
        let two = all.len() > 1;
        let odd = all.len() % 2 == 1;
        let mut all = all;
        let last = if two && odd { all.pop() } else { None };
        let mut out = vec![grid(if two { 2 } else { 1 }, 6.0, 6.0, all).full()];
        out.extend(last.map(El::full));
        col(6.0, out).full()
    }
    pub fn tile(&mut self, mark: &'static str, label: impl Into<String>, danger: bool, f: impl Fn(&mut App) + 'static) -> El {
        let (p, label, wide): (Palette, String, bool) = (self.p, label.into(), self.ui.wide());
        let words = text(label.clone(), LABEL, p.ink);
        let e = if wide { row(12.0, vec![icon(mark, p.ink, 22.0), words.grow()]).full().least(0.0, 60.0).pad(16.0, 10.0) } else { col(12.0, vec![icon(mark, p.ink, 22.0), words]).justify(Side::Between).full().least(0.0, 84.0).pad(14.0, 13.0) };
        e.fill(if danger { p.red.fill } else { p.surface }, 16.0).on(&mut self.ui, id(("tile", mark, label)), f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn draws_circles_and_lines() {
        let l = outline("M10 10h20v5a4 4 0 1 0 8 0z");
        assert_eq!(l.len(), 1);
        assert!(l[0].iter().any(|p| (p.0 - 34.0).abs() < 0.6 && (p.1 - 19.0).abs() < 0.2), "{l:?}");
        assert_eq!(outline("M1 2l3 -4-5.5.5").remove(0), vec![(1.0, 2.0), (4.0, -2.0), (-1.5, -1.5)]);
    }
}
