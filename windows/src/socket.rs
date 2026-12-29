//! A WebSocket for calls. Windows only has one of its own from Windows 8 on, so this one brings the little that is needed and
//! uses Windows for the encryption and the certificates (Schannel).
use crate::net::{split, to_base64};
use std::{io::{self, Read, Write}, net::{Shutdown, TcpStream, ToSocketAddrs}, sync::{atomic::{AtomicBool, Ordering::Relaxed}, mpsc, Arc, Mutex}, thread, time::Duration};

#[derive(Debug)] pub enum Heard { Opened, Text(String), Closed { http: u32, close: u32, why: String } }
enum Out { Text(String), Pong(Vec<u8>), Bye }

pub struct Socket { out: mpsc::Sender<Out>, gone: Arc<AtomicBool>, tcp: Arc<Mutex<Option<TcpStream>>> }
impl Socket {
    /// Connects on a thread of its own. `hear` gets everything that happens, and Closed once at the end.
    pub fn open(url: String, hear: impl Fn(Heard) + Send + 'static) -> Socket {
        let (tx, rx) = mpsc::channel();
        let s = Socket { out: tx.clone(), gone: Arc::default(), tcp: Arc::default() };
        let (gone, tcp) = (s.gone.clone(), s.tcp.clone());
        thread::spawn(move || {
            let (http, close, why) = run(&url, &tcp, &gone, tx, rx, &hear).unwrap_or_else(|e| (0, 0, e.to_string()));
            if !gone.load(Relaxed) { hear(Heard::Closed { http, close, why }) }
        });
        s
    }
    pub fn send(&self, s: String) { let _ = self.out.send(Out::Text(s)); }
}
impl Drop for Socket {
    fn drop(&mut self) {
        self.gone.store(true, Relaxed);
        let _ = self.out.send(Out::Bye);
        let tcp = self.tcp.clone();
        thread::spawn(move || { thread::sleep(Duration::from_millis(400)); if let Some(t) = &*tcp.lock().unwrap() { let _ = t.shutdown(Shutdown::Both); } });
    }
}

fn random() -> [u8; 16] { use std::hash::{BuildHasher, Hasher}; let mut out = [0; 16]; for c in out.chunks_mut(8) { c.copy_from_slice(&std::collections::hash_map::RandomState::new().build_hasher().finish().to_le_bytes()) } out }
fn bad(s: &str) -> io::Error { io::Error::new(io::ErrorKind::InvalidData, s) }

fn frame(op: u8, body: &[u8]) -> Vec<u8> {
    let r = random();
    let mask = [r[0], r[1], r[2], r[3]];
    let mut f = vec![0x80 | op];
    match body.len() { n @ 0..=125 => f.push(0x80 | n as u8), n @ 126..=65535 => { f.push(0x80 | 126); f.extend((n as u16).to_be_bytes()) } n => { f.push(0x80 | 127); f.extend((n as u64).to_be_bytes()) } }
    f.extend(mask);
    f.extend(body.iter().enumerate().map(|(i, b)| b ^ mask[i & 3]));
    f
}

type Ways = (Box<dyn Read + Send>, Box<dyn Write + Send>);
fn connect(url: &str, keep: &Mutex<Option<TcpStream>>) -> io::Result<(Ways, String, String)> {
    let (secure, host, port, path) = split(url)?;
    let mut last = bad("no address");
    let mut tcp = None;
    for a in (host.as_str(), port).to_socket_addrs()? { match TcpStream::connect_timeout(&a, Duration::from_secs(10)) { Ok(t) => { tcp = Some(t); break } Err(e) => last = e } }
    let tcp = tcp.ok_or(last)?;
    tcp.set_nodelay(true)?;
    tcp.set_write_timeout(Some(Duration::from_secs(20)))?;
    *keep.lock().unwrap() = Some(tcp.try_clone()?);
    let ways: Ways = if secure { tls::open(tcp, &host)? } else { (Box::new(tcp.try_clone()?), Box::new(tcp)) };
    Ok((ways, host, path))
}

/// Gives the HTTP code when the connection was refused, or the code and words it was closed with.
fn run(url: &str, tcp: &Mutex<Option<TcpStream>>, gone: &AtomicBool, tx: mpsc::Sender<Out>, rx: mpsc::Receiver<Out>, hear: &dyn Fn(Heard)) -> io::Result<(u32, u32, String)> {
    let ((mut from, mut to), host, path) = connect(url, tcp)?;
    write!(to, "GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {}\r\nSec-WebSocket-Version: 13\r\n\r\n", to_base64(&random()))?;
    to.flush()?;
    let mut rest: Vec<u8> = vec![];
    let mut buffer = vec![0u8; 32 * 1024];
    let mut more = |rest: &mut Vec<u8>| -> io::Result<()> { let n = from.read(&mut buffer)?; if n == 0 { return Err(bad("closed")) } rest.extend_from_slice(&buffer[..n]); Ok(()) };
    let end = loop { if let Some(i) = rest.windows(4).position(|w| w == b"\r\n\r\n") { break i + 4 } if rest.len() > 1 << 16 { return Err(bad("answer")) } more(&mut rest)? };
    let code: u32 = String::from_utf8_lossy(&rest[..end]).split(' ').nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    rest.drain(..end);
    if code != 101 { while rest.len() < 2000 && more(&mut rest).is_ok() {} return Ok((code, 0, String::from_utf8_lossy(&rest[..rest.len().min(2000)]).into())) }
    if gone.load(Relaxed) { return Ok((0, 1000, String::new())) }
    thread::spawn(move || for o in rx {
        let (f, last) = match o { Out::Text(s) => (frame(1, s.as_bytes()), false), Out::Pong(b) => (frame(10, &b), false), Out::Bye => (frame(8, &1000u16.to_be_bytes()), true) };
        if to.write_all(&f).and_then(|()| to.flush()).is_err() || last { return }
    });
    hear(Heard::Opened);
    let mut whole: Vec<u8> = vec![];
    loop {
        while rest.len() < 2 { more(&mut rest)? }
        let (op, last, short) = (rest[0] & 15, rest[0] & 128 != 0, (rest[1] & 127) as usize);
        if rest[1] & 128 != 0 { return Err(bad("masked")) }
        let head = match short { 126 => 4, 127 => 10, _ => 2 };
        while rest.len() < head { more(&mut rest)? }
        let n = match short { 126 => u16::from_be_bytes([rest[2], rest[3]]) as usize, 127 => u64::from_be_bytes(rest[2..10].try_into().unwrap()) as usize, n => n };
        if n > 32 << 20 { return Err(bad("size")) }
        while rest.len() < head + n { more(&mut rest)? }
        let body = rest[head..head + n].to_vec();
        rest.drain(..head + n);
        match op {
            0..=2 => { whole.extend(body); if last { hear(Heard::Text(String::from_utf8_lossy(&std::mem::take(&mut whole)).into())) } if whole.len() > 32 << 20 { return Err(bad("size")) } }
            8 => return Ok((0, body.get(..2).map_or(1005, |b| u32::from(u16::from_be_bytes([b[0], b[1]]))), String::from_utf8_lossy(body.get(2..).unwrap_or(&[])).into())),
            9 => { let _ = tx.send(Out::Pong(body)); }
            _ => {}
        }
        if gone.load(Relaxed) { return Ok((0, 1000, String::new())) }
    }
}

#[cfg(not(windows))]
mod tls { pub fn open(_: std::net::TcpStream, _: &str) -> std::io::Result<super::Ways> { Err(super::bad("https")) } }

#[cfg(windows)]
mod tls {
    use super::*;
    use std::{ffi::c_void, mem::zeroed, ptr::{null, null_mut}};
    use windows_sys::Win32::{Foundation::*, Security::{Authentication::Identity::*, Credentials::SecHandle}};

    struct Session { cred: SecHandle, ctx: SecHandle }
    // SAFETY: Schannel lets one thread encrypt while another decrypts, which is all that happens here.
    unsafe impl Send for Session {}
    unsafe impl Sync for Session {}
    impl Drop for Session { fn drop(&mut self) { unsafe { DeleteSecurityContext(&self.ctx); FreeCredentialsHandle(&self.cred); } } }
    struct From { s: Arc<Session>, tcp: TcpStream, raw: Vec<u8>, ready: Vec<u8>, over: bool }
    struct To { s: Arc<Session>, tcp: TcpStream, sizes: SecPkgContext_StreamSizes }

    fn buffer(kind: u32, p: *mut u8, n: usize) -> SecBuffer { SecBuffer { cbBuffer: n as u32, BufferType: kind, pvBuffer: p as *mut c_void } }
    fn list(b: &mut [SecBuffer]) -> SecBufferDesc { SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: b.len() as u32, pBuffers: b.as_mut_ptr() } }
    fn wrong(code: i32) -> io::Error { bad(&format!("tls {code:08x}")) }

    /// Shakes hands. Windows checks the certificate against its own list and the name of the host.
    pub fn open(mut tcp: TcpStream, host: &str) -> io::Result<Ways> {
        unsafe {
            let mut give: SCHANNEL_CRED = zeroed();
            give.dwVersion = SCHANNEL_CRED_VERSION;
            give.grbitEnabledProtocols = SP_PROT_TLS1_2_CLIENT;
            give.dwFlags = SCH_CRED_AUTO_CRED_VALIDATION | SCH_CRED_NO_DEFAULT_CREDS | SCH_USE_STRONG_CRYPTO;
            let (mut cred, mut until) = (zeroed(), 0i64);
            let r = AcquireCredentialsHandleW(null(), UNISP_NAME_W, SECPKG_CRED_OUTBOUND, null(), (&give as *const SCHANNEL_CRED).cast(), None, null(), &mut cred, &mut until);
            if r != SEC_E_OK { return Err(wrong(r)) }
            let mut s = Session { cred, ctx: zeroed() };
            let name: Vec<u16> = host.encode_utf16().chain([0]).collect();
            let flags = ISC_REQ_SEQUENCE_DETECT | ISC_REQ_REPLAY_DETECT | ISC_REQ_CONFIDENTIALITY | ISC_REQ_ALLOCATE_MEMORY | ISC_REQ_STREAM;
            let (mut raw, mut first) = (Vec::<u8>::new(), true);
            tcp.set_read_timeout(Some(Duration::from_secs(15)))?;
            loop {
                let mut give = [buffer(SECBUFFER_TOKEN, raw.as_mut_ptr(), raw.len()), buffer(SECBUFFER_EMPTY, null_mut(), 0)];
                let mut back = [buffer(SECBUFFER_TOKEN, null_mut(), 0)];
                let (give_list, mut back_list) = (list(&mut give), list(&mut back));
                let mut got = 0;
                let old = s.ctx;
                let r = InitializeSecurityContextW(&s.cred, if first { null() } else { &old }, name.as_ptr(), flags, 0, 0, if first { null() } else { &give_list }, 0, &mut s.ctx, &mut back_list, &mut got, &mut until);
                if !back[0].pvBuffer.is_null() {
                    let sent = if back[0].cbBuffer > 0 { tcp.write_all(std::slice::from_raw_parts(back[0].pvBuffer as *const u8, back[0].cbBuffer as usize)) } else { Ok(()) };
                    FreeContextBuffer(back[0].pvBuffer);
                    sent?;
                }
                if r != SEC_E_INCOMPLETE_MESSAGE && !first { let left = if give[1].BufferType == SECBUFFER_EXTRA { give[1].cbBuffer as usize } else { 0 }; raw.drain(..raw.len() - left); }
                first = false;
                match r {
                    SEC_E_OK => break,
                    SEC_I_CONTINUE_NEEDED if !raw.is_empty() => continue,
                    SEC_I_CONTINUE_NEEDED | SEC_E_INCOMPLETE_MESSAGE => { let mut b = [0u8; 8192]; let n = tcp.read(&mut b)?; if n == 0 { return Err(bad("closed")) } raw.extend_from_slice(&b[..n]) }
                    SEC_I_INCOMPLETE_CREDENTIALS => continue,
                    _ => return Err(wrong(r)),
                }
            }
            tcp.set_read_timeout(None)?;
            let mut sizes: SecPkgContext_StreamSizes = zeroed();
            let r = QueryContextAttributesW(&s.ctx, SECPKG_ATTR_STREAM_SIZES, (&mut sizes as *mut SecPkgContext_StreamSizes).cast());
            if r != SEC_E_OK { return Err(wrong(r)) }
            let s = Arc::new(s);
            Ok((Box::new(From { s: s.clone(), tcp: tcp.try_clone()?, raw, ready: vec![], over: false }), Box::new(To { s, tcp, sizes })))
        }
    }
    impl Read for From {
        fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
            loop {
                if !self.ready.is_empty() { let n = self.ready.len().min(out.len()); out[..n].copy_from_slice(&self.ready[..n]); self.ready.drain(..n); return Ok(n) }
                if self.over { return Ok(0) }
                if !self.raw.is_empty() {
                    let mut b = [buffer(SECBUFFER_DATA, self.raw.as_mut_ptr(), self.raw.len()), buffer(SECBUFFER_EMPTY, null_mut(), 0), buffer(SECBUFFER_EMPTY, null_mut(), 0), buffer(SECBUFFER_EMPTY, null_mut(), 0)];
                    let d = list(&mut b);
                    let r = unsafe { DecryptMessage(&self.s.ctx, &d, 0, null_mut()) };
                    match r {
                        SEC_E_OK | SEC_I_CONTEXT_EXPIRED => {
                            for x in &b { if x.BufferType == SECBUFFER_DATA { self.ready.extend_from_slice(unsafe { std::slice::from_raw_parts(x.pvBuffer as *const u8, x.cbBuffer as usize) }) } }
                            let left = b.iter().find(|x| x.BufferType == SECBUFFER_EXTRA).map_or(0, |x| x.cbBuffer as usize);
                            self.raw.drain(..self.raw.len() - left);
                            if r != SEC_E_OK { self.over = true }
                            continue;
                        }
                        SEC_E_INCOMPLETE_MESSAGE => {}
                        _ => return Err(wrong(r)),
                    }
                }
                let mut b = [0u8; 16384];
                let n = self.tcp.read(&mut b)?;
                if n == 0 { self.over = true } else { self.raw.extend_from_slice(&b[..n]) }
            }
        }
    }
    impl Write for To {
        fn write(&mut self, d: &[u8]) -> io::Result<usize> {
            let n = d.len().min(self.sizes.cbMaximumMessage as usize);
            if n == 0 { return Ok(0) }
            let (h, t) = (self.sizes.cbHeader as usize, self.sizes.cbTrailer as usize);
            let mut m = vec![0u8; h + n + t];
            m[h..h + n].copy_from_slice(&d[..n]);
            let p = m.as_mut_ptr();
            let mut b = unsafe { [buffer(SECBUFFER_STREAM_HEADER, p, h), buffer(SECBUFFER_DATA, p.add(h), n), buffer(SECBUFFER_STREAM_TRAILER, p.add(h + n), t), buffer(SECBUFFER_EMPTY, null_mut(), 0)] };
            let l = list(&mut b);
            let r = unsafe { EncryptMessage(&self.s.ctx, 0, &l, 0) };
            if r != SEC_E_OK { return Err(wrong(r)) }
            let all: usize = b[..3].iter().map(|x| x.cbBuffer as usize).sum();
            self.tcp.write_all(&m[..all])?;
            Ok(n)
        }
        fn flush(&mut self) -> io::Result<()> { self.tcp.flush() }
    }
}
