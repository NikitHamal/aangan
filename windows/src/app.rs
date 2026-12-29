//! The app: what is open, what is on its way, and the frame around every screen. Nothing here knows about Windows.
use crate::{books::*, net::{Broken, Source}, screens::*, store::*, tools::{Tools, Wake}, ui::{canvas::*, kit::{palette, Palette}, text::*, *}};
use std::{collections::HashMap, path::{Path, PathBuf}, rc::Rc, sync::{mpsc::{channel, Receiver, Sender}, Arc}, thread};

type Done = Box<dyn FnOnce(&mut App) + Send>;
/// Work on other threads, whose results come back to the window's thread.
#[derive(Clone)] pub struct Jobs { tx: Sender<Done>, wake: Wake }
impl Jobs {
    pub fn done(&self, f: impl FnOnce(&mut App) + Send + 'static) { let _ = self.tx.send(Box::new(f)); (self.wake)() }
    pub fn run<T: Send + 'static>(&self, work: impl FnOnce() -> T + Send + 'static, then: impl FnOnce(&mut App, T) + Send + 'static) { let j = self.clone(); thread::spawn(move || { let r = work(); j.done(move |a| then(a, r)) }); }
}

/// What only the window can do.
pub trait Shell {
    fn open_link(&self, url: &str);
    fn pick(&self, photo: bool) -> Option<PathBuf>;
    fn save_as(&self, name: &str) -> Option<PathBuf>;
}

pub enum View { Start(usize), Read, Practise, Studio, Settings, Reader(Box<reader::Reader>), Quiz(Box<practice::Quiz>), PickBook, Photo(Box<studio::Photo>), Begin(Box<studio::Begin>), Edit(Box<studio::Editor>), Gone }
pub struct Screen { pub serial: u64, pub view: View }
pub enum Sheet { Book(String), Tool(String, Act), Delete(String), Check }

pub struct App {
    pub ui: Ui, pub jobs: Jobs, inbox: Receiver<Done>, pub shell: Rc<dyn Shell>,
    pub p: Palette, pub night: bool,
    pub state: State, pub books: Books, pub tools: Tools,
    pub stack: Vec<Screen>, serial: u64,
    sheet: Option<Sheet>, last_sheet: Option<Sheet>, note: Option<(String, f64)>,
    /// Books and tools on their way, how much has come, and what to do when they are here.
    pub coming: HashMap<String, f32>, waiting: HashMap<String, Vec<Act>>,
    pub theme: i64, pub level: i64, pub offers: Vec<studio::Offer>, pub about: Option<Arc<OpenBook>>, pub more: bool, pub address: Option<String>,
}

impl App {
    pub fn new(dir: &Path, wake: Wake, shell: Rc<dyn Shell>) -> App {
        let (tx, inbox) = channel();
        let jobs = Jobs { tx, wake };
        let state = State::load(dir);
        let first = if state.ready { View::Read } else { View::Start(0) };
        let mut a = App { ui: Ui::new(jobs.clone()), jobs, inbox, shell, p: palette(false), night: false, books: Books::load(dir), tools: Tools::load(dir), stack: vec![Screen { serial: 1, view: first }], serial: 1, sheet: None, last_sheet: None, note: None, coming: HashMap::new(), waiting: HashMap::new(), theme: 0, level: state.level, offers: vec![], about: None, more: false, address: None, state };
        a.refresh();
        a
    }
    pub fn source(&self) -> Source { Source { server: self.state.server.clone() } }
    pub fn refresh(&mut self) {
        let (a, b) = (self.source(), self.source());
        self.jobs.run(move || a.text("content/catalog.json"), |app, r| if let Ok(s) = r { app.books.refreshed(&s); app.ui.pics.forget("cover/") });
        self.jobs.run(move || b.text("models/models.json"), |app, r| if let Ok(s) = r { app.tools.fetched(&s) });
        self.offers.clear();
        if !self.state.server.is_empty() { let s = self.source(); self.jobs.run(move || s.text("api/layers"), |app, r| if let Ok(s) = r { app.offers = studio::offers(&s) }) }
    }

    // Where the reader is. Tabs replace each other; everything else is laid on top and taken off again.
    pub fn go(&mut self, view: View) {
        self.serial += 1;
        let tab = is_tab(&view);
        if tab { self.leave(); self.stack.clear(); if !matches!(view, View::Read) { self.stack.push(Screen { serial: self.serial, view: View::Read }); self.serial += 1 } } else if let Some(s) = self.stack.last_mut() { quiet(&mut s.view) }
        self.stack.push(Screen { serial: self.serial, view });
        self.ui.focus = None; self.ui.live = true;
    }
    pub fn swap(&mut self, view: View) { self.leave(); self.stack.pop(); self.serial += 1; self.stack.push(Screen { serial: self.serial, view }); self.ui.focus = None; self.ui.live = true }
    pub fn back(&mut self) { if self.stack.len() > 1 { self.leave(); self.stack.pop(); self.ui.focus = None; self.ui.live = true } }
    fn leave(&mut self) { self.flush(); if let Some(s) = self.stack.last_mut() { quiet(&mut s.view) } }
    pub fn view(&mut self) -> &mut View { &mut self.stack.last_mut().unwrap().view }
    pub fn serial(&self) -> u64 { self.stack.last().unwrap().serial }

    pub fn say(&mut self, s: impl Into<String>) { self.note = Some((s.into(), self.ui.now)); self.ui.live = true }
    pub fn note(&self) -> Option<&str> { self.note.as_ref().map(|n| n.0.as_str()) }
    pub fn open(&mut self, s: Sheet) { self.sheet = Some(s); self.ui.focus = None; self.ui.live = true }
    pub fn close(&mut self) { if let Some(s) = self.sheet.take() { self.last_sheet = Some(s) } self.ui.focus = None; self.ui.live = true }
    pub fn asking(&self, tool: &str) -> bool { matches!(&self.sheet, Some(Sheet::Tool(k, _)) if k == tool) }
    pub fn sheet(&self) -> Option<&Sheet> { self.sheet.as_ref() }
    pub fn set_bridge(&mut self, n: i64) { self.state.bridge = n; self.state.save(); if let View::Reader(r) = self.view() { r.peek = false } }

    /// Downloads a book once, however many places ask, and then does what they asked for.
    pub fn get_book(&mut self, id: &str, then: Act) {
        if self.books.is_here(id) { return then(self) }
        let Some(b) = self.books.book(id) else { return };
        if !self.wait_for(id, then) { return }
        let (from, to, jobs, key) = (self.source(), self.books.pack(id), self.jobs.clone(), id.to_string());
        let shared = b.clone();
        self.jobs.run(move || { let mut on = progress(jobs, key, shared.size); from.download(&[format!("content/{}", shared.file)], shared.size, &shared.sha256, &to, &mut |n| on(n)) }, move |app, r| { if r.is_ok() { app.books.arrived(&b.id) } app.came(&b.id, r) });
    }
    pub fn get_tool(&mut self, id: &str, then: Act) {
        if self.tools.has(id) { return then(self) }
        let Some(tool) = self.tools.tool(id).cloned() else { return self.say(t("error.net")) };
        if !self.wait_for(id, then) { return }
        let (from, dir, jobs, key) = (self.source(), self.tools.folder(id), self.jobs.clone(), id.to_string());
        let id = id.to_string();
        self.jobs.run(move || { let mut on = progress(jobs, key, 1000); Tools::download(&tool, &dir, &from, &mut |p| on((p * 1000.0) as u64)) }, move |app, r| { if r.is_ok() { app.tools.arrived(&id) } app.came(&id, r) });
    }
    /// Asks before a tool is downloaded, wherever it is first needed.
    pub fn need(&mut self, tool: &str, then: impl Fn(&mut App) + 'static) {
        if self.tools.has(tool) { return then(self) }
        if self.tools.tool(tool).is_none() { return self.say(t("error.net")) }
        self.open(Sheet::Tool(tool.into(), act(then)));
    }
    fn wait_for(&mut self, id: &str, then: Act) -> bool { self.waiting.entry(id.into()).or_default().push(then); if self.coming.contains_key(id) { return false } self.coming.insert(id.into(), 0.0); true }
    fn came(&mut self, id: &str, r: Result<(), Broken>) { self.coming.remove(id); let then = self.waiting.remove(id).unwrap_or_default(); self.ui.live = true; match r { Ok(()) => for f in then { f(self) }, Err(e) => self.say(e.text()) } }

    pub fn open_file(&mut self, path: PathBuf) { self.jobs.run(move || std::fs::read(path), |app, r| app.open_data(r.unwrap_or_default())) }
    pub fn open_data(&mut self, data: Vec<u8>) {
        match self.books.open_shared(data) {
            Ok(id) => { self.say(t("studio.opened")); self.get_book(&id, act(|_| {})); if self.state.ready { self.go(View::Studio) } }
            Err(_) => self.say(t("studio.badfile")),
        }
    }

    /// Takes in finished work. True when there was some.
    pub fn work(&mut self) -> bool { let mut any = false; while let Ok(f) = self.inbox.try_recv() { f(self); any = true } if any { self.ui.live = true } any }

    /// Draws one frame. `now` is in milliseconds. `ui.live` says whether another one is needed soon.
    pub fn frame(&mut self, c: &mut Canvas, scale: f32, now: f64) {
        self.ui.live = false;
        self.ui.now = now; self.ui.scale = scale; self.ui.w = c.w as f32 / scale; self.ui.h = c.h as f32 / scale;
        let dark = match self.state.theme { Look::Dark => true, Look::Light => false, Look::Auto => self.night };
        self.ui.dark = dark; self.p = palette(dark);
        self.tick();
        let root = self.root();
        self.ui.paint(c, root);
    }

    fn root(&mut self) -> El {
        let p = self.p;
        let wide = self.ui.wide();
        let n = self.stack.len() - 1;
        let serial = self.stack[n].serial;
        let tab = tab_of(&self.stack[n].view);
        let mut view = std::mem::replace(&mut self.stack[n].view, View::Gone);
        let inside = match &mut view {
            View::Start(at) => start::view(self, *at), View::Read => library::view(self), View::Practise => practice::pick(self), View::Studio => studio::home(self), View::Settings => settings::view(self),
            View::Reader(r) => reader::view(self, r, serial), View::Quiz(q) => practice::view(self, q, serial), View::PickBook => studio::pick(self), View::Photo(x) => studio::photo(self, x, serial), View::Begin(b) => studio::begin(self, b, serial), View::Edit(e) => studio::edit(self, e, serial), View::Gone => space(0.0, 0.0),
        };
        self.stack[n].view = view;
        let come = self.ui.enter(id((serial, "screen")), 0.0, 420.0);
        let inside = stack(vec![inside]).full().tall().fade(come).moved(0.0, (1.0 - come) * if tab.is_some() { 10.0 } else { 28.0 });
        let screen = match tab {
            None => inside,
            Some(tab) => {
                let tabs: Vec<El> = ["read", "practise", "studio", "settings"].into_iter().map(|name| self.tab(name, name == tab)).collect();
                if wide { row(0.0, vec![col(16.0, tabs).mid().tall().width(104.0), inside.grow()]).align(Side::Start).full().tall() }
                else { col(0.0, vec![inside.grow(), stack(vec![]).high(1.0).full().fill(p.line, 0.0), row(0.0, tabs.into_iter().map(El::grow).collect()).full().pad(8.0, 8.0)]).full().tall() }
            }
        };
        let mut layers = vec![screen];
        self.overlay(&mut layers, if tab.is_some() && !wide { 80.0 } else { 0.0 });
        stack(layers).full().tall().fill(p.ground, 0.0)
    }

    fn tab(&mut self, name: &'static str, on: bool) -> El {
        let p = self.p;
        let shape = self.ui.anim(id(("tab", name)), f32::from(on), 350.0);
        let ink = p.second.mix(p.recognition.ink, shape);
        let label = text(t(&format!("nav.{name}")), if on { COMPACT_ON } else { COMPACT }, if on { p.ink } else { p.second }).lines(1);
        col(4.0, vec![stack(vec![icon(name, ink, 24.0)]).mid().size(64.0, 36.0).fill(p.ground.mix(p.recognition.fill, shape), 10.0 + 8.0 * shape), label]).align(Side::Mid)
            .on(&mut self.ui, id(("go", name)), move |a| if tab_of(a.view()) != Some(name) { a.go(match name { "read" => View::Read, "practise" => View::Practise, "studio" => View::Studio, _ => View::Settings }) })
    }

    // One message and one sheet at a time, above whatever is open
    fn overlay(&mut self, layers: &mut Vec<El>, bottom: f32) {
        let p = self.p;
        let wide = self.ui.wide();
        let open = self.sheet.is_some();
        let at = self.ui.anim(id("sheet"), f32::from(open), if open { 450.0 } else { 220.0 });
        if at > 0.0 || open {
            let closing = self.sheet.is_none();
            if let Some(s) = self.sheet.take().or_else(|| self.last_sheet.take()) {
                let (title, inside) = match &s { Sheet::Book(b) => library::about(self, b), Sheet::Tool(id, then) => settings::ask(self, id, then), Sheet::Delete(l) => studio::delete(self, l), Sheet::Check => studio::check(self) };
                let title = self.head(title).grow();
                let x = self.round(id("sheet close"), "close", t("close"), 44.0, None, |a| a.close());
                let mut kids = vec![row(8.0, vec![title, x]).align(Side::Start).full()];
                kids.extend(inside);
                let h = self.ui.h;
                let mut card = scroll(id("sheet scroll"), col(20.0, kids).full().pad(if wide { 24.0 } else { 16.0 }, 20.0)).most(680.0).fill(p.ground, 26.0);
                card.modal = true;
                if !wide { card.radius = [26.0, 0.0] }
                let card = if wide { card.fade(at).moved(0.0, (1.0 - at) * 40.0) } else { card.moved(0.0, (1.0 - at) * h) };
                let mut scrim = stack(vec![]).full().tall().fill(p.scrim.fade(at), 0.0);
                scrim.modal = true; scrim.act = Some(act(|a| a.close()));
                layers.push(scrim);
                layers.push(stack(vec![card]).align(Side::Mid).justify(if wide { Side::Mid } else { Side::End }).full().tall().pads([0.0, 48.0, 0.0, if wide { 48.0 } else { 0.0 }]));
                if closing { if self.last_sheet.is_none() { self.last_sheet = Some(s) } } else if self.sheet.is_none() { self.sheet = Some(s) }
            }
        } else { self.last_sheet = None }
        if let Some((s, from)) = self.note.clone() {
            if self.ui.now - from > 5000.0 { self.note = None; return }
            let rise = self.ui.enter(id(("note", from.to_bits())), 0.0, 350.0);
            self.ui.live = true;
            layers.push(stack(vec![text(s, BODY, p.ground).pad(20.0, 14.0).most(540.0).fill(p.ink, 18.0).fade(rise).moved(0.0, (1.0 - rise) * 30.0)]).align(Side::Mid).justify(Side::End).full().tall().pads([16.0, 0.0, 16.0, 16.0 + bottom]));
        }
    }

    /// Keys that no field or button took. True when it was used.
    pub fn key(&mut self, k: Key) -> bool {
        if k == Key::Escape { if self.sheet.is_some() { self.close() } else { self.back() } return true }
        if self.sheet.is_some() { return false }
        if let View::Reader(_) = self.view() {
            match k { Key::Right | Key::PageDown => reader::turn(self, 1), Key::Left | Key::PageUp => reader::turn(self, -1), Key::Letter(c @ '1'..='4') => self.set_bridge(i64::from(c as u8 - b'0')), _ => return false }
            return true;
        }
        false
    }

    fn tick(&mut self) { match self.view() { View::Reader(_) => reader::tick(self), View::Quiz(_) => practice::tick(self), View::Edit(_) => studio::tick(self), _ => {} } }
    /// Writes down what is still being typed.
    pub fn flush(&mut self) { if let View::Edit(_) = self.view() { studio::flush(self) } }
    pub fn hidden(&mut self) { self.flush(); self.tools.rest() }
}

fn progress(jobs: Jobs, key: String, size: u64) -> impl FnMut(u64) {
    let mut shown = 0.0;
    move |n| { let p = n as f32 / size.max(1) as f32; if p - shown > 0.01 || p >= 1.0 { shown = p; let k = key.clone(); jobs.done(move |a| if let Some(v) = a.coming.get_mut(&k) { *v = p }) } }
}
fn quiet(v: &mut View) { match v { View::Reader(r) => r.quiet(), View::Quiz(q) => q.playing = None, View::Edit(e) => e.quiet(), _ => {} } }
fn tab_of(v: &View) -> Option<&'static str> { match v { View::Read => Some("read"), View::Practise => Some("practise"), View::Studio => Some("studio"), View::Settings => Some("settings"), _ => None } }
fn is_tab(v: &View) -> bool { tab_of(v).is_some() }

/// A page of an open book.
pub fn page_pic(b: &Arc<OpenBook>, n: usize, crop: bool) -> Pic { let book = b.clone(); Pic { key: format!("page/{}/{n}", b.id), read: Arc::new(move || book.picture(n).map(<[u8]>::to_vec)), crop, part: 1.0 } }
