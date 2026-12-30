//! Downloads and questions to a server. A file is written beside its place, checked, and only then moved there.
use sha2::{Digest, Sha256};
use std::{fs, io::{self, Write}, path::Path, sync::{Arc, Condvar, Mutex, OnceLock}};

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

/// Where files come from: the addresses in the list of tools. The tests set a mirror that has all of web/ instead.
#[derive(Clone)]
pub struct Source { pub mirror: String }

pub fn site() -> &'static serde_json::Value { static ALL: OnceLock<serde_json::Value> = OnceLock::new(); ALL.get_or_init(|| serde_json::from_str(include_str!("../../spec/site.json")).unwrap()) }
impl Source {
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
                    let r = get(part, &mut |b| {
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
                    match r { Ok(()) => break, Err(_) => { tries += 1; if at == from || tries > 3 { return Err(Broken::Net) } std::thread::sleep(std::time::Duration::from_millis(700 * tries)) } }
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
mod winhttp {
    use std::{collections::HashMap, io, ptr::null, sync::{atomic::{AtomicUsize, Ordering}, Mutex, OnceLock}};
    use windows_sys::Win32::Networking::WinHttp::*;

    #[derive(Clone, Copy)]
    pub struct Raw(pub *mut core::ffi::c_void);
    // SAFETY: WinHTTP session (HINTERNET from WinHttpOpen) and connection (HINTERNET from WinHttpConnect)
    // handles are documented thread-safe for concurrent WinHttpOpenRequest calls across threads.
    unsafe impl Send for Raw {}
    unsafe impl Sync for Raw {}

    #[derive(Default)]
    struct Pool { session: Option<Raw>, conns: HashMap<(String, u16), Raw> }

    static POOL: OnceLock<Mutex<Pool>> = OnceLock::new();
    static SESSIONS: AtomicUsize = AtomicUsize::new(0);
    static CONNECTS: AtomicUsize = AtomicUsize::new(0);

    pub fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }

    pub fn connect(host: &str, port: u16) -> io::Result<Raw> {
        let mut pool = POOL.get_or_init(|| Mutex::new(Pool::default())).lock().unwrap();
        let session = match pool.session {
            Some(s) => s,
            None => unsafe {
                let name = wide("Mozilla/5.0 (compatible; AanganReader)");
                // Windows 8.1 and later find the proxy by themselves; Windows 7 falls back to DEFAULT_PROXY.
                let mut h = WinHttpOpen(name.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, null(), null(), 0);
                if h.is_null() { h = WinHttpOpen(name.as_ptr(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, null(), null(), 0); }
                if h.is_null() { return Err(io::Error::last_os_error()) }
                // Windows 7 and 8 know TLS 1.2 but have to be asked for it.
                let tls: u32 = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
                WinHttpSetOption(h, WINHTTP_OPTION_SECURE_PROTOCOLS, (&tls as *const u32).cast(), 4);
                WinHttpSetTimeouts(h, 8000, 8000, 20000, 20000);
                SESSIONS.fetch_add(1, Ordering::Relaxed);
                let s = Raw(h);
                pool.session = Some(s);
                s
            }
        };
        let key = (host.to_ascii_lowercase(), port);
        if let Some(&conn) = pool.conns.get(&key) { return Ok(conn) }
        let conn = unsafe {
            let h = WinHttpConnect(session.0, wide(host).as_ptr(), port, 0);
            if h.is_null() { return Err(io::Error::last_os_error()) }
            CONNECTS.fetch_add(1, Ordering::Relaxed);
            Raw(h)
        };
        pool.conns.insert(key, conn);
        Ok(conn)
    }

    pub fn stats() -> (usize, usize) { (SESSIONS.load(Ordering::Relaxed), CONNECTS.load(Ordering::Relaxed)) }
}

/// Returns `(sessions_opened, connects_opened)` for the process-wide HTTP pool.
pub fn pool_stats() -> (usize, usize) {
    #[cfg(windows)] { winhttp::stats() }
    #[cfg(not(windows))] { (1, 0) }
}

#[cfg(windows)]
pub fn request(ask: &Ask, take: &mut dyn FnMut(u32, &[u8]) -> bool) -> io::Result<Answer> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle { fn drop(&mut self) { unsafe { WinHttpCloseHandle(self.0); } } }
    let hold = |h: *mut core::ffi::c_void| if h.is_null() { Err(io::Error::last_os_error()) } else { Ok(Handle(h)) };
    let check = |ok: i32| if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) };
    let (secure, host, port, path) = split(ask.url)?;
    let server = winhttp::connect(&host, port)?;
    unsafe {
        let r = hold(WinHttpOpenRequest(server.0, winhttp::wide(if ask.body.is_some() { "POST" } else { "GET" }).as_ptr(), winhttp::wide(&path).as_ptr(), null(), null(), null(), if secure { WINHTTP_FLAG_SECURE } else { 0 }))?;
        let wait = ask.wait.max(20) as i32 * 1000;
        WinHttpSetTimeouts(r.0, 8000, 8000, 20000, wait);
        let head = winhttp::wide(&ask.headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect::<String>());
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
/// Pools idle HTTP/1.1 keep-alive TCP connections per `(host, port)`.
#[cfg(not(windows))]
pub fn request(ask: &Ask, take: &mut dyn FnMut(u32, &[u8]) -> bool) -> io::Result<Answer> {
    use std::{collections::HashMap, io::{BufRead, Read}, net::TcpStream};
    static POOL: OnceLock<Mutex<HashMap<(String, u16), Vec<TcpStream>>>> = OnceLock::new();
    let pool = POOL.get_or_init(|| Mutex::new(HashMap::new()));
    let (secure, host, port, path) = split(ask.url)?;
    if secure { return Err(io::Error::new(io::ErrorKind::Unsupported, "https")) }
    let key = (host.to_ascii_lowercase(), port);
    let head: String = ask.headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect();
    let method = if ask.body.is_some() { "POST" } else { "GET" };
    let body = ask.body.unwrap_or(&[]);
    let mut reused = pool.lock().unwrap().get_mut(&key).and_then(Vec::pop);
    let mut s = match reused.take() { Some(s) => (s, true), None => (TcpStream::connect((host.as_str(), port))?, false) };
    let (mut r, status_line) = loop {
        let write_ok = write!(s.0, "{method} {path} HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: keep-alive\r\n{head}Content-Length: {}\r\n\r\n", body.len()).and_then(|_| s.0.write_all(body)).and_then(|_| s.0.flush());
        if write_ok.is_ok() {
            let mut r = io::BufReader::new(s.0);
            let mut line = String::new();
            match r.read_line(&mut line) {
                Ok(n) if n > 0 => break (r, line),
                Ok(_) if s.1 => { s = (TcpStream::connect((host.as_str(), port))?, false); continue }
                Err(_) if s.1 => { s = (TcpStream::connect((host.as_str(), port))?, false); continue }
                Ok(_) => return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "answer")),
                Err(e) => return Err(e),
            }
        } else if s.1 {
            s = (TcpStream::connect((host.as_str(), port))?, false);
        } else {
            return Err(write_ok.unwrap_err());
        }
    };
    let mut parts = status_line.split_whitespace();
    let version = parts.next().unwrap_or("");
    let code = parts.next().and_then(|c| c.parse().ok()).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "answer"))?;
    let mut kind = String::new();
    let mut content_len: Option<usize> = None;
    let mut chunked = false;
    let mut conn_close = false;
    let mut conn_keep = false;
    let mut line = String::new();
    while { line.clear(); r.read_line(&mut line)? > 2 } {
        if let Some((k, v)) = line.split_once(':') {
            let v = v.trim();
            if k.eq_ignore_ascii_case("content-type") { kind = v.into() }
            else if k.eq_ignore_ascii_case("content-length") { content_len = v.parse().ok() }
            else if k.eq_ignore_ascii_case("transfer-encoding") && v.to_ascii_lowercase().contains("chunked") { chunked = true }
            else if k.eq_ignore_ascii_case("connection") {
                let low = v.to_ascii_lowercase();
                if low.contains("close") { conn_close = true }
                if low.contains("keep-alive") { conn_keep = true }
            }
        }
    }
    let mut buffer = vec![0u8; 64 * 1024];
    let mut clean_end = false;
    if chunked {
        loop {
            line.clear();
            if r.read_line(&mut line)? == 0 { break }
            let size_str = line.trim().split(';').next().unwrap_or("");
            let Ok(mut rem) = usize::from_str_radix(size_str, 16) else { break };
            if rem == 0 {
                // Drain trailing CRLF / trailers
                while { line.clear(); r.read_line(&mut line)? > 2 } {}
                clean_end = true;
                break;
            }
            while rem > 0 {
                let want = rem.min(buffer.len());
                let n = r.read(&mut buffer[..want])?;
                if n == 0 { return Ok(Answer { code, kind }) }
                rem -= n;
                if !take(code, &buffer[..n]) { return Ok(Answer { code, kind }) }
            }
            line.clear();
            let _ = r.read_line(&mut line);
        }
    } else if let Some(mut rem) = content_len {
        while rem > 0 {
            let want = rem.min(buffer.len());
            let n = r.read(&mut buffer[..want])?;
            if n == 0 { return Ok(Answer { code, kind }) }
            rem -= n;
            if !take(code, &buffer[..n]) { return Ok(Answer { code, kind }) }
        }
        clean_end = true;
    } else {
        loop {
            let n = r.read(&mut buffer)?;
            if n == 0 || !take(code, &buffer[..n]) { return Ok(Answer { code, kind }) }
        }
    }
    let keep = clean_end && !conn_close && (version.eq_ignore_ascii_case("HTTP/1.1") || conn_keep) && r.buffer().is_empty();
    if keep {
        let mut p = pool.lock().unwrap();
        let list = p.entry(key).or_default();
        if list.len() < 8 { list.push(r.into_inner()); }
    }
    Ok(Answer { code, kind })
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
