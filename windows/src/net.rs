//! Downloads and questions to a server. A file is written beside its place, checked, and only then moved there.
use sha2::{Digest, Sha256};
use std::{fs, io::{self, Write}, path::Path, sync::{atomic::{AtomicUsize, Ordering}, Arc, Condvar, Mutex, OnceLock}};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Broken { Net, File, Stopped }
impl Broken { pub fn text(self) -> String { crate::store::t(if self == Broken::File { "error.file" } else { "error.net" }) } }

/// Lets work on another thread go on, wait or end.
#[derive(Clone, Default)] pub struct Gate(Arc<(Mutex<(bool, bool)>, Condvar)>);
impl Gate {
    pub fn pause(&self, on: bool) { self.0.0.lock().unwrap().0 = on; self.0.1.notify_all() }
    pub fn end(&self) { self.0.0.lock().unwrap().1 = true; self.0.1.notify_all() }
    /// Waits while paused. False when the work was ended.
    pub fn pass(&self) -> bool { let mut g = self.0.0.lock().unwrap(); while g.0 && !g.1 { g = self.0.1.wait(g).unwrap() } !g.1 }
}

/// Where files come from: the school server when one is set, else the site that answered last, else the others.
#[derive(Clone)]
pub struct Source { pub server: String }

pub fn site() -> &'static serde_json::Value { static ALL: OnceLock<serde_json::Value> = OnceLock::new(); ALL.get_or_init(|| serde_json::from_str(include_str!("../../spec/site.json")).unwrap()) }
fn sites() -> Vec<&'static str> { site()["sites"].as_array().unwrap().iter().filter_map(|s| s.as_str()).collect() }
static LAST: AtomicUsize = AtomicUsize::new(0);

impl Source {
    /// Asks for a path. `take` gets the answer in pieces and says no to stop.
    fn ask(&self, path: &str, take: &mut dyn FnMut(&[u8]) -> bool) -> Result<(), Broken> {
        if !self.server.is_empty() { return get(&format!("{}/{path}", self.server.trim_end_matches('/')), take).map_err(|_| Broken::Net) }
        let (all, first) = (sites(), LAST.load(Ordering::Relaxed));
        for i in 0..all.len() {
            let site = (first + i) % all.len();
            let mut got = false;
            match get(&format!("{}{path}", all[site]), &mut |b| { got = true; take(b) }) {
                Ok(()) => { LAST.store(site, Ordering::Relaxed); return Ok(()) }
                // Bytes already written cannot be taken back, so another site may only be asked when there were none
                Err(_) if got => return Err(Broken::Net),
                Err(_) => {}
            }
        }
        Err(Broken::Net)
    }

    pub fn text(&self, path: &str) -> Result<String, Broken> {
        let mut all = Vec::new();
        self.ask(path, &mut |b| { all.extend_from_slice(b); all.len() < 16 << 20 })?;
        String::from_utf8(all).map_err(|_| Broken::File)
    }

    /// Fetches the parts of a file into one file and checks its size and SHA-256.
    pub fn download(&self, parts: &[String], size: u64, sha256: &str, to: &Path, gate: &Gate, on: &mut dyn FnMut(u64)) -> Result<(), Broken> {
        let half = crate::store::plus(to, ".part");
        let done = (|| {
            if let Some(dir) = to.parent() { fs::create_dir_all(dir).map_err(|_| Broken::File)? }
            let mut out = fs::File::create(&half).map_err(|_| Broken::File)?;
            let (mut sum, mut at) = (Sha256::new(), 0u64);
            for part in parts {
                let from = at;
                let mut tries = 0;
                loop {
                    let mut wrong = None;
                    let mut skip = (at - from) as usize; // after a broken connection the part comes again, and what is here already is passed over
                    let r = self.ask(part, &mut |b| {
                        if !gate.pass() { wrong = Some(Broken::Stopped); return false }
                        let old = skip.min(b.len());
                        skip -= old;
                        let b = &b[old..];
                        if b.is_empty() { return true }
                        at += b.len() as u64; tries = 0;
                        if at > size || out.write_all(b).is_err() { wrong = Some(Broken::File); return false }
                        sum.update(b);
                        on(at);
                        true
                    });
                    if let Some(w) = wrong { return Err(w) }
                    match r { Ok(()) => break, Err(e) => { tries += 1; if at == from || tries > 3 { return Err(e) } std::thread::sleep(std::time::Duration::from_millis(700 * tries)) } }
                }
            }
            drop(out);
            if at != size || format!("{:x}", sum.finalize()) != sha256 { return Err(Broken::File) }
            fs::rename(&half, to).map_err(|_| Broken::File)
        })();
        let _ = fs::remove_file(&half);
        done
    }
}

fn get(url: &str, take: &mut dyn FnMut(&[u8]) -> bool) -> io::Result<()> {
    let mut stopped = false;
    let r = request(&Ask { url, ..Ask::default() }, &mut |code, b| { if code != 200 { return false } stopped = !take(b); !stopped })?;
    if r.code != 200 || stopped { return Err(io::Error::new(io::ErrorKind::NotFound, r.code.to_string())) }
    Ok(())
}
/// Percent signs for everything that is not plain.
pub fn quoted(s: &str) -> String { s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") }).collect() }

#[derive(Default)] pub struct Ask<'a> { pub url: &'a str, pub headers: &'a [(&'a str, &'a str)], pub body: Option<&'a [u8]>, /** seconds to wait for an answer */ pub wait: u32 }
pub struct Answer { pub code: u32, /** Content-Type */ pub kind: String }

/// (secure, host, port, path)
pub fn split(url: &str) -> io::Result<(bool, String, u16, String)> {
    let wrong = || io::Error::new(io::ErrorKind::InvalidInput, "address");
    let (scheme, rest) = url.split_once("://").ok_or_else(wrong)?;
    let secure = match scheme.to_ascii_lowercase().as_str() { "https" | "wss" => true, "http" | "ws" => false, _ => return Err(wrong()) };
    let rest = rest.split('#').next().unwrap_or("");
    let cut = rest.find(['/', '?']).unwrap_or(rest.len());
    let (host, path) = rest.split_at(cut);
    let host = host.rsplit('@').next().unwrap_or("");
    let (host, port) = match host.rsplit_once(':') { Some((h, p)) if !p.contains(']') => (h, p.parse().map_err(|_| wrong())?), _ => (host, if secure { 443 } else { 80 }) };
    if host.is_empty() || host.contains(char::is_whitespace) { return Err(wrong()) }
    // Letters outside of ASCII are sent as percent signs, as a browser does
    let path: String = path.chars().map(|c| if c.is_ascii() && c > ' ' { c.to_string() } else { quoted(&c.to_string()) }).collect();
    Ok((secure, host.into(), port, if path.starts_with('/') { path } else { format!("/{path}") }))
}

/// Asks a server and waits. `take` gets the code and a piece of the answer, and says no to stop early.
///
/// This is Windows' own HTTP, which knows the computer's proxy and certificates.
#[cfg(windows)]
pub fn request(ask: &Ask, take: &mut dyn FnMut(u32, &[u8]) -> bool) -> io::Result<Answer> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle { fn drop(&mut self) { unsafe { WinHttpCloseHandle(self.0); } } }
    let hold = |h: *mut core::ffi::c_void| if h.is_null() { Err(io::Error::last_os_error()) } else { Ok(Handle(h)) };
    let check = |ok: i32| if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) };
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (secure, host, port, path) = split(ask.url)?;
    unsafe {
        let name = wide("Mozilla/5.0 (compatible; AanganReader)");
        // Windows 8.1 and later find the proxy by themselves
        let session = hold(WinHttpOpen(name.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, null(), null(), 0)).or_else(|_| hold(WinHttpOpen(name.as_ptr(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, null(), null(), 0)))?;
        // Windows 7 and 8 know TLS 1.2 but have to be asked for it
        let tls: u32 = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
        WinHttpSetOption(session.0, WINHTTP_OPTION_SECURE_PROTOCOLS, (&tls as *const u32).cast(), 4);
        let wait = ask.wait.max(20) as i32 * 1000;
        WinHttpSetTimeouts(session.0, 8000, 8000, 20000, wait);
        let server = hold(WinHttpConnect(session.0, wide(&host).as_ptr(), port, 0))?;
        let r = hold(WinHttpOpenRequest(server.0, wide(if ask.body.is_some() { "POST" } else { "GET" }).as_ptr(), wide(&path).as_ptr(), null(), null(), null(), if secure { WINHTTP_FLAG_SECURE } else { 0 }))?;
        let head = wide(&ask.headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect::<String>());
        let data = ask.body.unwrap_or(&[]);
        check(WinHttpSendRequest(r.0, if head.len() > 1 { head.as_ptr() } else { null() }, (head.len() - 1) as u32, data.as_ptr().cast(), data.len() as u32, data.len() as u32, 0))?;
        check(WinHttpReceiveResponse(r.0, null_mut()))?;
        let (mut code, mut len) = (0u32, 4u32);
        check(WinHttpQueryHeaders(r.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, null(), (&mut code as *mut u32).cast(), &mut len, null_mut()))?;
        let mut kind = [0u16; 256];
        let mut len = 512u32;
        let kind = if WinHttpQueryHeaders(r.0, WINHTTP_QUERY_CONTENT_TYPE, null(), kind.as_mut_ptr().cast(), &mut len, null_mut()) != 0 { String::from_utf16_lossy(&kind[..len as usize / 2]) } else { String::new() };
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            // Only what is here already, so that an answer that is still being written shows at once
            let mut n = 0u32;
            check(WinHttpQueryDataAvailable(r.0, &mut n))?;
            if n == 0 { return Ok(Answer { code, kind }) }
            check(WinHttpReadData(r.0, buffer.as_mut_ptr().cast(), n.min(buffer.len() as u32), &mut n))?;
            if n == 0 || !take(code, &buffer[..n as usize]) { return Ok(Answer { code, kind }) }
        }
    }
}

/// Plain HTTP for the tests, which run on Linux against a server on the same computer.
#[cfg(not(windows))]
pub fn request(ask: &Ask, take: &mut dyn FnMut(u32, &[u8]) -> bool) -> io::Result<Answer> {
    use std::io::{BufRead, Read};
    let (secure, host, port, path) = split(ask.url)?;
    if secure { return Err(io::Error::new(io::ErrorKind::Unsupported, "https")) }
    let mut s = std::net::TcpStream::connect((host.as_str(), port))?;
    let head: String = ask.headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect();
    write!(s, "{} {path} HTTP/1.0\r\nHost: {host}\r\n{head}Content-Length: {}\r\n\r\n", if ask.body.is_some() { "POST" } else { "GET" }, ask.body.map_or(0, <[u8]>::len))?;
    s.write_all(ask.body.unwrap_or(&[]))?;
    let mut r = io::BufReader::new(s);
    let mut line = String::new();
    r.read_line(&mut line)?;
    let code = line.split(' ').nth(1).and_then(|c| c.trim().parse().ok()).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "answer"))?;
    let mut kind = String::new();
    while { line.clear(); r.read_line(&mut line)? > 2 } { if let Some((k, v)) = line.split_once(':') { if k.eq_ignore_ascii_case("content-type") { kind = v.trim().into() } } }
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let n = r.read(&mut buffer)?;
        if n == 0 || !take(code, &buffer[..n]) { return Ok(Answer { code, kind }) }
    }
}

const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn to_base64(d: &[u8]) -> String {
    let mut out = String::with_capacity(d.len().div_ceil(3) * 4);
    for c in d.chunks(3) {
        let n = u32::from(c[0]) << 16 | u32::from(*c.get(1).unwrap_or(&0)) << 8 | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 { out.push(if i <= c.len() { char::from(LETTERS[(n >> (18 - 6 * i) & 63) as usize]) } else { '=' }) }
    }
    out
}
pub fn from_base64(s: &str) -> Vec<u8> {
    let (mut out, mut n, mut bits) = (Vec::with_capacity(s.len() / 4 * 3), 0u32, 0);
    for b in s.bytes() {
        let v = match b { b'A'..=b'Z' => b - b'A', b'a'..=b'z' => b - b'a' + 26, b'0'..=b'9' => b - b'0' + 52, b'+' | b'-' => 62, b'/' | b'_' => 63, _ => continue };
        n = n << 6 | u32::from(v); bits += 6;
        if bits >= 8 { bits -= 8; out.push((n >> bits) as u8) }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn takes_addresses_apart() {
        assert_eq!(split("https://a.np/x?y=1#z").unwrap(), (true, "a.np".into(), 443, "/x?y=1".into()));
        assert_eq!(split("http://10.0.0.1:8000").unwrap(), (false, "10.0.0.1".into(), 8000, "/".into()));
        assert_eq!(split("https://ne.wikipedia.org/wiki/पानी").unwrap().3, "/wiki/%E0%A4%AA%E0%A4%BE%E0%A4%A8%E0%A5%80");
        assert!(split("file:///etc").is_err() && split("https://").is_err());
    }
    #[test]
    fn writes_base64() { for s in ["", "a", "ab", "abc", "नमस्ते"] { assert_eq!(from_base64(&to_base64(s.as_bytes())), s.as_bytes()) } assert_eq!(to_base64(b"ab"), "YWI=") }
}
