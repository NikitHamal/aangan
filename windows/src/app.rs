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

pub enum View { Start, Pages, Scan(Rc<scan::Scanner>), Read(Rc<read::Reading>), Write(Rc<write::Draft>), Words, Practise(Rc<words::Practice>), Teacher, Chat, Call, Settings }
#[derive(Clone)] pub struct Screen { pub serial: u64, pub view: Rc<View> }
type Build = Rc<dyn Fn(&mut App) -> Vec<El>>;
struct Sheet { serial: u64, title: String, large: bool, build: Build, closed: Option<Box<dyn FnOnce(&mut App)>> }

pub struct App {
    pub ui: Ui, pub jobs: Jobs, inbox: Receiver<Done>, pub shell: Rc<dyn Shell>, pub tasks: Tasks,
    pub p: Palette, pub night: bool, /** Windows asks for less motion */ pub calm_here: bool,
    pub state: State, pub docs: Docs, pub words: Words, pub tools: Tools, pub works: Works, pub teacher: Teach,
    /// Sentences that were translated before.
    pub translated: HashMap<String, String>,
    pub stack: Vec<Screen>, serial: u64,
    sheet: Option<Sheet>, last_sheet: Option<Sheet>, note: Option<(String, f64)>,
    pub writings: HashMap<Id, Rc<parts::Writing>>, pub faces: HashMap<Id, face::Face>, pub boards: HashMap<Id, board::Seen>,
    pub hand: Option<at_hand::AtHand>,
    /// Something is being opened.
    pub opening: bool, /** the address in a list that is being opened */ pub opening_of: String, /** set by the tests only */ pub mirror: String,
    pub library: pages::Library, pub find: words::Find, pub chat: teacher::Chat,
    /// The page that was open last.
    pub last: Option<(String, usize)>,
}

impl App {
    pub fn new(dir: &Path, wake: Wake, shell: Rc<dyn Shell>) -> App {
        let (tx, inbox) = channel();
        let jobs = Jobs { tx, wake: wake.clone() };
        let state = State::load(dir);
        let first = if state.ready { View::Pages } else { View::Start };
        let mut a = App { ui: Ui::new(jobs.clone()), jobs, inbox, shell, tasks: Tasks::new(wake), p: palette(false), night: false, calm_here: false, docs: Docs::load(dir), words: Words::load(dir), tools: Tools::load(dir), works: Works::default(), teacher: Teach::load(dir), translated: HashMap::new(), stack: vec![Screen { serial: 1, view: Rc::new(first) }], serial: 1, sheet: None, last_sheet: None, note: None, writings: HashMap::new(), faces: HashMap::new(), boards: HashMap::new(), hand: None, opening: false, opening_of: String::new(), mirror: String::new(), library: pages::Library::default(), find: words::Find::default(), chat: teacher::Chat::default(), last: None, state };
        a.ui.still = a.state.calm;
        Teach::begin(&mut a);
        a
    }
    pub fn source(&self) -> Source { Source { mirror: self.mirror.clone() } }
    /// Whether a tool can be had at all: the translators have no public address yet.
    pub fn offers(&self, id: &str) -> bool { self.tools.has(id) || !self.mirror.is_empty() || self.tools.tool(id).is_some_and(|t| t.public()) }
    // Where the reader is. Tabs replace each other; everything else is laid on top and taken off again.
    pub fn go(&mut self, view: View) {
        self.close(); self.hand = None;
        let tab = tab_of(&view).is_some();
        self.quiet();
        if tab { self.stack.clear(); if matches!(view, View::Pages) { self.library.reset(); self.ui.edits.remove(&id("pages search")); } else { self.serial += 1; self.stack.push(Screen { serial: self.serial, view: Rc::new(View::Pages) }) } }
        self.serial += 1;
        self.stack.push(Screen { serial: self.serial, view: Rc::new(view) });
        self.arrived();
    }
    pub fn back(&mut self) { if self.stack.len() > 1 { self.quiet(); self.stack.pop(); self.arrived() } }
    pub fn above(&mut self, view: View) { self.go(View::Teacher); self.go(view) }
    fn arrived(&mut self) { self.ui.focus = None; self.ui.live = true; if let View::Call = &*self.view() { if self.teacher.call.is_none() { self.above(View::Chat) } } }
    fn quiet(&mut self) { match &*self.view() { View::Read(r) => r.quiet(self), View::Scan(s) => s.leave(self), View::Call => if let Some(c) = &self.teacher.call { c.camera.set(false) }, _ => {} } }
    pub fn view(&self) -> Rc<View> { self.stack.last().unwrap().view.clone() }
    pub fn serial(&self) -> u64 { self.stack.last().unwrap().serial }
    /// The page that is on the screen.
    pub fn page(&self) -> Option<Rc<read::Reading>> { match &*self.view() { View::Read(r) => Some(r.clone()), _ => None } }

    pub fn say(&mut self, s: impl Into<String>) { self.note = Some((s.into(), self.ui.now)); self.ui.live = true }
    pub fn note(&self) -> Option<&str> { self.note.as_ref().map(|n| n.0.as_str()) }
    /// Something that took a while has ended, and the reader may be looking elsewhere.
    pub fn told(&mut self, key: &str, name: &str) { let s = tf(key, &[("name", name.into())]); if self.state.notify { self.shell.clone().notify(&s) } self.say(s) }

    /// Asks or shows something above the screen. One at a time: the one before it is closed.
    pub fn show(&mut self, title: impl Into<String>, closed: impl FnOnce(&mut App) + 'static, build: impl Fn(&mut App) -> Vec<El> + 'static) {
        let old = self.sheet.take();
        self.serial += 1;
        self.sheet = Some(Sheet { serial: self.serial, title: title.into(), large: false, build: Rc::new(build), closed: Some(Box::new(closed)) });
        self.last_sheet = None; self.ui.focus = None; self.ui.live = true;
        if let Some(f) = old.and_then(|mut s| s.closed.take()) { f(self) }
    }
    /// The same, with its title as the main thing on it.
    pub fn show_large(&mut self, title: impl Into<String>, closed: impl FnOnce(&mut App) + 'static, build: impl Fn(&mut App) -> Vec<El> + 'static) { self.show(title, closed, build); if let Some(s) = &mut self.sheet { s.large = true } }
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
        if let Some((x, y)) = self.ui.held() { event(self, Event::Menu(Some((x, y)))) }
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
        let inside = match &*view { View::Start => start::view(self), View::Pages => pages::view(self), View::Scan(s) => scan::view(self, s), View::Read(r) => read::view(self, r, serial), View::Write(d) => write::view(self, d), View::Words => words::view(self), View::Practise(r) => words::practise(self, r), View::Teacher => teacher::view(self), View::Chat => teacher::chat(self), View::Call => call::view(self), View::Settings => settings::view(self) };
        let come = self.ui.enter(id((serial, "screen")), 0.0, 420.0);
        let inside = stack(vec![inside]).full().tall().fade(come).moved(0.0, (1.0 - come) * if tab.is_some() { 10.0 } else { 28.0 });
        let screen = match tab {
            None => inside,
            Some(tab) => {
                let offered = self.teacher.offered;
                let tabs: Vec<El> = ["pages", "words", "teacher", "settings"].into_iter().filter(|n| *n != "teacher" || offered).map(|name| self.tab(name, name == tab)).collect();
                if wide {
                    let high = self.ui.h >= 560.0;
                    let mut l = vec![];
                    if high { l.push(col(0.0, vec![look::logo(36.0, &p)]).align(Side::Mid).pads([0.0, 4.0, 0.0, (self.ui.h * 0.06).clamp(8.0, 48.0)])) }
                    l.extend(tabs);
                    row(0.0, vec![col(if high { 16.0 } else { 6.0 }, l).align(Side::Mid).tall().width(RAIL).pads([0.0, 22.0, 0.0, 0.0]), inside.grow()]).align(Side::Start).full().tall()
                }
                else { col(0.0, vec![inside.grow(), row(0.0, tabs.into_iter().map(|t| stack(vec![t]).mid().grow()).collect()).full().pad(8.0, 10.0).fill(p.surface, 0.0)]).full().tall() }
            }
        };
        let foot = match &*view { View::Read(_) => 76.0, View::Scan(_) => 108.0, View::Call => 80.0, View::Chat => 76.0, _ if tab.is_some() && !wide => 64.0, _ => 0.0 };
        let mut layers = vec![screen];
        if let Some(d) = dock::view(self, &view) { layers.push(stack(vec![d]).align(Side::End).justify(Side::End).full().tall().pads([self.ui.gutter(), 0.0, self.ui.gutter(), foot + 12.0])) }
        self.overlay(&mut layers, foot + dock::high(self));
        self.draw_menu(&mut layers);
        stack(layers).full().tall().fill(p.ground, 0.0)
    }

    fn tab(&mut self, name: &'static str, on: bool) -> El {
        let (p, wide) = (self.p, self.ui.wide());
        let shape = self.ui.anim(id(("tab", name)), f32::from(on), 300.0);
        let over = self.ui.over(id(("go", name))) * (1.0 - shape);
        let pill = stack(vec![icon(name, p.ink.mix(p.ground, shape), 24.0)]).mid().size(if wide { 60.0 } else { 64.0 }, if wide { 38.0 } else { 44.0 }).fill(p.ink.fade(0.07 * over).mix(p.ink, shape), 22.0);
        let label = t(&format!("nav.{name}"));
        // On a phone a well-known sign stands alone
        let e = if wide { col(4.0, vec![pill, text(label, if on { COMPACT_ON } else { COMPACT }, p.ink).lines(1)]).align(Side::Mid).least(76.0, 0.0) } else { pill.named(label) };
        e.on(&mut self.ui, id(("go", name)), move |a| if tab_of(&a.view()) != Some(name) { a.go(match name { "pages" => View::Pages, "words" => View::Words, "teacher" => View::Teacher, _ => View::Settings }) }).plain()
    }

    // One message and one sheet at a time, above whatever is open
    fn overlay(&mut self, layers: &mut Vec<El>, bottom: f32) {
        let p = self.p;
        let wide = self.ui.wide();
        let open = self.sheet.is_some();
        let at = self.ui.anim(id("sheet"), f32::from(open), if open { 450.0 } else { 220.0 });
        if at > 0.0 || open {
            if let Some((serial, title, large, build)) = self.sheet.as_ref().or(self.last_sheet.as_ref()).map(|s| (s.serial, s.title.clone(), s.large, s.build.clone())) {
                let title = if large { text(title, TITLE.at(if wide { 34.0 } else { 29.0 }, 1.35), p.ink) } else { self.head(title) }.grow();
                let x = self.round(id("sheet close"), "close", t("close"), 44.0, None, |a| a.close());
                let mut kids = vec![row(8.0, vec![title, x]).full()];
                kids.extend(build(self));
                let h = self.ui.h;
                let mut card = scroll(id(("sheet scroll", serial)), col(18.0, kids).full().pads(if wide { [26.0, 18.0, 26.0, 26.0] } else { [18.0, 14.0, 18.0, 20.0] })).most(600.0).fill(p.ground, 26.0);
                card.modal = true;
                if !wide { card.radius = [26.0, 0.0] }
                let card = if wide { card.fade(at).moved(0.0, (1.0 - at) * 40.0) } else { card.moved(0.0, (1.0 - at) * h) };
                let mut scrim = stack(vec![]).full().tall().fill(p.scrim.fade(at), 0.0);
                scrim.modal = true; scrim.act = Some(act(|a| a.close()));
                layers.push(scrim);
                layers.push(stack(vec![card]).align(Side::Mid).justify(if wide { Side::Mid } else { Side::End }).full().tall().pads([0.0, 48.0, 0.0, if wide { 48.0 } else { 0.0 }]));
            }
        } else { self.last_sheet = None }
        if let Some((s, from)) = self.note.clone() {
            if self.ui.now - from > 5000.0 { self.note = None; return }
            let rise = self.ui.enter(id(("note", from.to_bits())), 0.0, 350.0);
            self.ui.live = true;
            layers.push(stack(vec![text(s, SMALL, p.ground).pad(20.0, 13.0).most(480.0).fill(p.ink, 22.0).fade(rise).moved(0.0, (1.0 - rise) * 30.0)]).align(Side::Mid).justify(Side::End).full().tall().pads([16.0, 0.0, 16.0, 16.0 + bottom]));
        }
    }

    /// Keys that no field or button took. True when it was used.
    pub fn key(&mut self, k: Key) -> bool {
        if k == Key::Escape {
            if self.hand.is_some() { self.close_menu() } else if self.sheet.is_some() { self.close() } else { self.back() }
            return true;
        }
        if self.sheet.is_some() { return false }
        if let View::Read(r) = &*self.view() { match k { Key::Right => r.turn(self, 1), Key::Left => r.turn(self, -1), _ => return false } return true }
        false
    }

    /// The window is minimised or closing, or it came back.
    pub fn hidden(&mut self, away: bool) {
        Teach::hidden(self, away);
        if away {
            match &*self.view() {
                View::Read(r) => r.quiet(self),
                View::Scan(s) => s.stop(self),
                _ => {}
            }
            if self.works.list.is_empty() { self.tools.rest() }
        } else if let View::Scan(s) = &*self.view() {
            s.resume(self);
        }
    }
}

/// How wide the bar at the side is.
pub const RAIL: f32 = 96.0;
fn tab_of(v: &View) -> Option<&'static str> { match v { View::Pages => Some("pages"), View::Words => Some("words"), View::Teacher => Some("teacher"), View::Settings => Some("settings"), _ => None } }
/// The name of a screen, as the teacher knows it.
pub fn name_of(v: &View) -> &'static str { match v { View::Read(_) => "page", View::Scan(_) => "scan", View::Write(_) => "write", View::Practise(_) => "practice", View::Start => "start", View::Chat => "teacher", View::Call => "call", v => tab_of(v).unwrap_or("pages") } }
