//! Playing and recording. The microphone is only open inside `record`.
use std::{collections::VecDeque, sync::{atomic::{AtomicBool, AtomicI64, AtomicU32, Ordering::Relaxed}, Arc, Mutex}};

/// A sound that is being played. Dropping it stops the sound.
pub struct Playing { stop: Arc<AtomicBool>, at: Arc<AtomicI64> }
impl Playing {
    /// How many samples have been heard, or None after the end.
    pub fn at(&self) -> Option<i64> { let n = self.at.load(Relaxed); (n >= 0).then_some(n) }
}
impl Drop for Playing { fn drop(&mut self) { self.stop.store(true, Relaxed) } }

pub fn play(pcm: Vec<i16>, rate: u32) -> Playing {
    let (stop, at) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicI64::new(0)));
    let (s, a) = (stop.clone(), at.clone());
    std::thread::spawn(move || { if !pcm.is_empty() { out(&pcm, rate, &s, &a) } a.store(-1, Relaxed) });
    Playing { stop, at }
}

/// A recording under way: tell it to stop, and read how loud it is.
#[derive(Clone, Default)]
pub struct Mic { stop: Arc<AtomicBool>, loud: Arc<AtomicU32> }
impl Mic {
    pub fn stop(&self) { self.stop.store(true, Relaxed) }
    pub fn loud(&self) -> f32 { f32::from_bits(self.loud.load(Relaxed)) }
}

/// Hears when somebody has finished: true after a pause that follows speech, or when nobody says anything.
pub struct Ending(crate::tools::AnEnding);
impl Default for Ending { fn default() -> Ending { Ending(crate::tools::ending_init()) } }
impl Ending {
    pub fn over_step(&mut self, loud: f32, seconds: f32) -> bool { crate::tools::ending_over(&mut self.0, loud, seconds) }
    pub fn over(&mut self, part: &[f32]) -> bool {
        let (loud, step) = ((part.iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt(), part.len() as f32 / 16000.0);
        self.over_step(loud, step)
    }
}

/// Records 16 kHz mono until told to stop, `most` seconds pass, or, with `pause`, a silence follows speech. None without a microphone.
pub fn record(mic: &Mic, pause: bool, most: usize) -> Option<Vec<f32>> {
    let mut all: Vec<f32> = Vec::new();
    let mut ending = Ending::default();
    input(&mut |part| {
        let from = all.len();
        all.extend(part.iter().map(|v| f32::from(*v) / 32768.0));
        let loud = (all[from..].iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt();
        let over = ending.over(&all[from..]);
        mic.loud.store((loud * 6.0).min(1.0).to_bits(), Relaxed);
        !mic.stop.load(Relaxed) && all.len() < most * 16000 && !(pause && over)
    })?;
    Some(all)
}

/// Levels that other threads read.
#[derive(Default)] struct Level(AtomicU32);
impl Level { fn set(&self, v: f32) { self.0.store(v.to_bits(), Relaxed) } fn get(&self) -> f32 { f32::from_bits(self.0.load(Relaxed)) } }
#[derive(Default)] struct Line { going: AtomicBool, muted: AtomicBool, hush: AtomicBool, mic: Level, voice: Level, bright: Level, come: Mutex<VecDeque<i16>> }

/// The sound of a call: the microphone as pieces of 16 kHz, and the teacher's voice, 24 kHz, as it arrives.
pub struct CallSound(Arc<Line>);
const STEP: usize = 480; // 20 ms
impl CallSound {
    /// Opens the microphone. None when it cannot be had. `piece` gets a tenth of a second as base64, `sounding` when the voice
    /// starts and stops.
    pub fn open(piece: impl Fn(String) -> bool + Send + 'static, sounding: impl Fn(bool) + Send + 'static) -> Option<CallSound> {
        let l = Arc::new(Line::default());
        l.going.store(true, Relaxed); l.bright.set(0.5);
        let (tx, rx) = std::sync::mpsc::channel();
        let me = l.clone();
        std::thread::spawn(move || {
            let mut echo = Echo::default();
            let mut all: Vec<i16> = Vec::with_capacity(2624);
            let mut first = Some(tx.clone());
            let r = input(&mut |part| {
                if let Some(tx) = first.take() { let _ = tx.send(true); }
                all.extend_from_slice(part);
                while all.len() >= 1600 {
                    let mut p: Vec<i16> = all.drain(..1600).collect();
                    if me.muted.load(Relaxed) { me.mic.set(0.0); continue }
                    let top = (p.iter().step_by(4).map(|v| i32::from(*v).abs()).max().unwrap_or(0) as f32 / 32768.0 * 2.6).min(1.0);
                    // Computers have no echo control of their own on old Windows, so the teacher must not hear itself in the speakers
                    let heard = echo.lets(top, me.voice.get());
                    me.mic.set(if heard { top } else { 0.0 });
                    if !heard { p.fill(0) }
                    let b: Vec<u8> = p.iter().flat_map(|v| v.to_le_bytes()).collect();
                    if !piece(crate::net::to_base64(&b)) { return false }
                }
                me.going.load(Relaxed)
            });
            if r.is_none() { let _ = tx.send(false); }
        });
        if !rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap_or(false) { l.going.store(false, Relaxed); return None }
        let me = l.clone();
        std::thread::spawn(move || {
            // What was given to the speakers and not heard yet: how loud and how bright each step is
            let mut levels: VecDeque<(f32, f32)> = VecDeque::new();
            let (mut on, mut quiet) = (false, 0);
            stream(&mut |out, waiting| {
                if !me.going.load(Relaxed) { return Turn::End }
                if me.hush.swap(false, Relaxed) { me.come.lock().unwrap().clear(); levels.clear(); me.voice.set(0.0); if on { on = false; sounding(false) } return Turn::Hush }
                while levels.len() > waiting { levels.pop_front(); }
                match levels.front() { Some(l) => { me.voice.set(l.0); me.bright.set(l.1) } None => me.voice.set(0.0) }
                let mut c = me.come.lock().unwrap();
                if c.is_empty() { drop(c); if waiting == 0 { quiet += 1; if on && quiet > 28 { on = false; sounding(false) } } return Turn::Wait }
                if waiting >= 12 { return Turn::Wait }
                quiet = 0;
                let n = c.len().min(STEP);
                for (o, v) in out.iter_mut().zip(c.drain(..n).chain(std::iter::repeat(0))) { *o = v }
                drop(c);
                if !on { on = true; sounding(true) }
                let sum: f32 = out[..n].iter().map(|v| f32::from(*v) * f32::from(*v)).sum();
                let cross = out[..n].windows(2).filter(|w| (w[0] >= 0) != (w[1] >= 0)).count();
                levels.push_back((((sum / n as f32).sqrt() / 6600.0).min(1.0), (cross as f32 / (n as f32 / 8.0)).min(1.0)));
                Turn::Play
            });
        });
        Some(CallSound(l))
    }
    pub fn mic(&self) -> f32 { self.0.mic.get() }
    pub fn voice(&self) -> f32 { self.0.voice.get() }
    pub fn bright(&self) -> f32 { self.0.bright.get() }
    /// 16 bit samples as bytes, 24 kHz.
    pub fn play(&self, b: Vec<u8>) { self.0.come.lock().unwrap().extend(b.chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]]))) }
    pub fn hush(&self) { self.0.come.lock().unwrap().clear(); self.0.hush.store(true, Relaxed) }
    pub fn mute(&self, on: bool) { self.0.muted.store(on, Relaxed) }
    pub fn close(&self) { self.0.going.store(false, Relaxed) }
}
impl Drop for CallSound { fn drop(&mut self) { self.close() } }

/// Tells the reader's voice from the teacher's in the speakers. It learns how loudly one comes back through the microphone:
/// with headphones hardly at all, and then the reader can break in at any time.
struct Echo { back: f32, last: VecDeque<f32> }
impl Default for Echo { fn default() -> Echo { Echo { back: 0.6, last: VecDeque::new() } } }
impl Echo {
    fn lets(&mut self, mic: f32, voice: f32) -> bool {
        self.last.push_back(voice);
        if self.last.len() > 6 { self.last.pop_front(); }
        let loud = self.last.iter().fold(0.0f32, |a, b| a.max(*b));
        if loud < 0.02 { return true }
        let over = mic > loud * self.back * 1.7 + 0.06;
        if !over && loud > 0.15 { let r = mic / loud; self.back += (r - self.back) * if r < self.back { 0.12 } else { 0.3 } }
        over
    }
}
/// What the voice does next: play the step that was filled, wait a moment, forget what waits, or end.
enum Turn { Play, Wait, Hush, End }

#[cfg(windows)]
fn format(rate: u32) -> windows_sys::Win32::Media::Audio::WAVEFORMATEX {
    windows_sys::Win32::Media::Audio::WAVEFORMATEX { wFormatTag: 1, nChannels: 1, nSamplesPerSec: rate, nAvgBytesPerSec: rate * 2, nBlockAlign: 2, wBitsPerSample: 16, cbSize: 0 }
}

#[cfg(windows)]
fn out(pcm: &[i16], rate: u32, stop: &AtomicBool, at: &AtomicI64) {
    use std::{mem::{size_of, zeroed}, thread::sleep, time::Duration};
    use windows_sys::Win32::Media::{Audio::*, *};
    unsafe {
        let mut h = zeroed();
        if waveOutOpen(&mut h, WAVE_MAPPER, &format(rate), 0, 0, CALLBACK_NULL) != 0 { return }
        let mut head: WAVEHDR = zeroed();
        head.lpData = pcm.as_ptr() as *mut u8;
        head.dwBufferLength = pcm.len() as u32 * 2;
        let size = size_of::<WAVEHDR>() as u32;
        waveOutPrepareHeader(h, &mut head, size);
        if waveOutWrite(h, &mut head, size) == 0 {
            // 1 is WHDR_DONE, which the driver sets behind our back
            while std::ptr::read_volatile(std::ptr::addr_of!(head.dwFlags)) & 1 == 0 && !stop.load(Relaxed) {
                let mut time: MMTIME = zeroed();
                time.wType = TIME_SAMPLES;
                if waveOutGetPosition(h, &mut time, size_of::<MMTIME>() as u32) == 0 { let n = time.u.sample; at.store(i64::from(if time.wType == TIME_BYTES { n / 2 } else { n }), Relaxed) }
                sleep(Duration::from_millis(8));
            }
        }
        waveOutReset(h);
        waveOutUnprepareHeader(h, &mut head, size);
        waveOutClose(h);
    }
}

#[cfg(windows)]
fn stream(next: &mut dyn FnMut(&mut [i16; STEP], usize) -> Turn) {
    use std::{mem::{size_of, zeroed}, thread::sleep, time::Duration};
    use windows_sys::Win32::Media::Audio::*;
    unsafe {
        let mut h = zeroed();
        let open = waveOutOpen(&mut h, WAVE_MAPPER, &format(24000), 0, 0, CALLBACK_NULL) == 0; // without speakers the words can still be read
        let size = size_of::<WAVEHDR>() as u32;
        let mut data = vec![[0i16; STEP]; 16];
        let mut heads: Vec<WAVEHDR> = data.iter_mut().map(|d| { let mut x: WAVEHDR = zeroed(); x.lpData = d.as_mut_ptr().cast(); x.dwBufferLength = STEP as u32 * 2; x }).collect();
        if open { for x in heads.iter_mut() { waveOutPrepareHeader(h, x, size); } }
        let (mut from, mut to) = (0usize, 0usize); // steps between the two are waiting in the driver
        loop {
            while from < to && std::ptr::read_volatile(std::ptr::addr_of!(heads[from % 16].dwFlags)) & 1 != 0 { from += 1 }
            let at = to % 16;
            match next(&mut *(heads[at].lpData as *mut [i16; STEP]), to - from) {
                Turn::End => break,
                Turn::Hush => { if open { waveOutReset(h); } from = to }
                Turn::Wait => sleep(Duration::from_millis(8)),
                Turn::Play => if open { heads[at].dwFlags &= !1; if waveOutWrite(h, &mut heads[at], size) == 0 { to += 1 } },
            }
        }
        if open { waveOutReset(h); for x in heads.iter_mut() { waveOutUnprepareHeader(h, x, size); } waveOutClose(h); }
    }
}

#[cfg(windows)]
fn input(take: &mut dyn FnMut(&[i16]) -> bool) -> Option<()> {
    use std::{mem::{size_of, zeroed}, thread::sleep, time::Duration};
    use windows_sys::Win32::Media::Audio::*;
    unsafe {
        let mut h = zeroed();
        if waveInOpen(&mut h, WAVE_MAPPER, &format(16000), 0, 0, CALLBACK_NULL) != 0 { return None }
        let size = size_of::<WAVEHDR>() as u32;
        let mut data = vec![[0i16; 1024]; 8];
        let mut heads: Vec<WAVEHDR> = data.iter_mut().map(|d| { let mut x: WAVEHDR = zeroed(); x.lpData = d.as_mut_ptr().cast(); x.dwBufferLength = 2048; x }).collect();
        for x in heads.iter_mut() { waveInPrepareHeader(h, x, size); waveInAddBuffer(h, x, size); }
        waveInStart(h);
        let (mut n, mut still, mut going) = (0, 0, true);
        while going && still < 400 {
            if std::ptr::read_volatile(std::ptr::addr_of!(heads[n].dwFlags)) & 1 == 0 { sleep(Duration::from_millis(8)); still += 1; continue }
            still = 0;
            let got = std::slice::from_raw_parts(heads[n].lpData as *const i16, heads[n].dwBytesRecorded as usize / 2);
            going = take(got);
            waveInAddBuffer(h, &mut heads[n], size);
            n = (n + 1) % heads.len();
        }
        waveInReset(h);
        for x in heads.iter_mut() { waveInUnprepareHeader(h, x, size); }
        waveInClose(h);
        Some(())
    }
}

/// The tests have no speakers: time passes as if the sound were heard.
#[cfg(not(windows))]
fn out(pcm: &[i16], rate: u32, stop: &AtomicBool, at: &AtomicI64) {
    let start = std::time::Instant::now();
    loop {
        let n = (start.elapsed().as_secs_f64() * f64::from(rate)) as i64;
        if n >= pcm.len() as i64 || stop.load(Relaxed) { return }
        at.store(n, Relaxed);
        std::thread::sleep(std::time::Duration::from_millis(8));
    }
}
/// The tests speak into this microphone.
#[cfg(not(windows))]
pub static VOICE: std::sync::Mutex<Option<Vec<i16>>> = std::sync::Mutex::new(None);
/// How long the tests wait for each 64 ms of sound.
#[cfg(not(windows))]
pub static PACE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
#[cfg(not(windows))]
fn input(take: &mut dyn FnMut(&[i16]) -> bool) -> Option<()> {
    let mut voice = VOICE.lock().unwrap().clone()?;
    let mut at = 0;
    loop {
        std::thread::sleep(std::time::Duration::from_millis(PACE.load(Relaxed)));
        // Something new to say, while the microphone stays open
        if at >= voice.len() { if let Some(v) = VOICE.lock().unwrap().as_ref().filter(|v| v.len() != voice.len()) { voice = v.clone(); at = 0 } }
        if !take(voice.get(at..(at + 1024).min(voice.len())).filter(|p| !p.is_empty()).unwrap_or(&[0; 1024])) { return Some(()) }
        at += 1024;
    }
}
#[cfg(not(windows))]
fn stream(next: &mut dyn FnMut(&mut [i16; STEP], usize) -> Turn) {
    let mut out = [0; STEP];
    let mut ends: VecDeque<std::time::Instant> = VecDeque::new();
    loop {
        let now = std::time::Instant::now();
        while ends.front().is_some_and(|e| *e <= now) { ends.pop_front(); }
        match next(&mut out, ends.len()) { Turn::End => return, Turn::Hush => ends.clear(), Turn::Wait => std::thread::sleep(std::time::Duration::from_millis(8)), Turn::Play => { let e = ends.back().copied().unwrap_or(now) + std::time::Duration::from_millis(20); ends.push_back(e) } }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hears_the_reader_and_not_the_speakers() {
        let mut e = Echo::default();
        assert!(e.lets(0.3, 0.0));
        for _ in 0..40 { e.lets(0.2, 0.5); }           // loudspeakers: the voice comes back at two fifths
        assert!(!e.lets(0.22, 0.5) && e.lets(0.6, 0.5));
        for _ in 0..60 { e.lets(0.005, 0.5); }         // headphones: it does not come back
        assert!(e.lets(0.15, 0.5));
    }

    #[test]
    fn ending_matches_shared_parity_traces() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/ending_parity.txt");
        let text = std::fs::read_to_string(&path).expect("ending_parity.txt");
        let mut cases: Vec<(String, i32, i32, i32, Vec<(usize, f32)>)> = Vec::new();
        let mut cur: Option<(String, i32, i32, i32, Vec<(usize, f32)>)> = None;
        for raw in text.lines() {
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') { continue }
            let parts: Vec<&str> = line.split_whitespace().collect();
            match parts[0] {
                "case" => cur = Some((parts[1].into(), parts[2].parse().unwrap(), parts[3].parse().unwrap(), parts[4].parse().unwrap(), Vec::new())),
                "run" => if let Some(c) = cur.as_mut() { c.4.push((parts[1].parse().unwrap(), parts[2].parse().unwrap())); },
                "end" => if let Some(c) = cur.take() { cases.push(c); },
                _ => {}
            }
        }
        assert!(!cases.is_empty());
        for (name, rate, chunk, expected, runs) in cases {
            let mut ending = Ending::default();
            let step = chunk as f32 / rate as f32;
            let mut idx = 0i32;
            let mut stopped = -1i32;
            for (count, loud) in &runs {
                for _ in 0..*count {
                    let over = ending.over_step(*loud, step);
                    if over && stopped < 0 { stopped = idx; }
                    if expected < 0 { assert!(!over, "{name} stopped unexpectedly at {idx}"); }
                    else if idx < expected { assert!(!over, "{name} stopped early at {idx} (expected {expected})"); }
                    idx += 1;
                }
            }
            assert_eq!(stopped, expected, "{name}");

            if rate == 16000 {
                let mut pcm_ending = Ending::default();
                let mut pcm_idx = 0i32;
                let mut pcm_stopped = -1i32;
                for (count, loud) in &runs {
                    let buf = vec![*loud; chunk as usize];
                    for _ in 0..*count {
                        let over = pcm_ending.over(&buf);
                        if over && pcm_stopped < 0 { pcm_stopped = pcm_idx; }
                        pcm_idx += 1;
                    }
                }
                assert_eq!(pcm_stopped, expected, "{name} (pcm)");
            }
        }
    }
}
