//! Long work that goes on while the reader does something else: reading or translating a whole document, and downloads.
use crate::{app::App, bring, docs::Doc, net::{Broken, Gate}, store::{t, tf}, task::*, tools::{lang_of, Tools}, translate};
use std::{cell::{Cell, RefCell}, future::Future, pin::Pin, rc::Rc};

#[derive(Clone, Copy, PartialEq, Debug)] pub enum Is { Waiting, Running, Paused }
/// kind is read, translate or download.
pub struct Work { pub kind: &'static str, pub of: String, doc: Option<Rc<Doc>>, pub total: f32, pub done: Cell<f32>, pub state: Cell<Is>, was: Cell<Is>, gate: Gate, task: RefCell<Task>, ends: RefCell<Vec<Tell<()>>> }
impl Work {
    pub fn name(&self) -> String { self.doc.as_ref().map_or_else(|| t(&format!("tool.{}", self.of)), |d| d.name()) }
    pub fn part(&self) -> f32 { self.done.get() / self.total }
    pub fn pause(&self, on: bool) { if on != (self.state.get() == Is::Paused) { if on { self.was.set(self.state.replace(Is::Paused)) } else { self.state.set(self.was.get()) } self.gate.pause(on) } }
    pub fn cancel(&self, app: &mut App) { self.gate.end(); if self.kind != "download" { self.task.borrow().cancel(app) } }
    async fn pass(&self) { while self.state.get() == Is::Paused { sleep(120.0).await } }
    fn begin(&self) { if self.state.get() == Is::Paused { self.was.set(Is::Running) } else { self.state.set(Is::Running) } }
    async fn end(self: Rc<Self>) { let (tell, told) = once(); self.ends.borrow_mut().push(tell); drop(self); told.await; }
    /// What it does now, for the row and for Windows.
    pub fn says(&self) -> String {
        match self.state.get() {
            Is::Paused => t("job.paused"), Is::Waiting => t("job.waiting"),
            Is::Running if self.kind == "download" => tf("downloading", &[("p", crate::store::number((self.done.get() * 100.0) as i64))]),
            Is::Running => format!("{} · {}", t(&format!("job.{}", self.kind)), tf("job.of", &[("n", crate::store::number((self.done.get() as i64 + 1).min(self.total as i64))), ("total", crate::store::number(self.total as i64))])),
        }
    }
}
type Doing = Pin<Box<dyn Future<Output = Result<(), String>>>>;

/// Reading and translating wait for each other, because they share the processor. Downloads run beside them.
#[derive(Default)] pub struct Works { pub list: Vec<Rc<Work>>, turn: Turn }
impl Works {
    pub fn find(&self, kind: &str, of: &str) -> Option<Rc<Work>> { self.list.iter().find(|w| w.kind == kind && w.of == of).cloned() }
}

fn start(app: &mut App, kind: &'static str, of: &str, doc: Option<Rc<Doc>>, total: f32, doing: impl FnOnce(Rc<Work>) -> Doing + 'static) -> Rc<Work> {
    if let Some(w) = app.works.find(kind, of) { return w }
    let w = Rc::new(Work { kind, of: of.into(), doc, total, done: Cell::new(0.0), state: Cell::new(Is::Waiting), was: Cell::new(Is::Waiting), gate: Gate::default(), task: RefCell::default(), ends: RefCell::default() });
    app.works.list.push(w.clone());
    let (me, turn) = (w.clone(), app.works.turn.clone());
    let task = app.tasks.start(async move {
        let gone = me.clone();
        let _end = Finally(move || ending(|a| { a.works.list.retain(|x| !Rc::ptr_eq(x, &gone)); gone.ends.borrow_mut().clear(); a.ui.live = true }));
        let _mine = if kind == "download" { None } else { Some(turn.take().await) };
        me.pass().await; me.begin();
        let r = doing(me.clone()).await;
        me.pass().await;
        on(|a| match r { Ok(()) if kind == "download" => {} Ok(()) => a.told(&format!("job.done.{kind}"), &me.name()), Err(e) if kind == "download" => if !e.is_empty() { a.say(e) }, Err(_) => a.told("job.failed", &me.name()) });
    });
    *w.task.borrow_mut() = task;
    app.ui.live = true;
    w
}

/// Downloads a tool. Asking twice gives the same download. True when it is here.
pub async fn download(id: &str) -> bool {
    if on(|a| a.tools.has(id)) { return true }
    let key = id.to_string();
    let w = on(|a| start(a, "download", id, None, 1.0, move |w| Box::pin(async move {
        let (tool, dir, from) = on(|a| (a.tools.tool(&key).cloned(), a.tools.folder(&key), a.source()));
        let tool = tool.ok_or_else(|| t("error.net"))?;
        let (send, mut take) = queue();
        let gate = w.gate.clone();
        std::thread::spawn(move || { let mut shown = 0.0; let r = Tools::download(&tool, &dir, &from, &gate, &mut |p| if p - shown > 0.005 { shown = p; send.send(Err(p)); }); send.send(Ok(r)); });
        loop {
            match take.next().await {
                Some(Err(p)) => { w.done.set(p); on(|a| a.ui.live = true) }
                Some(Ok(Ok(()))) => { on(|a| a.tools.arrived(&key)); return Ok(()) }
                Some(Ok(Err(Broken::Stopped))) => return Err(String::new()),
                Some(Ok(Err(e))) => return Err(e.text()),
                None => return Err(t("error.net")),
            }
        }
    })));
    w.end().await;
    on(|a| a.tools.has(id))
}
fn moved(w: &Work, to: f32) { w.done.set(to); on(|a| a.ui.live = true) }
fn gone(doc: &Doc) -> bool { on(|a| a.docs.find(&doc.id).is_none()) }

/// Reads every page of a document that is not read yet. False when none was left.
pub fn read_all(app: &mut App, doc: &Rc<Doc>) -> bool {
    let left: Vec<usize> = doc.pages().iter().enumerate().filter(|(_, p)| !p.read.get()).map(|(i, _)| i).collect();
    if left.is_empty() { return false }
    let d = doc.clone();
    start(app, "read", &doc.id, Some(doc.clone()), left.len() as f32, move |w| Box::pin(async move {
        for (k, n) in left.into_iter().enumerate() {
            w.pass().await;
            if gone(&d) { return Ok(()) }
            if !bring::read(&d, n, &|| {}, &|at, all| moved(&w, k as f32 + at as f32 / all as f32)).await.map_err(str::to_string)? { return Err("page reader".into()) }
            moved(&w, k as f32 + 1.0);
        }
        Ok(())
    }));
    true
}
/// Translates every page of a document, reading it first where that is needed.
pub fn translate_all(app: &mut App, doc: &Rc<Doc>) -> bool {
    if doc.pages().iter().all(|p| p.read.get() && p.paras().iter().all(|x| x.tr().is_some())) { return false }
    let d = doc.clone();
    start(app, "translate", &doc.id, Some(doc.clone()), doc.count() as f32, move |w| Box::pin(async move {
        for k in 0..d.count() {
            w.pass().await;
            if gone(&d) { return Ok(()) }
            if !bring::read(&d, k, &|| {}, &|_, _| {}).await.map_err(str::to_string)? { return Err("page reader".into()) }
            let todo: Vec<_> = d.at(k).paras().into_iter().filter(|x| x.tr().is_none()).collect();
            for (i, x) in todo.iter().enumerate() {
                w.pass().await;
                let from = lang_of(&x.text).await;
                if on(|a| translate::way(a, &from)).is_some() { let s = translate::paragraph(&x.text, &from, &|_| {}).await.map_err(str::to_string)?; *x.tr.borrow_mut() = Some(s) }
                moved(&w, k as f32 + (i + 1) as f32 / todo.len() as f32);
            }
            moved(&w, k as f32 + 1.0);
            on(|a| a.docs.save(&d));
        }
        Ok(())
    }));
    true
}
