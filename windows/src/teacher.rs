//! Habre: the key, the conversation, the call and the written answers. All of it lives here and not in a screen, so a call goes
//! on while the reader looks around. core/js/teacher.js decides what is said and when; it runs in the native core.
use crate::{app::*, hand::{self, Hands}, net::{self, request, Ask}, socket::{self, Socket}, sound::{CallSound, Ending}, store::*, task::*, tools::{list, own}, ui::board::Board};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, fs, path::{Path, PathBuf}, rc::Rc};

/// One message of the conversation. who is me or teacher.
#[derive(Default)] pub struct Message { pub who: &'static str, pub text: RefCell<String>, pub photo: bool, pub error: RefCell<String>, pub board: RefCell<Option<Rc<Board>>>, /** what was found on the internet, to choose from */ pub found: RefCell<Vec<Value>>, /** the text cut into blocks, and which text that was */ pub blocks: RefCell<(String, Value)>, /** in-memory payload for retrying or editing a failed turn; never saved to thread.json */ pub retry: RefCell<Option<(String, String)>> }
impl Message { fn of(who: &str, text: impl Into<String>) -> Rc<Message> { Rc::new(Message { who: if who == "me" { "me" } else { "teacher" }, text: RefCell::new(text.into()), ..Message::default() }) } }

pub const VOICES: [&str; 5] = ["Leda", "Kore", "Aoede", "Puck", "Charon"];
pub struct Teach {
    folder: PathBuf, key: String, about: Value, pub offered: bool, pub thread: Vec<Rc<Message>>, pub used: Value, pub call: Option<Rc<Call>>, pub answer: Option<Rc<Answer>>, away: Task, /** the photo that was sent last, so that it can still be read a question later */ pub shown: String, /** single-slot pending question for Ask Habre handoffs */ pub pending: String, starting_call: bool, retryable: Vec<String>, /** what Habre found last, and the sheet that shows it */ pub results: Vec<Value>, pub offer: u64,
    /// Other addresses, for the tests.
    pub live: Option<String>, pub chat: Option<String>,
}

fn read(dir: &Path, name: &str) -> Value { fs::read(dir.join(name)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null) }

impl Teach {
    pub fn load(dir: &Path) -> Teach {
        let folder = dir.join("teacher");
        let key = fs::read(folder.join("key.bin")).ok().and_then(|b| locked(&b, false)).and_then(|b| String::from_utf8(b).ok()).unwrap_or_default();
        let thread = read(&folder, "thread.json")["all"].as_array().into_iter().flatten().map(|m| Rc::new(Message { who: if m["who"] == "me" { "me" } else { "teacher" }, text: RefCell::new(m["text"].as_str().unwrap_or("").into()), photo: m["photo"] == true, error: RefCell::new(m["error"].as_str().unwrap_or("").into()), board: RefCell::new((!m["board"].is_null()).then(|| Board::of(m["board"].clone()))), ..Message::default() })).collect();
        let used = match read(&folder, "used.json") { Value::Null => json!({}), v => v };
        let retryable = ["net", "busy", "limit", "empty", "ended", "refused"].iter().map(|s| (*s).to_string()).collect();
        Teach { offered: net::site()["teacher"] == true, key, about: Value::Null, thread, used, call: None, answer: None, away: Task::default(), shown: String::new(), pending: String::new(), starting_call: false, retryable, results: vec![], offer: 0, live: None, chat: None, folder }
    }
    pub fn begin(app: &mut App) {
        if !app.teacher.offered { return }
        app.tasks.start(async {
            let v = own("talk", "about", json!([])).await;
            on(|a| {
                if let Some(arr) = v["retryable"].as_array() {
                    let r: Vec<String> = arr.iter().filter_map(|x| x.as_str().map(str::to_string)).collect();
                    if !r.is_empty() { a.teacher.retryable = r }
                }
                a.teacher.about = v;
            });
            count(Value::Null).await
        });
    }
    pub fn ready(&self) -> bool { !self.key.is_empty() }
    pub fn can_retry(&self, kind: &str) -> bool { self.retryable.iter().any(|k| k == kind) }
    pub fn queue(&mut self, text: &str) { let q = text.trim(); if !q.is_empty() { self.pending = q.into() } }
    pub fn clear_queue(&mut self) { self.pending.clear() }
    /// The models for writing: id and name.
    pub fn models(&self) -> Vec<(String, String)> { self.about["models"].as_array().into_iter().flatten().map(|m| (m["id"].as_str().unwrap_or("").into(), m["name"].as_str().unwrap_or("").into())).collect() }
    fn live_model(&self) -> String { self.about["live"].as_str().unwrap_or("").into() }
    fn keep(&self) {
        let all: Vec<Value> = self.thread.iter().skip(self.thread.len().saturating_sub(120)).map(|m| json!({"who": m.who, "text": *m.text.borrow(), "photo": m.photo, "error": *m.error.borrow(), "board": m.board.borrow().as_ref().map(|b| b.raw())})).collect();
        let _ = write(&self.folder.join("thread.json"), json!({"all": all}).to_string().as_bytes());
    }
    pub fn keep_key(&mut self, k: &str) { self.key = k.into(); if let Some(b) = locked(k.as_bytes(), true) { let _ = write(&self.folder.join("key.bin"), &b); } }
    /// The face Habre makes now.
    pub fn mood(&self) -> String {
        if let Some(c) = &self.call { let s = c.state.borrow(); if c.glad.get() { "happy".into() } else if c.muted.get() && *s == "listening" { "muted".into() } else { s.clone() } } else { self.answer.as_ref().map_or("idle".into(), |a| a.state.borrow().clone()) }
    }
    /// The window is out of sight: nothing is heard, and after a moment the call ends.
    pub fn hidden(app: &mut App, on_: bool) {
        app.teacher.away.clone().cancel(app);
        let Some(me) = app.teacher.call.clone() else { return };
        me.sound.mute(on_ || me.muted.get());
        if on_ { me.camera.set(false); app.teacher.away = app.tasks.start(async { sleep(20000.0).await; on(|a| if a.teacher.call.is_some() { hang_up(a); a.say(t("call.left")) }) }) }
    }
}

/// The key is only readable by this user of this computer.
#[cfg(windows)]
fn locked(d: &[u8], lock: bool) -> Option<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    unsafe {
        let give = CRYPT_INTEGER_BLOB { cbData: d.len() as u32, pbData: d.as_ptr() as *mut u8 };
        let mut back = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
        let ok = if lock { CryptProtectData(&give, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut back) } else { CryptUnprotectData(&give, null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut back) };
        if ok == 0 { return None }
        let v = std::slice::from_raw_parts(back.pbData, back.cbData as usize).to_vec();
        LocalFree(back.pbData.cast());
        Some(v)
    }
}
#[cfg(not(windows))]
fn locked(d: &[u8], _: bool) -> Option<Vec<u8>> { Some(d.to_vec()) }

pub fn forget(a: &mut App) { a.teacher.pending.clear(); hang_up(a); if let Some(x) = a.teacher.answer.clone() { x.stop(a) } a.teacher.key.clear(); let _ = fs::remove_file(a.teacher.folder.join("key.bin")); a.ui.live = true }
pub fn clear(a: &mut App) { a.teacher.pending.clear(); if let Some(x) = a.teacher.answer.clone() { x.stop(a) } a.teacher.shown.clear(); a.teacher.thread.clear(); a.teacher.keep(); a.ui.live = true }
pub fn payload_of(a: &App, reply: &Rc<Message>) -> Option<(String, String)> {
    if let Some(p) = reply.retry.borrow().clone() { return Some(p) }
    let i = a.teacher.thread.iter().position(|m| Rc::ptr_eq(m, reply))?;
    if i > 0 && a.teacher.thread[i - 1].who == "me" { return Some((a.teacher.thread[i - 1].text.borrow().clone(), String::new())) }
    None
}
pub fn flush(a: &mut App) {
    if !a.teacher.ready() || a.teacher.answer.is_some() || a.teacher.call.is_some() || a.teacher.starting_call { return }
    if !a.teacher.pending.is_empty() { let q = std::mem::take(&mut a.teacher.pending); a.ui.live = true; ask(a, &q, String::new()); }
}
pub async fn count(add: Value) {
    let was = on(|a| a.teacher.used.clone());
    let v = own("talk", "count", if add.is_null() { json!([was, now()]) } else { json!([was, now(), add]) }).await;
    if v.is_object() { on(|a| { a.teacher.used = v; a.ui.live = true; if !add.is_null() { let _ = write(&a.teacher.folder.join("used.json"), a.teacher.used.to_string().as_bytes()); } }) }
}
fn spend(a: &mut App, add: Value) { a.tasks.start(count(add)); }

/// Asks Google whether the key works and keeps it if it does. Gives an empty text or what went wrong.
pub async fn save_key(typed: String) -> String {
    let k: String = typed.chars().filter(|c| ('!'..='~').contains(c)).collect();
    if k.len() < 20 { return "key".into() }
    let (key, to) = (k.clone(), on(|a| a.teacher.chat.as_ref().map(|c| c.replace("/chat", "/models"))).unwrap_or_else(|| "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1".into()));
    let r = away(move || { let mut all = vec![]; request(&Ask { url: &to, headers: &[("x-goog-api-key", &key)], ..Ask::default() }, &mut |_, b| { all.extend_from_slice(b); all.len() < 100_000 }).map(|r| (r.code, String::from_utf8_lossy(&all).into_owned())) }).await;
    let Ok((code, text)) = r else { return "net".into() };
    if code != 200 { let v = own("talk", "failure", json!([{"http": code, "message": text}])).await; return v["kind"].as_str().unwrap_or("net").replace("refused", "key") }
    on(|a| { a.teacher.keep_key(&k); flush(a); a.ui.live = true });
    String::new()
}

/// The machine of a call or an answer: one step at a time, in the order in which things happened.
type Step = Told<Result<String, String>>;
struct Talk { n: Cell<u64>, steps: RefCell<Option<Send1<Step>>> }
impl Talk {
    fn step(&self, a: &mut App, what: &str, given: Vec<Value>) {
        let Some(s) = &*self.steps.borrow() else { return };
        let mut all = vec![json!(self.n.get()), json!(what)];
        all.extend(given);
        let g = Value::from(all).to_string();
        s.send(a.tools.call("talk", move |m| m.ask("talk", &g)));
    }
    fn end(&self) { *self.steps.borrow_mut() = None }
}
async fn begin(talk: &Talk, kind: &str, given: Value) -> Take<Step> {
    let n = own("talk", "begin", json!([kind, given])).await;
    talk.n.set(n.as_u64().unwrap_or(0));
    let (send, take) = queue();
    *talk.steps.borrow_mut() = Some(send);
    on(|a| talk.step(a, "start", vec![]));
    take
}
async fn next(take: &mut Take<Step>) -> Option<Value> { let s = take.next().await?.await?; Some(s.ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)) }
fn settings(a: &App, most: usize) -> Value { let all = &a.teacher.thread; json!({"app": if english() { "en" } else { "ne" }, "now": hand::now(a), "before": all.iter().skip(all.len().saturating_sub(most)).map(|m| json!({"who": m.who, "text": *m.text.borrow()})).collect::<Vec<_>>()}) }

/// What our own ear has heard so far.
#[derive(Default)] pub struct Ear { pub all: Vec<f32>, ending: Ending, pub over: bool }
impl Ear { fn take(&mut self, b64: &str) { let p: Vec<f32> = net::from_base64(b64).chunks_exact(2).map(|x| f32::from(i16::from_le_bytes([x[0], x[1]])) / 32768.0).collect(); self.over |= self.ending.over(&p) || self.all.len() > 22 * 16000; self.all.extend(p) } }

pub struct Call {
    from: u64, pub state: RefCell<String>, pub lines: RefCell<Vec<(String, String)>>, pub busy: RefCell<String>, pub muted: Cell<bool>, pub board: Rc<Board>, /** the board is on the screen, and fills it */ pub open: Cell<bool>, pub big: Cell<bool>, pub camera: Cell<bool>, glad: Cell<bool>, smiled: Cell<bool>,
    pub held: Cell<u32>, pub sounding: Cell<bool>, /** our own ear, while it listens: it gets the pieces instead of Google */ pub ear: RefCell<Option<Ear>>, /** asks the camera for a whole picture, and that picture */ pub want: std::sync::Arc<std::sync::atomic::AtomicBool>, pub full: RefCell<Option<Vec<u8>>>, ready: Cell<bool>, sound: CallSound, socket: RefCell<Option<(u64, Socket)>>, sockets: Cell<u64>, talk: Talk, tokens: Cell<u64>, frame: Vec<String>, piece: Vec<String>, /** the last pictures of the camera, to show them */ pub eye: RefCell<Vec<(u64, std::sync::Arc<Vec<u8>>)>>,
}
impl Call {
    pub fn mic(&self) -> f32 { self.sound.mic() }
    pub fn voice(&self) -> f32 { self.sound.voice() }
    pub fn bright(&self) -> f32 { self.sound.bright() }
    pub fn seconds(&self) -> u64 { (now() - self.from) / 1000 }
    fn send(&self, s: String) { if let Some((_, x)) = &*self.socket.borrow() { x.send(s) } }
    /// A camera picture for the teacher, as base64 JPEG.
    pub fn picture(&self, b64: &str) { if self.ready.get() { self.send(format!("{}{b64}{}", self.frame[0], self.frame[1])) } }
}
fn smile(a: &mut App, me: &Rc<Call>, ms: f64) { me.glad.set(true); let me = me.clone(); a.tasks.start(async move { sleep(ms).await; me.glad.set(false) }); }

/// Starts a call.
pub async fn start_call() -> bool {
    if on(|a| a.teacher.call.is_some() || !a.teacher.ready()) { return on(|a| a.teacher.call.is_some()) }
    on(|a| { a.teacher.starting_call = true; if let Some(x) = a.teacher.answer.clone() { x.stop(a) } });
    let (pieces, mut heard) = queue::<String>();
    let (tell, mut told) = queue::<bool>();
    let Some(sound) = away(move || CallSound::open(move |p| pieces.send(p), move |s| { tell.send(s); })).await else { on(|a| { a.teacher.starting_call = false; a.say(t("call.nomic")) }); return false };
    let me = on(|a| {
        let two = |k: &str| { let l = list(&a.teacher.about[k]); if l.len() == 2 { l } else { vec![String::new(); 2] } };
        let me = Rc::new(Call { from: now(), state: RefCell::new("connecting".into()), lines: RefCell::default(), busy: RefCell::default(), muted: Cell::new(false), board: Board::new(if a.ui.w >= 900.0 { a.ui.w * 0.6 - 110.0 } else { a.ui.w - 72.0 }), open: Cell::new(false), big: Cell::new(false), camera: Cell::new(false), glad: Cell::new(false), smiled: Cell::new(false), held: Cell::new(0), sounding: Cell::new(false), ear: RefCell::default(), want: Default::default(), full: RefCell::default(), ready: Cell::new(false), sound, socket: RefCell::default(), sockets: Cell::new(0), talk: Talk { n: Cell::new(0), steps: RefCell::default() }, tokens: Cell::new(0), frame: two("frame"), piece: two("sound"), eye: RefCell::default() });
        a.teacher.call = Some(me.clone());
        a.teacher.starting_call = false;
        me
    });
    let given = on(|a| { let mut g = settings(a, 12); g["voice"] = json!(a.state.voice); g });
    let mut steps = begin(&me.talk, "call", given).await;
    on(|a| {
        let x = me.clone();
        a.tasks.start(async move { while let Some(p) = heard.next().await { if let Some(e) = &mut *x.ear.borrow_mut() { e.take(&p) } else if x.ready.get() && !x.muted.get() && x.held.get() == 0 { x.send(format!("{}{p}{}", x.piece[0], x.piece[1])) } } });
        let x = me.clone();
        a.tasks.start(async move { while let Some(s) = told.next().await { on(|a| { x.sounding.set(s); x.talk.step(a, "sounding", vec![json!(s)]); a.ui.live = true }) } });
        let x = me.clone();
        a.tasks.start(async move { while on(|a| going(a, &x)) { sleep(1000.0).await; on(|a| { a.ui.live = true; x.talk.step(a, "second", vec![json!(x.muted.get() || x.held.get() > 0)]) }) } });
        let x = me.clone();
        a.tasks.start(async move { while let Some(r) = next(&mut steps).await { on(|a| if going(a, &x) { shown(a, &x, &r); for d in r["do"].as_array().into_iter().flatten() { act(a, &x, d) } }) } });
    });
    true
}
pub fn going(a: &App, me: &Rc<Call>) -> bool { a.teacher.call.as_ref().is_some_and(|c| Rc::ptr_eq(c, me)) }
fn shown(a: &mut App, me: &Rc<Call>, r: &Value) {
    let v = &r["view"];
    if !v.is_object() { return }
    me.ready.set(r["ready"] == true);
    *me.state.borrow_mut() = v["state"].as_str().unwrap_or("").into();
    *me.lines.borrow_mut() = v["lines"].as_array().into_iter().flatten().map(|l| (l["who"].as_str().unwrap_or("").into(), l["text"].as_str().unwrap_or("").into())).collect();
    *me.busy.borrow_mut() = v["busy"][0]["name"].as_str().unwrap_or("").into();
    let n = v["tokens"].as_u64().unwrap_or(0);
    if n > me.tokens.get() { let model = a.teacher.live_model(); spend(a, json!({"model": model, "tokens": n - me.tokens.replace(n)})) }
    a.ui.live = true;
}
fn act(a: &mut App, me: &Rc<Call>, d: &Value) {
    let text = |k: &str| d[k].as_str().unwrap_or("").to_string();
    if d["open"] == true {
        let url = format!("{}?key={}", a.teacher.live.clone().unwrap_or_else(|| a.teacher.about["socket"].as_str().unwrap_or("").into()), net::quoted(&a.teacher.key));
        let n = me.sockets.get() + 1;
        me.sockets.set(n);
        let (send, mut take) = queue();
        *me.socket.borrow_mut() = Some((n, Socket::open(url, move |h| { send.send(h); })));
        let me = me.clone();
        a.tasks.start(async move { while let Some(h) = take.next().await {
            if me.socket.borrow().as_ref().map(|s| s.0) != Some(n) { return }
            on(|a| match h {
                socket::Heard::Opened => me.talk.step(a, "opened", vec![]),
                socket::Heard::Text(s) => me.talk.step(a, "message", vec![json!(s)]),
                socket::Heard::Closed { http, close, why } => { *me.socket.borrow_mut() = None; me.ready.set(false); me.talk.step(a, "closed", vec![json!({"http": http, "close": close, "message": why})]) }
            });
        } });
    }
    if d["close"] == true { me.ready.set(false); *me.socket.borrow_mut() = None }
    if d["send"].is_string() { me.send(text("send")) }
    if d["play"].is_string() { if !me.smiled.replace(true) { smile(a, me, 2200.0) } me.sound.play(net::from_base64(d["play"].as_str().unwrap())) }
    if d["hush"] == true { me.sound.hush() }
    if d["tool"].is_object() {
        let (x, me) = (d["tool"].clone(), me.clone());
        a.tasks.start(async move {
            let name = x["name"].as_str().unwrap_or("").to_string();
            let r = hand::act(&name, x["args"].clone(), Hands { call: Some(me.clone()), reply: None }).await;
            on(|a| { if name == "save_word" { smile(a, &me, 1500.0) } if going(a, &me) { me.talk.step(a, "done", vec![x["id"].clone(), r.0, json!(r.1)]) } });
        });
    }
    if let Some(ms) = d["wake"].as_f64() { let me = me.clone(); a.tasks.start(async move { sleep(ms).await; on(|a| if going(a, &me) { me.talk.step(a, "woke", vec![]) }) }); }
    if d["over"].is_string() { finish(a, me, &text("over")) }
}
fn finish(a: &mut App, me: &Rc<Call>, why: &str) {
    if !going(a, me) { return }
    a.teacher.call = None;
    me.talk.end(); me.sound.close(); *me.socket.borrow_mut() = None; me.camera.set(false);
    let s = me.seconds();
    let model = a.teacher.live_model();
    spend(a, json!({"model": model, "seconds": s, "requests": 1, "full": why == "limit"}));
    for (who, text) in me.lines.borrow().iter() { if !text.trim().is_empty() { a.teacher.thread.push(Message::of(who, text.trim())) } }
    if me.board.some() { let m = Message::of("teacher", ""); *m.board.borrow_mut() = Some(me.board.clone()); a.teacher.thread.push(m) }
    a.teacher.keep();
    a.say(if why.is_empty() { tf("call.ended", &[("time", clock(s))]) } else { t(&format!("teacher.error.{why}")) });
    if matches!(&*a.view(), View::Call) { a.go(View::Teacher) }
}
pub fn hang_up(a: &mut App) { if let Some(c) = a.teacher.call.clone() { c.talk.step(a, "end", vec![]) } }
pub fn mute(a: &mut App, on: bool) { if let Some(c) = &a.teacher.call { c.muted.set(on); c.sound.mute(on) } a.ui.live = true }
/// Shows Habre the board as it is, and asks what he thinks of it if `ask` is set.
pub fn show_board(a: &mut App, ask: bool) {
    let Some(c) = a.teacher.call.clone().filter(|c| c.board.some()) else { return };
    let r = c.board.photo(&mut a.ui, 1024.0);
    a.tasks.start(async move { let s = away(move || net::to_base64(&crate::ui::image::jpeg(&r))).await; on(|a| if going(a, &c) { c.talk.step(a, "seen", vec![json!(s), json!(ask)]) }) });
}
pub fn write_to(a: &mut App, s: &str) { if let Some(c) = a.teacher.call.clone() { c.talk.step(a, "write", vec![json!(s)]) } }

// Written answers
pub struct Answer { pub reply: Rc<Message>, pub state: RefCell<String>, pub doing: RefCell<String>, talk: Talk, tokens: Cell<u64>, requests: Cell<u64>, net: RefCell<Task> }
impl Answer { pub fn stop(&self, a: &mut App) { if self.talk.n.get() > 0 { self.talk.step(a, "stop", vec![]) } } }
fn current(a: &App, me: &Rc<Answer>) -> bool { a.teacher.answer.as_ref().is_some_and(|c| Rc::ptr_eq(c, me)) }

fn run_turn(a: &mut App, reply: Rc<Message>, before: Vec<Value>, raw_text: String, photo: String) {
    let words = if raw_text.trim().is_empty() { t("teacher.photo.added") } else { raw_text.trim().to_string() };
    *reply.retry.borrow_mut() = Some((raw_text, photo.clone()));
    let given = json!({"app": if english() { "en" } else { "ne" }, "now": hand::now(a), "before": before, "model": a.state.model, "ask": words, "image": photo});
    let me = Rc::new(Answer { reply, state: RefCell::new("thinking".into()), doing: RefCell::default(), talk: Talk { n: Cell::new(0), steps: RefCell::default() }, tokens: Cell::new(0), requests: Cell::new(0), net: RefCell::default() });
    if !photo.is_empty() { a.teacher.shown = photo }
    a.teacher.answer = Some(me.clone());
    a.ui.live = true;
    a.tasks.start(async move {
        let mut steps = begin(&me.talk, "answer", given).await;
        while let Some(r) = next(&mut steps).await {
            on(|a| {
                if !current(a, &me) { return }
                let v = &r["view"];
                if v.is_object() {
                    *me.reply.text.borrow_mut() = v["text"].as_str().unwrap_or("").trim().into();
                    *me.state.borrow_mut() = v["state"].as_str().unwrap_or("").into();
                    *me.doing.borrow_mut() = v["used"].as_array().and_then(|u| u.last()).and_then(|u| u.as_str()).unwrap_or("").into();
                    me.tokens.set(v["tokens"].as_u64().unwrap_or(0)); me.requests.set(v["requests"].as_u64().unwrap_or(0));
                    a.ui.live = true;
                }
                for d in r["do"].as_array().into_iter().flatten() { answer_act(a, &me, d) }
            });
        }
    });
}

/// Asks in writing. `photo` is a base64 JPEG or empty.
pub fn ask(a: &mut App, text: &str, photo: String) {
    if !a.teacher.ready() || a.teacher.answer.is_some() || a.teacher.call.is_some() || text.trim().is_empty() && photo.is_empty() { return }
    let words = if text.trim().is_empty() { t("teacher.photo.added") } else { text.trim().to_string() };
    let all = &a.teacher.thread;
    let before = all.iter().skip(all.len().saturating_sub(24)).map(|m| json!({"who": m.who, "text": *m.text.borrow()})).collect();
    let reply = Message::of("teacher", "");
    a.teacher.thread.push(Rc::new(Message { who: "me", text: RefCell::new(words), photo: !photo.is_empty(), ..Message::default() }));
    a.teacher.thread.push(reply.clone());
    a.teacher.keep();
    run_turn(a, reply, before, text.to_string(), photo);
}

/// Retries a failed written reply in place without appending a duplicate learner bubble.
pub fn retry(a: &mut App, reply: Rc<Message>) {
    if !a.teacher.ready() || a.teacher.answer.is_some() || a.teacher.call.is_some() { return }
    let Some((raw, photo)) = payload_of(a, &reply) else { return };
    let Some(idx) = a.teacher.thread.iter().position(|m| Rc::ptr_eq(m, &reply)) else { return };
    let end = if idx > 0 && a.teacher.thread[idx - 1].who == "me" { idx - 1 } else { idx };
    let slice = &a.teacher.thread[..end];
    let before = slice.iter().skip(slice.len().saturating_sub(24)).map(|m| json!({"who": m.who, "text": *m.text.borrow()})).collect();
    reply.error.borrow_mut().clear();
    reply.text.borrow_mut().clear();
    *reply.board.borrow_mut() = None;
    reply.found.borrow_mut().clear();
    a.teacher.keep();
    run_turn(a, reply, before, raw, photo);
}
fn answer_act(a: &mut App, me: &Rc<Answer>, d: &Value) {
    if d["fetch"].is_object() {
        let url = a.teacher.chat.clone().unwrap_or_else(|| d["fetch"]["url"].as_str().unwrap_or("").into());
        let (body, key) = (d["fetch"]["body"].as_str().unwrap_or("").to_string(), a.teacher.key.clone());
        let me2 = me.clone();
        let task = a.tasks.start(async move {
            let (send, mut take) = queue::<(&'static str, Value)>();
            std::thread::spawn(move || {
                let (mut rest, mut wrong, mut open) = (Vec::<u8>::new(), Vec::<u8>::new(), true);
                let r = request(&Ask { url: &url, headers: &[("Content-Type", "application/json"), ("x-goog-api-key", &key)], body: Some(body.as_bytes()), wait: 60 }, &mut |code, b| {
                    if code != 200 { wrong.extend_from_slice(b); return wrong.len() < 100_000 }
                    rest.extend_from_slice(b);
                    while let Some(i) = rest.iter().position(|c| *c == b'\n') { let l: Vec<u8> = rest.drain(..=i).collect(); let l = String::from_utf8_lossy(&l); if l.starts_with("data:") { open = send.send(("line", json!(l.trim_end()))) } }
                    open && send.open()
                });
                match r {
                    Ok(r) if r.code == 200 => { let l = String::from_utf8_lossy(&rest); if l.starts_with("data:") { send.send(("line", json!(l.trim_end()))); } send.send(("ended", Value::Null)); }
                    Ok(r) => { send.send(("failed", json!({"http": r.code, "message": String::from_utf8_lossy(&wrong)}))); }
                    Err(_) => { send.send(("failed", json!({"message": ""}))); }
                }
            });
            while let Some((what, v)) = take.next().await { on(|a| me2.talk.step(a, what, if v.is_null() { vec![] } else { vec![v] })) }
        });
        *me.net.borrow_mut() = task;
    }
    if d["tool"].is_object() {
        let (x, me) = (d["tool"].clone(), me.clone());
        a.tasks.start(async move { let r = hand::act(x["name"].as_str().unwrap_or(""), x["args"].clone(), Hands { call: None, reply: Some(me.reply.clone()) }).await; on(|a| if current(a, &me) { me.talk.step(a, "done", vec![x["id"].clone(), r.0, json!(r.1)]) }) });
    }
    if let Some(why) = d["over"].as_str() {
        a.teacher.answer = None;
        me.talk.end();
        me.net.borrow().cancel(a);
        let model = a.state.model.clone();
        spend(a, json!({"model": model, "requests": me.requests.get(), "tokens": me.tokens.get(), "full": why == "limit"}));
        *me.reply.error.borrow_mut() = why.into();
        if why.is_empty() { *me.reply.retry.borrow_mut() = None }
        if me.reply.text.borrow().is_empty() && why.is_empty() && me.reply.found.borrow().is_empty() && !me.reply.board.borrow().as_ref().is_some_and(|b| b.some()) { a.teacher.thread.retain(|m| !Rc::ptr_eq(m, &me.reply)) }
        a.teacher.keep();
        a.ui.live = true;
        if a.teacher.call.is_none() && !a.teacher.starting_call && !a.teacher.pending.is_empty() { a.tasks.start(async { on(flush); }); }
    }
}
