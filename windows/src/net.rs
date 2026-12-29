//! Downloads. A file is written beside its place, checked, and only then moved there.
use sha2::{Digest, Sha256};
use std::{fs, io::{self, Write}, path::Path, sync::{atomic::{AtomicUsize, Ordering}, OnceLock}};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Broken { Net, File }
impl Broken { pub fn text(self) -> String { crate::store::t(if self == Broken::Net { "error.net" } else { "error.file" }) } }

/// Where files come from: the school server when one is set, else the site that answered last, else the others.
#[derive(Clone)]
pub struct Source { pub server: String }

fn sites() -> &'static [String] {
    static ALL: OnceLock<Vec<String>> = OnceLock::new();
    ALL.get_or_init(|| serde_json::from_str::<serde_json::Value>(include_str!("../../spec/site.json")).unwrap()["sites"].as_array().unwrap().iter().map(|s| s.as_str().unwrap().into()).collect())
}
static LAST: AtomicUsize = AtomicUsize::new(0);

impl Source {
    /// Asks for a path. `take` gets the answer in pieces and says no to stop.
    fn ask(&self, path: &str, take: &mut dyn FnMut(&[u8]) -> bool) -> Result<(), Broken> {
        if !self.server.is_empty() { return get(&format!("{}/{path}", self.server.trim_end_matches('/')), take).map_err(|_| Broken::Net) }
        let (n, first) = (sites().len(), LAST.load(Ordering::Relaxed));
        for i in 0..n {
            let site = (first + i) % n;
            let mut got = false;
            match get(&format!("{}{path}", sites()[site]), &mut |b| { got = true; take(b) }) {
                Ok(()) => { LAST.store(site, Ordering::Relaxed); return Ok(()) }
                // Bytes already written cannot be taken back, so another site may only be asked when there were none
                Err(_) if got => return Err(Broken::Net),
                Err(_) => {}
            }
        }
        Err(Broken::Net)
    }

    pub fn bytes(&self, path: &str) -> Result<Vec<u8>, Broken> {
        let mut all = Vec::new();
        self.ask(path, &mut |b| { all.extend_from_slice(b); all.len() < 64 << 20 })?;
        Ok(all)
    }
    pub fn text(&self, path: &str) -> Result<String, Broken> { String::from_utf8(self.bytes(path)?).map_err(|_| Broken::File) }

    /// Fetches the parts of a file into one file and checks its size and SHA-256.
    pub fn download(&self, parts: &[String], size: u64, sha256: &str, to: &Path, on: &mut dyn FnMut(u64)) -> Result<(), Broken> {
        let half = crate::store::plus(to, ".part");
        let done = (|| {
            if let Some(dir) = to.parent() { fs::create_dir_all(dir).map_err(|_| Broken::File)? }
            let mut out = fs::File::create(&half).map_err(|_| Broken::File)?;
            let (mut sum, mut at, mut wrong) = (Sha256::new(), 0u64, false);
            for part in parts {
                self.ask(part, &mut |b| {
                    at += b.len() as u64;
                    if at > size || out.write_all(b).is_err() { wrong = true; return false }
                    sum.update(b);
                    on(at);
                    true
                }).map_err(|e| if wrong { Broken::File } else { e })?;
            }
            drop(out);
            if at != size || format!("{:x}", sum.finalize()) != sha256 { return Err(Broken::File) }
            fs::rename(&half, to).map_err(|_| Broken::File)
        })();
        let _ = fs::remove_file(&half);
        done
    }

    pub fn send(&self, path: &str, data: &[u8]) -> io::Result<()> { request(&format!("{}/{path}", self.server.trim_end_matches('/')), Some(data), &mut |_| true) }
}

fn get(url: &str, take: &mut dyn FnMut(&[u8]) -> bool) -> io::Result<()> { request(url, None, take) }
fn stopped() -> io::Error { io::Error::new(io::ErrorKind::Other, "stopped") }

/// (secure, host, port, path)
fn split(url: &str) -> io::Result<(bool, String, u16, String)> {
    let wrong = || io::Error::new(io::ErrorKind::InvalidInput, "address");
    let (secure, rest) = if let Some(r) = url.strip_prefix("https://") { (true, r) } else { (false, url.strip_prefix("http://").ok_or_else(wrong)?) };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let (host, port) = match host.rsplit_once(':') { Some((h, p)) => (h, p.parse().map_err(|_| wrong())?), None => (host, if secure { 443 } else { 80 }) };
    if host.is_empty() { return Err(wrong()) }
    Ok((secure, host.into(), port, format!("/{path}")))
}

/// Windows' own HTTP, which knows the computer's proxy and certificates.
#[cfg(windows)]
fn request(url: &str, body: Option<&[u8]>, take: &mut dyn FnMut(&[u8]) -> bool) -> io::Result<()> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle { fn drop(&mut self) { unsafe { WinHttpCloseHandle(self.0); } } }
    let hold = |h: *mut core::ffi::c_void| if h.is_null() { Err(io::Error::last_os_error()) } else { Ok(Handle(h)) };
    let check = |ok: i32| if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) };
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (secure, host, port, path) = split(url)?;
    unsafe {
        let session = hold(WinHttpOpen(wide("Aangan").as_ptr(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, null(), null(), 0))?;
        // Windows 7 and 8 know TLS 1.2 but have to be asked for it
        let tls: u32 = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
        WinHttpSetOption(session.0, WINHTTP_OPTION_SECURE_PROTOCOLS, (&tls as *const u32).cast(), 4);
        WinHttpSetTimeouts(session.0, 8000, 8000, 20000, 20000);
        let server = hold(WinHttpConnect(session.0, wide(&host).as_ptr(), port, 0))?;
        let ask = hold(WinHttpOpenRequest(server.0, wide(if body.is_some() { "POST" } else { "GET" }).as_ptr(), wide(&path).as_ptr(), null(), null(), null(), if secure { WINHTTP_FLAG_SECURE } else { 0 }))?;
        let head = wide("Content-Type: application/zip\r\n");
        let data = body.unwrap_or(&[]);
        check(WinHttpSendRequest(ask.0, if body.is_some() { head.as_ptr() } else { null() }, if body.is_some() { (head.len() - 1) as u32 } else { 0 }, data.as_ptr().cast(), data.len() as u32, data.len() as u32, 0))?;
        check(WinHttpReceiveResponse(ask.0, null_mut()))?;
        let (mut code, mut len) = (0u32, 4u32);
        check(WinHttpQueryHeaders(ask.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, null(), (&mut code as *mut u32).cast(), &mut len, null_mut()))?;
        if !(200..300).contains(&code) { return Err(io::Error::new(io::ErrorKind::NotFound, code.to_string())) }
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let mut n = 0u32;
            check(WinHttpReadData(ask.0, buffer.as_mut_ptr().cast(), buffer.len() as u32, &mut n))?;
            if n == 0 { return Ok(()) }
            if !take(&buffer[..n as usize]) { return Err(stopped()) }
        }
    }
}

/// Plain HTTP for the tests, which run on Linux against a server on the same computer.
#[cfg(not(windows))]
fn request(url: &str, body: Option<&[u8]>, take: &mut dyn FnMut(&[u8]) -> bool) -> io::Result<()> {
    use std::io::{BufRead, Read};
    let (secure, host, port, path) = split(url)?;
    if secure { return Err(io::Error::new(io::ErrorKind::Unsupported, "https")) }
    let mut s = std::net::TcpStream::connect((host.as_str(), port))?;
    write!(s, "{} {path} HTTP/1.0\r\nHost: {host}\r\nContent-Type: application/zip\r\nContent-Length: {}\r\n\r\n", if body.is_some() { "POST" } else { "GET" }, body.map_or(0, <[u8]>::len))?;
    s.write_all(body.unwrap_or(&[]))?;
    let mut r = io::BufReader::new(s);
    let mut line = String::new();
    r.read_line(&mut line)?;
    if !line.split(' ').nth(1).is_some_and(|c| c.starts_with('2')) { return Err(io::Error::new(io::ErrorKind::NotFound, line)) }
    while { line.clear(); r.read_line(&mut line)? > 2 } {}
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let n = r.read(&mut buffer)?;
        if n == 0 { return Ok(()) }
        if !take(&buffer[..n]) { return Err(stopped()) }
    }
}
