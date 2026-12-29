//! The app: what is open, what is on its way, and the frame around every screen. Nothing here knows about Windows.
use crate::{docs::*, net::Source, screens::*, store::*, task::{self, Tasks}, teacher::Teach, tools::{Tools, Wake}, ui::{canvas::*, kit::{palette, Palette}, text::*, *}, work::Works};
use std::{collections::HashMap, path::{Path, PathBuf}, rc::Rc, sync::mpsc::{channel, Receiver, Sender}};

type Done = Box<dyn FnOnce(&mut App) + Send>;
/// Work on other threads, whose results come back to the window's thread.
#[derive(Clone)] pub struct Jobs { tx: Sender<Done>, wake: Wake }
impl Jobs { pub fn done(&self, f: impl FnOnce(&mut App) + Send + 'static) { let _ = self.tx.send(Box::new(f)); (self.wake)() } }

/// What only the window can do.
pub trait Shell {
    fn open_link(&self, url: &str);
    /// Files that the reader chooses. With `photo` only pictures are shown.
    fn pick(&self, photo: bool) -> Vec<PathBuf>;
    fn save_as(&self, name: &str) -> Option<PathBuf>;
    /// Tells the reader something when the window is not in front.
    fn notify(&self, text: &str);
}

pub enum View { Start, Pages, Read(Rc<read::Reading>), Words, Practise(Rc<words::Practice>), Teacher, Call, Settings }
#[derive(Clone)] pub struct Screen { pub serial: u64, pub view: Rc<View> }
type Build = Rc<dyn Fn(&mut App) -> Vec<El>>;
struct Sheet { serial: u64, title: String, build: Build, closed: Option<Box<dyn FnOnce(&mut App)>> }
#[derive(Clone)] struct Note { text: String, from: f64, serial: u64, action: Option<(String, Act)> }

pub struct App {
    pub ui: Ui, pub jobs: Jobs, inbox: Receiver<Done>, pub shell: Rc<dyn Shell>, pub tasks: Tasks,
    pub p: Palette, pub night: bool,
    pub state: State, pub docs: Docs, pub words: Words, pub tools: Tools, pub works: Works, pub teacher: Teach,
    /// Sentences that were translated before.
    pub translated: HashMap<String, String>,
    pub stack: Vec<Screen>, serial: u64,
    sheet: Option<Sheet>, last_sheet: Option<Sheet>, note: Option<Note>,
    pub writings: HashMap<Id, Rc<parts::Writing>>, pub faces: HashMap<Id, face::Face>, pub boards: HashMap<Id, board::Seen>,
    /// Something is being opened.
    pub opening: bool, /** the address in a list that is being opened */ pub opening_of: String, /** set by the tests only */ pub mirror: String,
    pub start: usize, pub find: words::Find, pub chat: teacher::Chat,
    /// The page that was open last.
    pub last: Option<(String, usize)>,
}

impl App {
    pub fn new(dir: &Path, wake: Wake, shell: Rc<dyn Shell>) -> App {
        let (tx, inbox) = channel();
        let jobs = Jobs { tx, wake: wake.clone() };
        let state = State::load(dir);
        let first = if state.ready { View::Pages } else { View::Start };
        let mut a = App { ui: Ui::new(jobs.clone()), jobs, inbox, shell, tasks: Tasks::new(wake), p: palette(false), night: false, docs: Docs::load(dir), words: Words::load(dir), tools: Tools::load(dir), works: Works::default(), teacher: Teach::load(dir), translated: HashMap::new(), stack: vec![Screen { serial: 1, view: Rc::new(first) }], serial: 1, sheet: None, last_sheet: None, note: None, writings: HashMap::new(), faces: HashMap::new(), boards: HashMap::new(), opening: false, opening_of: String::new(), mirror: String::new(), start: 0, find: words::Find::default(), chat: teacher::Chat::default(), last: None, state };
        Teach::begin(&mut a);
        a
    }
    pub fn source(&self) -> Source { Source { mirror: self.mirror.clone() } }
    /// Whether a tool can be had at all: the translators have no public address yet.
    pub fn offers(&self, id: &str) -> bool { self.tools.has(id) || !self.mirror.is_empty() || self.tools.tool(id).is_some_and(|t| t.public()) }
    // Where the reader is. Tabs replace each other; everything else is laid on top and taken off again.
    pub fn go(&mut self, view: View) {
        self.close();
        let tab = tab_of(&view).is_some();
        self.quiet();
        if tab { self.stack.clear(); if !matches!(view, View::Pages) { self.serial += 1; self.stack.push(Screen { serial: self.serial, view: Rc::new(View::Pages) }) } }
        self.serial += 1;
        self.stack.push(Screen { serial: self.serial, view: Rc::new(view) });
        self.arrived();
    }
    pub fn back(&mut self) { if self.stack.len() > 1 { self.quiet(); self.stack.pop(); self.arrived() } }
    fn arrived(&mut self) { self.ui.focus = None; self.ui.live = true; if let View::Call = &*self.view() { if self.teacher.call.is_none() { self.go(View::Teacher) } } }
    fn quiet(&mut self) { match &*self.view() { View::Read(r) => r.quiet(self), View::Call => if let Some(c) = &self.teacher.call { c.camera.set(false) }, _ => {} } }
    pub fn view(&self) -> Rc<View> { self.stack.last().unwrap().view.clone() }
    pub fn serial(&self) -> u64 { self.stack.last().unwrap().serial }
    /// The page that is on the screen.
    pub fn page(&self) -> Option<Rc<read::Reading>> { match &*self.view() { View::Read(r) => Some(r.clone()), _ => None } }

    pub fn say(&mut self, s: impl Into<String>) { self.serial += 1; self.note = Some(Note { text: s.into(), from: self.ui.now, serial: self.serial, action: None }); self.ui.live = true }
    pub fn say_with(&mut self, s: impl Into<String>, action: impl Into<String>, f: impl Fn(&mut App) + 'static) { self.serial += 1; self.note = Some(Note { text: s.into(), from: self.ui.now, serial: self.serial, action: Some((action.into(), act(f))) }); self.ui.live = true }
    pub fn note(&self) -> Option<&str> { self.note.as_ref().map(|n| n.text.as_str()) }
    /// Something that took a while has ended, and the reader may be looking elsewhere.
    pub fn told(&mut self, key: &str, name: &str) { let s = tf(key, &[("name", name.into())]); if self.state.notify { self.shell.clone().notify(&s) } self.say(s) }

    /// Asks or shows something above the screen. One at a time: the one before it is closed.
    pub fn show(&mut self, title: impl Into<String>, closed: impl FnOnce(&mut App) + 'static, build: impl Fn(&mut App) -> Vec<El> + 'static) {
        let old = self.sheet.take();
        self.serial += 1;
        self.sheet = Some(Sheet { serial: self.serial, title: title.into(), build: Rc::new(build), closed: Some(Box::new(closed)) });
        self.last_sheet = None; self.ui.focus = None; self.ui.live = true;
        if let Some(f) = old.and_then(|mut s| s.closed.take()) { f(self) }
    }
    pub fn close(&mut self) { if let Some(mut s) = self.sheet.take() { let f = s.closed.take(); self.last_sheet = Some(s); self.ui.focus = None; self.ui.live = true; if let Some(f) = f { f(self) } } }
    /// Names the sheet that is open, for work that wants to close it later.
    pub fn sheet(&self) -> u64 { self.sheet.as_ref().map_or(0, |s| s.serial) }
    pub fn close_only(&mut self, serial: u64) { if serial != 0 && self.sheet() == serial { self.close() } }

    /// Opens files that were dropped on the window or handed over by the system.
    pub fn open_files(&mut self, all: Vec<PathBuf>) { if !all.is_empty() { self.state.ready = true; self.state.save(); self.tasks.start(async move { pages::opening(crate::bring::files(all)).await; }); } }

    /// Takes in finished work. `now` is in milliseconds. True when there was some.
    pub fn work(&mut self, now: f64) -> bool {
        self.ui.now = now;
        let mut any = false;
        while let Ok(f) = self.inbox.try_recv() { f(self); any = true }
        any |= task::step(self);
        if any { self.ui.live = true }
        any
    }

    /// Draws one frame. `ui.live` says whether another one is needed soon.
    pub fn frame(&mut self, c: &mut Canvas, scale: f32, now: f64) {
        self.ui.live = false;
        self.ui.now = now; self.ui.scale = scale; self.ui.w = c.w as f32 / scale; self.ui.h = c.h as f32 / scale;
        let dark = match self.state.theme { Look::Dark => true, Look::Light => false, Look::Auto => self.night };
        self.ui.dark = dark; self.p = palette(dark);
        let root = self.root();
        self.ui.paint(c, root);
        let edits = &self.ui.edits;
        self.writings.retain(|k, _| edits.contains_key(k));
        self.faces.retain(|_, f| now - f.seen < 4000.0);
    }

    fn root(&mut self) -> El {
        let p = self.p;
        let wide = self.ui.wide();
        let Screen { serial, view } = self.stack.last().unwrap().clone();
        let tab = tab_of(&view);
        let inside = match &*view { View::Start => start::view(self), View::Pages => pages::view(self), View::Read(r) => read::view(self, r, serial), View::Words => words::view(self), View::Practise(r) => words::practise(self, r), View::Teacher => teacher::view(self), View::Call => call::view(self), View::Settings => settings::view(self) };
        let come = self.ui.enter(id((serial, "screen")), 0.0, 420.0);
        let inside = stack(vec![inside]).full().tall().fade(come).moved(0.0, (1.0 - come) * if tab.is_some() { 10.0 } else { 28.0 });
        let screen = match tab {
            None => inside,
            Some(tab) => {
                let offered = self.teacher.offered;
                let tabs: Vec<El> = ["pages", "words", "teacher", "settings"].into_iter().filter(|n| *n != "teacher" || offered).map(|name| self.tab(name, name == tab)).collect();
                if wide { row(0.0, vec![col(16.0, tabs).mid().tall().width(104.0), inside.grow()]).align(Side::Start).full().tall() }
                else { col(0.0, vec![inside.grow(), stack(vec![]).high(1.0).full().fill(p.line, 0.0), row(0.0, tabs.into_iter().map(El::grow).collect()).full().pad(8.0, 8.0)]).full().tall() }
            }
        };
        let foot = match &*view { View::Start => 76.0, View::Read(_) => 72.0, View::Call => 96.0, _ if tab.is_some() && !wide => 80.0, _ => 0.0 };
        let mut layers = vec![screen];
        if let Some(d) = dock::view(self, &view) { layers.push(stack(vec![d]).align(Side::End).justify(Side::End).full().tall().pads([self.ui.gutter(), 0.0, self.ui.gutter(), foot + 12.0])) }
        self.overlay(&mut layers, foot + dock::high(self));
        stack(layers).full().tall().fill(p.ground, 0.0)
    }

    fn tab(&mut self, name: &'static str, on: bool) -> El {
        let p = self.p;
        let shape = self.ui.anim(id(("tab", name)), f32::from(on), 350.0);
        let ink = p.second.mix(p.recognition.ink, shape);
        let label = text(t(&format!("nav.{name}")), if on { COMPACT_ON } else { COMPACT }, if on { p.ink } else { p.second }).lines(1);
        col(4.0, vec![stack(vec![icon(name, ink, 24.0)]).mid().size(64.0, 36.0).fill(p.ground.mix(p.recognition.fill, shape), 10.0 + 8.0 * shape), label]).align(Side::Mid)
            .on(&mut self.ui, id(("go", name)), move |a| if tab_of(&a.view()) != Some(name) { a.go(match name { "pages" => View::Pages, "words" => View::Words, "teacher" => View::Teacher, _ => View::Settings }) })
    }

    // One message and one sheet at a time, above whatever is open
    fn overlay(&mut self, layers: &mut Vec<El>, bottom: f32) {
        let p = self.p;
        let wide = self.ui.wide();
        let open = self.sheet.is_some();
        let at = self.ui.anim(id("sheet"), f32::from(open), if open { 450.0 } else { 220.0 });
        if at > 0.0 || open {
            if let Some((serial, title, build)) = self.sheet.as_ref().or(self.last_sheet.as_ref()).map(|s| (s.serial, s.title.clone(), s.build.clone())) {
                let title = self.head(title).grow();
                let x = self.round(id("sheet close"), "close", t("close"), 44.0, None, |a| a.close());
                let mut kids = vec![row(8.0, vec![title, x]).align(Side::Start).full()];
                kids.extend(build(self));
                let h = self.ui.h;
                let mut card = scroll(id(("sheet scroll", serial)), col(20.0, kids).full().pad(if wide { 24.0 } else { 16.0 }, 20.0)).most(680.0).fill(p.ground, 26.0);
                card.modal = true;
                if !wide { card.radius = [26.0, 0.0] }
                let card = if wide { card.fade(at).moved(0.0, (1.0 - at) * 40.0) } else { card.moved(0.0, (1.0 - at) * h) };
                let mut scrim = stack(vec![]).full().tall().fill(p.scrim.fade(at), 0.0);
                scrim.modal = true; scrim.act = Some(act(|a| a.close()));
                layers.push(scrim);
                layers.push(stack(vec![card]).align(Side::Mid).justify(if wide { Side::Mid } else { Side::End }).full().tall().pads([0.0, 48.0, 0.0, if wide { 48.0 } else { 0.0 }]));
            }
        } else { self.last_sheet = None }
        if let Some(n) = self.note.clone() {
            if self.ui.now - n.from > 5000.0 { self.note = None; return }
            let rise = self.ui.enter(id(("note", n.serial)), 0.0, 350.0);
            self.ui.live = true;
            let bar = if let Some((label, f)) = n.action {
                let serial = n.serial;
                let btn = stack(vec![text(label.clone(), NAME, p.ink).lines(1)]).mid().least(0.0, 44.0).pad(20.0, 0.0).fill(p.ground, 22.0).named(label).on(&mut self.ui, id(("note act", serial)), move |a| {
                    if a.note.as_ref().map_or(false, |x| x.serial == serial) { a.note = None }
                    f(a);
                });
                row(14.0, vec![text(n.text, BODY, p.ground).grow(), btn]).full().most(540.0).pads([18.0, 8.0, 8.0, 8.0]).fill(p.ink, 18.0)
            } else {
                text(n.text, BODY, p.ground).pad(20.0, 14.0).most(540.0).fill(p.ink, 18.0)
            };
            layers.push(stack(vec![bar.fade(rise).moved(0.0, (1.0 - rise) * 30.0)]).align(Side::Mid).justify(Side::End).full().tall().pads([16.0, 0.0, 16.0, 16.0 + bottom + if matches!(&*self.view(), View::Teacher) && self.teacher.ready() { 118.0 } else { 0.0 }]));
        }
    }

    /// Keys that no field or button took. True when it was used.
    pub fn key(&mut self, k: Key) -> bool {
        if k == Key::Escape {
            if self.sheet.is_some() { self.close() } else if matches!(&*self.view(), View::Start) { self.start = self.start.saturating_sub(1); self.ui.live = true } else { self.back() }
            return true;
        }
        if self.sheet.is_some() { return false }
        if let View::Read(r) = &*self.view() { match k { Key::Right => r.turn(self, 1), Key::Left => r.turn(self, -1), _ => return false } return true }
        false
    }

    /// The window is minimised or closing, or it came back.
    pub fn hidden(&mut self, away: bool) {
        Teach::hidden(self, away);
        if away { if let View::Read(r) = &*self.view() { r.quiet(self); } if self.works.list.is_empty() { self.tools.rest() } }
    }
}

fn tab_of(v: &View) -> Option<&'static str> { match v { View::Pages => Some("pages"), View::Words => Some("words"), View::Teacher => Some("teacher"), View::Settings => Some("settings"), _ => None } }
/// The name of a screen, as the teacher knows it.
pub fn name_of(v: &View) -> &'static str { match v { View::Read(_) => "page", View::Practise(_) => "practice", View::Start => "start", View::Call => "call", v => tab_of(v).unwrap_or("pages") } }
