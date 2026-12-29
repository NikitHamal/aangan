//! Pictures: WebP from the books, JPEG and PNG from people. Read and sized away from the window's thread.
use super::canvas::{Bitmap, Rect};
use std::io::Cursor;

pub struct Raw { pub w: usize, pub h: usize, pub rgba: Vec<u8> }

pub fn decode(d: &[u8]) -> Option<Raw> {
    if d.len() > 12 && d.starts_with(b"RIFF") && &d[8..12] == b"WEBP" {
        let mut r = image_webp::WebPDecoder::new(Cursor::new(d)).ok()?;
        let (w, h) = r.dimensions();
        let mut px = vec![0; r.output_buffer_size()?];
        r.read_image(&mut px).ok()?;
        Some(Raw { w: w as usize, h: h as usize, rgba: if r.has_alpha() { px } else { widen(&px) } })
    } else if d.starts_with(&[0xFF, 0xD8]) {
        use zune_jpeg::{zune_core::{colorspace::ColorSpace, options::DecoderOptions}, JpegDecoder};
        let mut r = JpegDecoder::new_with_options(d, DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGBA));
        let px = r.decode().ok()?;
        let (w, h) = r.dimensions()?;
        Some(turned(Raw { w, h, rgba: px }, r.exif().map_or(1, |e| orientation(e))))
    } else {
        let mut r = png::Decoder::new(Cursor::new(d));
        r.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
        let mut r = r.read_info().ok()?;
        let mut px = vec![0; r.output_buffer_size()];
        let i = r.next_frame(&mut px).ok()?;
        px.truncate(i.buffer_size());
        let rgba = match i.color_type { png::ColorType::Rgba => px, png::ColorType::GrayscaleAlpha => px.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(), _ => return None };
        Some(Raw { w: i.width as usize, h: i.height as usize, rgba })
    }
}
fn widen(d: &[u8]) -> Vec<u8> { d.chunks_exact(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect() }

/// How the camera was held, from the photo's EXIF.
fn orientation(d: &[u8]) -> u32 {
    let big = d.starts_with(b"MM");
    let n = |i: usize, k: usize| d.get(i..i + k).map(|b| if big { b.iter().fold(0u32, |a, v| a << 8 | u32::from(*v)) } else { b.iter().rev().fold(0u32, |a, v| a << 8 | u32::from(*v)) });
    (|| { let at = n(4, 4)? as usize; for i in 0..n(at, 2)? as usize { let e = at + 2 + i * 12; if n(e, 2)? == 0x112 { return n(e + 8, 2) } } None })().unwrap_or(1)
}
fn turned(r: Raw, how: u32) -> Raw {
    let (w, h) = (r.w, r.h);
    let from: Box<dyn Fn(usize, usize) -> (usize, usize)> = match how { 3 => Box::new(move |x, y| (w - 1 - x, h - 1 - y)), 6 => Box::new(move |x, y| (y, h - 1 - x)), 8 => Box::new(move |x, y| (w - 1 - y, x)), _ => return r };
    let (nw, nh) = if how == 3 { (w, h) } else { (h, w) };
    let mut out = Vec::with_capacity(r.rgba.len());
    for y in 0..nh { for x in 0..nw { let (a, b) = from(x, y); out.extend_from_slice(&r.rgba[(b * w + a) * 4..][..4]) } }
    Raw { w: nw, h: nh, rgba: out }
}

/// Rotates an RGBA image clockwise by `turns` 90-degree steps.
pub fn rotate_cw(r: &Raw, turns: u8) -> Raw {
    let (w, h) = (r.w, r.h);
    match turns % 4 {
        0 => Raw { w, h, rgba: r.rgba.clone() },
        1 => {
            let mut out = Vec::with_capacity(r.rgba.len());
            for y in 0..w {
                for x in 0..h {
                    let sx = y;
                    let sy = h - 1 - x;
                    out.extend_from_slice(&r.rgba[(sy * w + sx) * 4..][..4]);
                }
            }
            Raw { w: h, h: w, rgba: out }
        }
        2 => {
            let mut out = Vec::with_capacity(r.rgba.len());
            for y in 0..h {
                for x in 0..w {
                    let sx = w - 1 - x;
                    let sy = h - 1 - y;
                    out.extend_from_slice(&r.rgba[(sy * w + sx) * 4..][..4]);
                }
            }
            Raw { w, h, rgba: out }
        }
        _ => {
            let mut out = Vec::with_capacity(r.rgba.len());
            for y in 0..w {
                for x in 0..h {
                    let sx = w - 1 - y;
                    let sy = x;
                    out.extend_from_slice(&r.rgba[(sy * w + sx) * 4..][..4]);
                }
            }
            Raw { w: h, h: w, rgba: out }
        }
    }
}

/// Sized to fill the box (cut at the sides and below) or to fit inside it.
pub fn sized(r: &Raw, w: usize, h: usize, crop: bool) -> Bitmap {
    let b = Bitmap::from_rgba(r.w, r.h, &r.rgba);
    let (bw, bh, fw, fh) = (r.w as f32, r.h as f32, w as f32, h as f32);
    if crop {
        let k = (bw / fw).min(bh / fh);
        let (cw, ch) = (fw * k, fh * k);
        b.scaled(Rect::new((bw - cw) / 2.0, 0.0, cw, ch), w, h)
    } else {
        let k = (fw / bw).min(fh / bh);
        b.scaled(Rect::new(0.0, 0.0, bw, bh), (bw * k).round() as usize, (bh * k).round() as usize)
    }
}

/// At most `most` pixels on the long side.
pub fn smaller(r: Raw, most: usize) -> Raw {
    if r.w.max(r.h) <= most { return r }
    let b = sized(&r, most, most, false);
    Raw { w: b.w, h: b.h, rgba: b.px.iter().flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8, 255]).collect() }
}
pub fn png(r: &Raw) -> Vec<u8> {
    let mut out = Vec::new();
    let mut e = png::Encoder::new(&mut out, r.w as u32, r.h as u32);
    e.set_color(png::ColorType::Rgba);
    if let Ok(mut w) = e.write_header() { let _ = w.write_image_data(&r.rgba); }
    out
}
pub fn jpeg(r: &Raw) -> Vec<u8> {
    let mut out = Vec::new();
    let _ = jpeg_encoder::Encoder::new(&mut out, 80).encode(&r.rgba, r.w as u16, r.h as u16, jpeg_encoder::ColorType::Rgba);
    out
}
