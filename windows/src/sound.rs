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
pub struct Ending { spoke: f32, quiet: f32, floor: f32 }
impl Default for Ending { fn default() -> Ending { Ending { spoke: 0.0, quiet: 0.0, floor: 0.002 } } }
impl Ending {
    pub fn over(&mut self, part: &[f32]) -> bool {
        let (loud, step) = ((part.iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt(), part.len() as f32 / 16000.0);
        self.floor = (self.floor * (1.0 + step * 0.08)).min(loud.max(0.001));
        if loud > (self.floor * 2.5).max(0.005) { self.spoke += step; self.quiet = 0.0 } else { self.quiet += step }
        self.spoke > 0.45 && self.quiet > 1.4 || self.spoke < 0.2 && self.quiet > 12.0
    }
}

/// Strips DC offset and gently lifts quiet WinMM microphone recordings so Shrota's fixed CMVN hears normal speech.
pub fn remove_dc_and_normalize(pcm: &mut [f32]) {
    if pcm.is_empty() { return }
    let mean = (pcm.iter().map(|&v| f64::from(v)).sum::<f64>() / pcm.len() as f64) as f32;
    let mut peak = 0.0f32;
    for v in pcm.iter_mut() {
        *v -= mean;
        peak = peak.max(v.abs());
    }
    if peak > 0.002 && peak < 0.35 {
        let gain = (0.5 / peak).min(10.0);
        for v in pcm.iter_mut() { *v = (*v * gain).clamp(-1.0, 1.0) }
    }
}

/// Records 16 kHz mono until told to stop, `most` seconds pass, or, with `pause`, a silence follows speech. None without a microphone.
pub fn record(mic: &Mic, pause: bool, most: usize) -> Option<Vec<f32>> {
    let mut all: Vec<f32> = Vec::new();
    let mut ending = Ending::default();
    let mut any_nonzero = false;
    input(&mut |part| {
        let from = all.len();
        all.extend(part.iter().map(|v| { if *v != 0 { any_nonzero = true } f32::from(*v) / 32768.0 }));
        let chunk = &mut all[from..];
        if !chunk.is_empty() {
            let mean = chunk.iter().copied().sum::<f32>() / chunk.len() as f32;
            for v in chunk.iter_mut() { *v -= mean }
        }
        let loud = (chunk.iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt();
        let over = ending.over(chunk);
        mic.loud.store((loud * 6.0).min(1.0).to_bits(), Relaxed);
        !mic.stop.load(Relaxed) && all.len() < most * 16000 && !(pause && over)
    })?;
    // On Windows 10/11, when desktop microphone privacy is off, WinMM waveInOpen succeeds and streams pure zeros.
    #[cfg(windows)]
    if all.len() >= 16000 && !any_nonzero { return None }
    let _ = any_nonzero;
    remove_dc_and_normalize(&mut all);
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

/// Converts interleaved PCM at `rate` Hz and `channels` channels into 16 kHz mono PCM.
pub fn to_16k_mono(raw: &[i16], rate: u32, channels: u16) -> Vec<i16> {
    if raw.is_empty() || rate == 0 || channels == 0 { return Vec::new() }
    let ch = channels as usize;
    let frames = raw.len() / ch;
    if frames == 0 { return Vec::new() }
    let mono: Vec<f32> = if ch == 1 {
        raw.iter().map(|&v| f32::from(v)).collect()
    } else {
        raw.chunks_exact(ch).map(|f| f.iter().map(|&v| f32::from(v)).sum::<f32>() / ch as f32).collect()
    };
    if rate == 16000 {
        return mono.into_iter().map(|v| v.round().clamp(-32768.0, 32767.0) as i16).collect();
    }
    let out_len = ((frames as u64 * 16000) / rate as u64).max(1) as usize;
    let step = rate as f64 / 16000.0;
    let last = frames - 1;
    (0..out_len).map(|i| {
        let pos = i as f64 * step;
        let a = (pos as usize).min(last);
        let b = (a + 1).min(last);
        let t = (pos - a as f64) as f32;
        (mono[a] + (mono[b] - mono[a]) * t).round().clamp(-32768.0, 32767.0) as i16
    }).collect()
}

#[cfg(windows)]
fn format_ch(rate: u32, channels: u16) -> windows_sys::Win32::Media::Audio::WAVEFORMATEX {
    let block = channels * 2;
    windows_sys::Win32::Media::Audio::WAVEFORMATEX { wFormatTag: 1, nChannels: channels, nSamplesPerSec: rate, nAvgBytesPerSec: rate * u32::from(block), nBlockAlign: block, wBitsPerSample: 16, cbSize: 0 }
}

#[cfg(windows)]
fn format(rate: u32) -> windows_sys::Win32::Media::Audio::WAVEFORMATEX { format_ch(rate, 1) }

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
        let mut opened = None;
        let devs = waveInGetNumDevs();
        let candidates: Vec<u32> = std::iter::once(WAVE_MAPPER).chain(0..devs).collect();
        let formats = [(16000u32, 1u16), (48000, 1), (44100, 1), (48000, 2), (44100, 2)];
        'pick: for &dev in &candidates {
            for &(rate, ch) in &formats {
                let fmt = format_ch(rate, ch);
                if waveInOpen(&mut h, dev, &fmt, 0, 0, CALLBACK_NULL) == 0 {
                    opened = Some((rate, ch));
                    break 'pick;
                }
            }
        }
        let (rate, ch) = opened?;
        let size = size_of::<WAVEHDR>() as u32;
        let samples = ((rate as usize * 64) / 1000).max(512) * ch as usize;
        let mut data: Vec<Vec<i16>> = (0..8).map(|_| vec![0i16; samples]).collect();
        let mut heads: Vec<WAVEHDR> = data.iter_mut().map(|d| { let mut x: WAVEHDR = zeroed(); x.lpData = d.as_mut_ptr().cast(); x.dwBufferLength = (d.len() * 2) as u32; x }).collect();
        let mut queued = 0usize;
        for x in heads.iter_mut() {
            if waveInPrepareHeader(h, x, size) == 0 && waveInAddBuffer(h, x, size) == 0 { queued += 1 }
        }
        if queued == 0 || waveInStart(h) != 0 {
            waveInReset(h);
            for x in heads.iter_mut() { if x.dwFlags & 2 != 0 { waveInUnprepareHeader(h, x, size); } }
            waveInClose(h);
            return None;
        }
        let (mut n, mut still, mut going) = (0, 0, true);
        while going && still < 400 {
            if std::ptr::read_volatile(std::ptr::addr_of!(heads[n].dwFlags)) & 1 == 0 { sleep(Duration::from_millis(8)); still += 1; continue }
            still = 0;
            let bytes = std::ptr::read_volatile(std::ptr::addr_of!(heads[n].dwBytesRecorded)) as usize;
            if bytes >= 2 {
                let got = std::slice::from_raw_parts(heads[n].lpData as *const i16, bytes / 2);
                let mono = to_16k_mono(got, rate, ch);
                if !mono.is_empty() { going = take(&mono); }
            }
            heads[n].dwFlags &= !1;
            heads[n].dwBytesRecorded = 0;
            if going { let _ = waveInAddBuffer(h, &mut heads[n], size); }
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
    fn resamples_and_downmixes_to_16k_mono() {
        let stereo_48k: Vec<i16> = (0..480).flat_map(|_| [1000i16, 3000i16]).collect();
        let mono = to_16k_mono(&stereo_48k, 48000, 2);
        assert_eq!(mono.len(), 160);
        assert!(mono.iter().all(|&v| (v - 2000).abs() <= 1));
    }
    #[test]
    fn detects_quiet_speech_then_silence() {
        let mut end = Ending::default();
        let speech = vec![0.01f32; 1600];
        let silence = vec![0.0005f32; 1600];
        for _ in 0..6 { assert!(!end.over(&speech)); }
        let mut done = false;
        for _ in 0..20 { if end.over(&silence) { done = true; break; } }
        assert!(done);
    }
    #[test]
    fn normalizes_quiet_speech_and_strips_dc_offset() {
        let mut quiet = vec![0.10, 0.12, 0.08, 0.10]; // DC=0.10, AC peak=0.02
        remove_dc_and_normalize(&mut quiet);
        let mean: f32 = quiet.iter().sum::<f32>() / quiet.len() as f32;
        let peak = quiet.iter().map(|v| v.abs()).fold(0.0f32, f32::max);
        assert!(mean.abs() < 1e-5);
        assert!((peak - 0.2).abs() < 1e-4); // 0.02 * 10x capped gain = 0.20

        let mut silent = vec![0.0; 16];
        remove_dc_and_normalize(&mut silent);
        assert!(silent.iter().all(|&v| v == 0.0));
    }
}
