//! Pixels: rectangles, rounded corners, masks and pictures, drawn by the processor so that every computer can.

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Color(pub u32, pub f32);
pub const fn rgb(v: u32) -> Color { Color(v, 1.0) }
pub const CLEAR: Color = Color(0, 0.0);
impl Color {
    pub fn fade(self, a: f32) -> Color { Color(self.0, self.1 * a) }
    pub fn mix(self, to: Color, k: f32) -> Color {
        if k <= 0.0 { return self }
        if k >= 1.0 { return to }
        // A clear colour takes the other one's hue, so that it fades instead of turning grey
        let (a, b) = (if self.1 == 0.0 { to.0 } else { self.0 }, if to.1 == 0.0 { self.0 } else { to.0 });
        let m = |s: u32| { let (x, y) = ((a >> s & 255) as f32, (b >> s & 255) as f32); ((x + (y - x) * k).round() as u32) << s };
        Color(m(16) | m(8) | m(0), self.1 + (to.1 - self.1) * k)
    }
}

#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Rect { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }
impl Rect {
    pub fn new(x: f32, y: f32, w: f32, h: f32) -> Rect { Rect { x, y, w, h } }
    pub fn r(&self) -> f32 { self.x + self.w }
    pub fn b(&self) -> f32 { self.y + self.h }
    pub fn has(&self, x: f32, y: f32) -> bool { x >= self.x && x < self.r() && y >= self.y && y < self.b() }
    pub fn meet(&self, o: &Rect) -> Rect { let (x, y) = (self.x.max(o.x), self.y.max(o.y)); Rect::new(x, y, (self.r().min(o.r()) - x).max(0.0), (self.b().min(o.b()) - y).max(0.0)) }
    pub fn grow(&self, d: f32) -> Rect { Rect::new(self.x - d, self.y - d, self.w + 2.0 * d, self.h + 2.0 * d) }
    pub fn empty(&self) -> bool { self.w <= 0.0 || self.h <= 0.0 }
    /// On whole pixels, so that edges are sharp.
    pub fn snap(&self) -> Rect { let (x, y) = (self.x.round(), self.y.round()); Rect::new(x, y, self.r().round() - x, self.b().round() - y) }
}

/// Coverage from 0 to 255, for a letter or an icon.
pub struct Mask { pub x: i32, pub y: i32, pub w: usize, pub h: usize, pub a: Vec<u8> }

/// 0xAARRGGBB, with colour already multiplied by alpha.
pub struct Bitmap { pub w: usize, pub h: usize, pub px: Vec<u32> }

fn over(d: u32, s: u32, k: u32) -> u32 {
    // k is 0..=256 on top of the source's own alpha
    let half = |v: u32, m: u32| ((v & 0x00FF_00FF) * m >> 8) & 0x00FF_00FF;
    let s = half(s, k) | half(s >> 8, k) << 8;
    let rest = 256 - ((s >> 24) + (s >> 31));
    s + (half(d, rest) | half(d >> 8, rest) << 8)
}

impl Bitmap {
    pub fn new(w: usize, h: usize) -> Bitmap { Bitmap { w, h, px: vec![0; w * h] } }
    pub fn from_rgba(w: usize, h: usize, d: &[u8]) -> Bitmap {
        Bitmap { w, h, px: d.chunks_exact(4).map(|p| { let a = u32::from(p[3]); let m = |v: u8| (u32::from(v) * a + 127) / 255; a << 24 | m(p[0]) << 16 | m(p[1]) << 8 | m(p[2]) }).collect() }
    }
    /// A smaller or larger copy of a part. Every source pixel counts when it shrinks.
    pub fn scaled(&self, from: Rect, w: usize, h: usize) -> Bitmap {
        let (w, h) = (w.max(1), h.max(1));
        // For each target place: the source pixels under it and their weights, which add up to 256
        let plan = |at: f32, len: f32, n: usize, most: usize| -> Vec<(usize, Vec<u32>)> {
            let step = len / n as f32;
            (0..n).map(|i| {
                let (mid, r) = (at + (i as f32 + 0.5) * step, (step / 2.0).max(0.5) + 0.5);
                let a = (mid - r).floor().max(0.0) as usize;
                let b = ((mid + r).ceil() as usize).min(most).max(a + 1);
                let mut ws: Vec<f32> = (a..b).map(|p| (r - (p as f32 + 0.5 - mid).abs()).clamp(0.0, 1.0)).collect();
                let sum: f32 = ws.iter().sum();
                if sum <= 0.0 { ws[0] = 1.0 }
                let k = 256.0 / sum.max(1e-6);
                let mut out: Vec<u32> = ws.iter().map(|v| (v * k).round() as u32).collect();
                if sum <= 0.0 { out[0] = 256 }
                let off = 256 - out.iter().sum::<u32>() as i32;
                let big = (0..out.len()).max_by_key(|&j| out[j]).unwrap();
                out[big] = (out[big] as i32 + off) as u32;
                (a.min(most - 1), out)
            }).collect()
        };
        let (xs, ys) = (plan(from.x, from.w, w, self.w), plan(from.y, from.h, h, self.h));
        let first = ys[0].0;
        let last = ys.iter().map(|y| y.0 + y.1.len()).max().unwrap().min(self.h);
        let mut mid = vec![[0u16; 4]; w * (last - first)];
        for (row, y) in mid.chunks_exact_mut(w).zip(first..last) {
            let src = &self.px[y * self.w..(y + 1) * self.w];
            for (d, (a, ws)) in row.iter_mut().zip(&xs) {
                let mut s = [0u32; 4];
                for (p, k) in src[*a..].iter().zip(ws) { for (c, v) in s.iter_mut().enumerate() { *v += (p >> (c * 8) & 255) * k } }
                *d = s.map(|v| v as u16);
            }
        }
        let mut out = Bitmap::new(w, h);
        for (row, (a, ws)) in out.px.chunks_exact_mut(w).zip(&ys) {
            for (x, d) in row.iter_mut().enumerate() {
                let mut s = [0u32; 4];
                for (j, k) in ws.iter().enumerate() { if let Some(p) = mid.get((a - first + j) * w + x) { for c in 0..4 { s[c] += u32::from(p[c]) * k } } }
                *d = (0..4).fold(0, |v, c| v | ((s[c] + 32768) >> 16).min(255) << (c * 8));
            }
        }
        out
    }
}

pub struct Canvas { pub w: usize, pub h: usize, pub px: Vec<u32>, pub clip: Rect }

impl Canvas {
    pub fn new(w: usize, h: usize) -> Canvas { Canvas { w, h, px: vec![0; w * h], clip: Rect::new(0.0, 0.0, w as f32, h as f32) } }

    fn span(&self, r: Rect) -> Option<(usize, usize, usize, usize)> {
        let c = r.meet(&self.clip).meet(&Rect::new(0.0, 0.0, self.w as f32, self.h as f32));
        if c.empty() { return None }
        Some((c.x.floor() as usize, c.y.floor() as usize, (c.r().ceil() as usize).min(self.w), (c.b().ceil() as usize).min(self.h)))
    }

    /// Rounded rectangle; the first radius is for the top corners and the second for the bottom ones.
    pub fn fill(&mut self, r: Rect, radius: [f32; 2], c: Color) {
        let Some((x0, y0, x1, y1)) = self.span(r) else { return };
        if c.1 <= 0.004 { return }
        let most = r.w.min(r.h) / 2.0;
        let radius = radius.map(|v| v.min(most));
        let (k, color) = ((c.1 * 256.0).round() as u32, 0xFF00_0000 | c.0);
        for y in y0..y1 {
            let row = &mut self.px[y * self.w..(y + 1) * self.w];
            let (cut, soft) = edge(r, radius, y as f32 + 0.5);
            let (a, b) = ((r.x + cut).max(x0 as f32), (r.r() - cut).min(x1 as f32));
            let (a, b) = if soft { ((a + 1.0).ceil() as usize, (b - 1.0).floor().max(0.0) as usize) } else { (a.ceil() as usize, b.floor().max(0.0) as usize) };
            let (a, b) = (a.clamp(x0, x1), b.clamp(x0, x1).max(a.clamp(x0, x1)));
            for x in (x0..a).chain(b..x1) { let v = cover(r, radius, x as f32 + 0.5, y as f32 + 0.5); if v > 0.0 { row[x] = over(row[x], color, (v * k as f32) as u32) } }
            // The edge rows of a rectangle that does not end on a whole pixel
            let v = (y as f32 + 1.0 - r.y).min(r.b() - y as f32).clamp(0.0, 1.0);
            let k = (v * k as f32) as u32;
            if k >= 256 { row[a..b].fill(color) } else { for p in &mut row[a..b] { *p = over(*p, color, k) } }
        }
    }

    pub fn frame(&mut self, r: Rect, radius: f32, width: f32, c: Color) {
        let Some((x0, y0, x1, y1)) = self.span(r) else { return };
        let (outer, inner) = (radius.min(r.w.min(r.h) / 2.0), r.grow(-width));
        let within = (outer - width).max(0.0);
        for y in y0..y1 {
            let side = outer.max(width).ceil() as usize + 1;
            let fy = y as f32 + 0.5;
            let whole = fy < r.y + side as f32 || fy > r.b() - side as f32;
            let left = ((r.x as usize + side).min(x1)).max(x0);
            let right = ((r.r() as usize).saturating_sub(side)).clamp(left, x1);
            let middle = if whole { left..right } else { left..left };
            for x in (x0..left).chain(middle).chain(right..x1) {
                let fx = x as f32 + 0.5;
                let v = cover(r, [outer; 2], fx, fy) - cover(inner, [within; 2], fx, fy);
                if v > 0.0 { let p = &mut self.px[y * self.w + x]; *p = over(*p, 0xFF00_0000 | c.0, (v * c.1 * 256.0) as u32) }
            }
        }
    }

    pub fn mask(&mut self, m: &Mask, x: i32, y: i32, c: Color) {
        let (x, y) = (x + m.x, y + m.y);
        let Some((x0, y0, x1, y1)) = self.span(Rect::new(x as f32, y as f32, m.w as f32, m.h as f32)) else { return };
        let k = (c.1 * 257.0) as u32;
        let color = 0xFF00_0000 | c.0;
        for yy in y0..y1 {
            let src = &m.a[(yy as i32 - y) as usize * m.w..];
            for xx in x0..x1 {
                let a = u32::from(src[(xx as i32 - x) as usize]);
                if a > 0 { let p = &mut self.px[yy * self.w + xx]; *p = over(*p, color, (a * k) >> 8) }
            }
        }
    }

    /// A picture at its own size when `r` has that size, else stretched.
    pub fn picture(&mut self, b: &Bitmap, r: Rect, radius: f32, alpha: f32) {
        let Some((x0, y0, x1, y1)) = self.span(r) else { return };
        let k = (alpha * 256.0).round() as u32;
        if k == 0 || b.w == 0 || b.h == 0 { return }
        let same = (r.w - b.w as f32).abs() < 1.0 && (r.h - b.h as f32).abs() < 1.0;
        let radius = radius.min(r.w.min(r.h) / 2.0);
        for y in y0..y1 {
            let fy = y as f32 + 0.5;
            let corner = radius > 0.0 && (fy < r.y + radius || fy > r.b() - radius);
            let row = &mut self.px[y * self.w..(y + 1) * self.w];
            if same {
                let sy = ((y as f32 - r.y.round()) as usize).min(b.h - 1);
                let off = r.x.round() as i64;
                let src = &b.px[sy * b.w..(sy + 1) * b.w];
                for (x, d) in row.iter_mut().enumerate().take(x1).skip(x0) {
                    let s = src[((x as i64 - off).max(0) as usize).min(b.w - 1)];
                    let k = if corner { (cover(r, [radius; 2], x as f32 + 0.5, fy) * k as f32) as u32 } else { k };
                    *d = if k == 256 && s >> 24 == 255 { s } else { over(*d, s, k) };
                }
            } else {
                let v = ((fy - r.y) / r.h * b.h as f32 - 0.5).clamp(0.0, b.h as f32 - 1.0);
                let (r0, fv) = (v as usize, ((v.fract()) * 256.0) as u32);
                let (a, c) = (&b.px[r0 * b.w..], &b.px[(r0 + 1).min(b.h - 1) * b.w..]);
                for (x, d) in row.iter_mut().enumerate().take(x1).skip(x0) {
                    let u = ((x as f32 + 0.5 - r.x) / r.w * b.w as f32 - 0.5).clamp(0.0, b.w as f32 - 1.0);
                    let (i, fu) = (u as usize, (u.fract() * 256.0) as u32);
                    let j = (i + 1).min(b.w - 1);
                    let s = blend(blend(a[i], a[j], fu), blend(c[i], c[j], fu), fv);
                    let k = if corner { (cover(r, [radius; 2], x as f32 + 0.5, fy) * k as f32) as u32 } else { k };
                    *d = over(*d, s, k);
                }
            }
        }
    }
}

fn blend(a: u32, b: u32, k: u32) -> u32 {
    let f = |a: u32, b: u32| ((a & 0x00FF_00FF) * (256 - k) + (b & 0x00FF_00FF) * k) >> 8 & 0x00FF_00FF;
    f(a, b) | f(a >> 8, b >> 8) << 8
}

/// How far in a row starts, and whether its ends are curved.
fn edge(r: Rect, radius: [f32; 2], y: f32) -> (f32, bool) {
    let (d, rad) = if y < r.y + radius[0] { (r.y + radius[0] - y, radius[0]) } else if y > r.b() - radius[1] { (y - r.b() + radius[1], radius[1]) } else { return (0.0, false) };
    if rad <= 0.0 { return (0.0, false) }
    (rad - (rad * rad - d * d).max(0.0).sqrt(), true)
}

/// How much of the pixel around a point is inside a rounded rectangle.
fn cover(r: Rect, radius: [f32; 2], x: f32, y: f32) -> f32 {
    let rad = if y < r.y + r.h / 2.0 { radius[0] } else { radius[1] };
    let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    let (qx, qy) = ((x - cx).abs() - r.w / 2.0 + rad, (y - cy).abs() - r.h / 2.0 + rad);
    if rad <= 0.0 { return (0.5 - qx).clamp(0.0, 1.0) * (0.5 - qy).clamp(0.0, 1.0) }
    let d = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt() + qx.max(qy).min(0.0) - rad;
    (0.5 - d).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fills_and_scales() {
        let mut c = Canvas::new(40, 40);
        c.fill(Rect::new(0.0, 0.0, 40.0, 40.0), [0.0; 2], rgb(0xFFFFFF));
        c.fill(Rect::new(4.0, 4.0, 32.0, 32.0), [16.0; 2], rgb(0xFF0000));
        assert_eq!((c.px[20 * 40 + 20], c.px[4 * 40 + 4], c.px[0]), (0xFFFF0000, 0xFFFFFFFF, 0xFFFFFFFF));
        // The very edge of a circle is mixed, one step inside is not
        assert!(c.px[20 * 40 + 4] & 0xFF < 8);
        assert_eq!(c.px[20 * 40 + 6], 0xFFFF0000);
        let b = Bitmap { w: 40, h: 40, px: c.px };
        let s = b.scaled(Rect::new(0.0, 0.0, 40.0, 40.0), 10, 10);
        assert_eq!((s.px[55], s.px[0]), (0xFFFF0000, 0xFFFFFFFF));
        let big = s.scaled(Rect::new(0.0, 0.0, 10.0, 10.0), 33, 17);
        assert_eq!(big.px.len(), 33 * 17);
        assert!(big.px.iter().all(|p| p >> 24 == 255));
    }
}
