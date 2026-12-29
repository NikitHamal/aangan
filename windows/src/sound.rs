//! Playing and recording. The microphone is only open inside `record`.
use std::sync::{atomic::{AtomicBool, AtomicI64, AtomicU32, Ordering::Relaxed}, Arc};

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

/// 16-bit mono WAV to samples and their rate.
pub fn from_wav(b: &[u8]) -> Option<(Vec<i16>, u32)> {
    if !b.starts_with(b"RIFF") { return None }
    let n = |i: usize, k: usize| b.get(i..i + k).map(|x| x.iter().rev().fold(0u32, |a, v| a << 8 | u32::from(*v)));
    let (mut at, mut rate) = (12, 16000);
    loop {
        let size = n(at + 4, 4)? as usize;
        match b.get(at..at + 4)? {
            b"fmt " => { if n(at + 8, 2)? != 1 || n(at + 10, 2)? != 1 || n(at + 22, 2)? != 16 { return None } rate = n(at + 12, 4)? }
            b"data" => return Some((b[at + 8..].chunks_exact(2).take(size / 2).map(|x| i16::from_le_bytes([x[0], x[1]])).collect(), rate.clamp(8000, 48000))),
            _ => {}
        }
        at = at.checked_add(8 + size + (size & 1))?;
    }
}

pub fn to_wav(samples: &[f32]) -> Vec<u8> {
    let peak = samples.iter().fold(0.05f32, |p, s| p.max(s.abs()));
    let bytes = samples.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + bytes as usize);
    b.extend(b"RIFF"); b.extend((36 + bytes).to_le_bytes()); b.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    for v in [16000u32, 32000] { b.extend(v.to_le_bytes()) }
    b.extend(b"\x02\0\x10\0data"); b.extend(bytes.to_le_bytes());
    for s in samples { b.extend(((s / peak * 29000.0).round() as i16).to_le_bytes()) } // even loudness across speakers
    b
}

/// A recording under way: tell it to stop, and read how loud it is.
#[derive(Clone, Default)]
pub struct Mic { stop: Arc<AtomicBool>, loud: Arc<AtomicU32> }
impl Mic {
    pub fn stop(&self) { self.stop.store(true, Relaxed) }
    pub fn loud(&self) -> f32 { f32::from_bits(self.loud.load(Relaxed)) }
}

/// Records 16 kHz mono until told to stop, `most` seconds pass, or, with `pause`, a silence follows speech. None without a microphone.
pub fn record(mic: &Mic, pause: bool, most: usize) -> Option<Vec<f32>> {
    let mut all: Vec<f32> = Vec::new();
    let (mut spoke, mut quiet, mut floor) = (0f32, 0f32, 0.01f32);
    input(&mut |part| {
        let from = all.len();
        all.extend(part.iter().map(|v| f32::from(*v) / 32768.0));
        let loud = (all[from..].iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt();
        let step = part.len() as f32 / 16000.0;
        floor = (floor * 1.005).min(loud.max(0.002));
        if loud > (floor * 3.0).max(0.012) { spoke += step; quiet = 0.0 } else { quiet += step }
        mic.loud.store((loud * 6.0).min(1.0).to_bits(), Relaxed);
        !mic.stop.load(Relaxed) && all.len() < most * 16000 && !(pause && spoke > 0.5 && quiet > 1.4)
    })?;
    Some(all)
}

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
#[cfg(not(windows))]
fn input(take: &mut dyn FnMut(&[i16]) -> bool) -> Option<()> {
    let voice = VOICE.lock().unwrap().clone()?;
    let mut parts = voice.chunks(1024);
    loop { std::thread::sleep(std::time::Duration::from_millis(1)); if !take(parts.next().unwrap_or(&[0; 1024])) { return Some(()) } }
}
