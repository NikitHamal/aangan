//! Things that take a while, written as they happen: a task waits for a thread, a timer or the reader, and goes on where it
//! was. All tasks run on the window's thread, between frames. `on` gives them the app for a moment.
use crate::{app::App, tools::Wake};
use std::{cell::{Cell, RefCell}, collections::HashMap, future::Future, pin::Pin, rc::Rc, sync::{Arc, Mutex}, task::{Context, Poll, Waker}, thread};

type Fut = Pin<Box<dyn Future<Output = ()>>>;
struct Woken { ready: Mutex<Vec<u64>>, wake: Wake }
struct One { id: u64, all: Arc<Woken> }
impl std::task::Wake for One { fn wake(self: Arc<Self>) { self.all.ready.lock().unwrap().push(self.id); (self.all.wake)() } }

pub struct Tasks { all: HashMap<u64, Fut>, last: u64, woken: Arc<Woken>, timers: Vec<(f64, Waker)> }

/// A task that can be ended early. Letting go of this does not end it.
#[derive(Clone, Default)] pub struct Task(Rc<Cell<u64>>);
impl Task {
    pub fn cancel(&self, app: &mut App) { let id = self.0.replace(0); if id != 0 { app.tasks.end(id) } }
    pub fn active(&self, app: &App) -> bool { let id = self.0.get(); id != 0 && app.tasks.all.contains_key(&id) }
}
thread_local! { static ENDED: RefCell<Vec<u64>> = const { RefCell::new(Vec::new()) }; static NOW: Cell<*mut App> = const { Cell::new(std::ptr::null_mut()) } }

impl Tasks {
    pub fn new(wake: Wake) -> Tasks { Tasks { all: HashMap::new(), last: 0, woken: Arc::new(Woken { ready: Mutex::default(), wake }), timers: vec![] } }
    pub fn start(&mut self, f: impl Future<Output = ()> + 'static) -> Task {
        self.last += 1;
        self.all.insert(self.last, Box::pin(f));
        self.woken.ready.lock().unwrap().push(self.last);
        (self.woken.wake)();
        Task(Rc::new(Cell::new(self.last)))
    }
    /// The end of a task may need the app, so it is let go between two steps.
    fn end(&mut self, id: u64) { ENDED.with(|e| e.borrow_mut().push(id)); (self.woken.wake)() }
    /// When the next timer is due, in the window's milliseconds.
    pub fn due(&self) -> Option<f64> { self.timers.iter().map(|t| t.0).min_by(f64::total_cmp) }
}

/// Gives a task the app. Only inside a task, and never one inside another.
pub fn on<T>(f: impl FnOnce(&mut App) -> T) -> T {
    let p = NOW.with(|n| n.replace(std::ptr::null_mut()));
    assert!(!p.is_null(), "the app is in use");
    struct Back(*mut App);
    impl Drop for Back { fn drop(&mut self) { NOW.with(|n| n.set(self.0)) } }
    let _back = Back(p);
    // SAFETY: `step` put this pointer here from the only reference there is, which it does not use while a task runs. It is
    // taken out for as long as `f` runs, so there is never a second reference.
    f(unsafe { &mut *p })
}
fn lent(app: &mut App, f: impl FnOnce()) {
    let old = NOW.with(|n| n.replace(app));
    f();
    NOW.with(|n| n.set(old));
}

/// Lets every task that was woken go on. True when there was one.
pub fn step(app: &mut App) -> bool {
    let now = app.ui.now;
    let (due, later): (Vec<_>, Vec<_>) = std::mem::take(&mut app.tasks.timers).into_iter().partition(|t| t.0 <= now);
    app.tasks.timers = later;
    for (_, w) in due { w.wake() }
    let mut any = false;
    for _ in 0..64 {
        let gone = ENDED.with(|e| std::mem::take(&mut *e.borrow_mut()));
        for id in gone { if let Some(f) = app.tasks.all.remove(&id) { lent(app, move || drop(f)); any = true } }
        let ready = std::mem::take(&mut *app.tasks.woken.ready.lock().unwrap());
        if ready.is_empty() { break }
        for id in ready {
            let Some(mut f) = app.tasks.all.remove(&id) else { continue };
            any = true;
            let w = Waker::from(Arc::new(One { id, all: app.tasks.woken.clone() }));
            let mut done = false;
            lent(app, || done = f.as_mut().poll(&mut Context::from_waker(&w)).is_ready());
            if done { lent(app, move || drop(f)) } else { app.tasks.all.insert(id, f); }
        }
    }
    any
}

/// Waits this many milliseconds.
pub async fn sleep(ms: f64) {
    let until = on(|a| a.ui.now) + ms;
    std::future::poll_fn(|c| on(|a| if a.ui.now >= until { Poll::Ready(()) } else { a.tasks.timers.push((until, c.waker().clone())); (a.tasks.woken.wake)(); Poll::Pending })).await
}
/// Waits until something is so. Looked at a few times a second.
pub async fn until(ms: f64, ok: impl Fn(&mut App) -> bool) -> bool {
    let end = on(|a| a.ui.now) + ms;
    loop { if on(|a| ok(a)) { return true } if on(|a| a.ui.now) > end { return false } sleep(30.0).await }
}

struct Slot<T> { value: Option<T>, gone: bool, waker: Option<Waker> }
/// Hands one value to a waiting task, from any thread. Without a value the task gets None.
pub struct Tell<T>(Arc<Mutex<Slot<T>>>);
pub struct Told<T>(Arc<Mutex<Slot<T>>>);
pub fn once<T>() -> (Tell<T>, Told<T>) { let s = Arc::new(Mutex::new(Slot { value: None, gone: false, waker: None })); (Tell(s.clone()), Told(s)) }
impl<T> Tell<T> { pub fn tell(self, v: T) { self.0.lock().unwrap().value = Some(v) } }
impl<T> Drop for Tell<T> { fn drop(&mut self) { let w = { let mut s = self.0.lock().unwrap(); s.gone = true; s.waker.take() }; if let Some(w) = w { w.wake() } } }
impl<T> Future for Told<T> {
    type Output = Option<T>;
    fn poll(self: Pin<&mut Self>, c: &mut Context<'_>) -> Poll<Option<T>> { let mut s = self.0.lock().unwrap(); if s.gone { return Poll::Ready(s.value.take()) } s.waker = Some(c.waker().clone()); Poll::Pending }
}

/// Values one after another, from any thread.
struct Line<T> { all: std::collections::VecDeque<T>, gone: bool, waker: Option<Waker> }
pub struct Send1<T>(Arc<Mutex<Line<T>>>);
pub struct Take<T>(Arc<Mutex<Line<T>>>);
pub fn queue<T>() -> (Send1<T>, Take<T>) { let l = Arc::new(Mutex::new(Line { all: Default::default(), gone: false, waker: None })); (Send1(l.clone()), Take(l)) }
impl<T> Send1<T> { /** False when nobody listens any more. */ pub fn send(&self, v: T) -> bool { let w = { let mut l = self.0.lock().unwrap(); if Arc::strong_count(&self.0) < 2 { return false } l.all.push_back(v); l.waker.take() }; if let Some(w) = w { w.wake() } true } pub fn open(&self) -> bool { Arc::strong_count(&self.0) > 1 } }
impl<T> Drop for Send1<T> { fn drop(&mut self) { let w = { let mut l = self.0.lock().unwrap(); l.gone = true; l.waker.take() }; if let Some(w) = w { w.wake() } } }
impl<T> Take<T> { pub async fn next(&mut self) -> Option<T> { std::future::poll_fn(|c| { let mut l = self.0.lock().unwrap(); if let Some(v) = l.all.pop_front() { return Poll::Ready(Some(v)) } if l.gone { return Poll::Ready(None) } l.waker = Some(c.waker().clone()); Poll::Pending }).await } }

/// Does something slow on a thread of its own.
pub async fn away<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    let (tell, told) = once();
    thread::spawn(move || tell.tell(work()));
    match told.await { Some(v) => v, None => std::future::pending().await }  // the thread broke: nothing sensible can follow
}

/// Does something when it is let go, also when its task was ended.
pub struct Finally<F: FnMut()>(pub F);
impl<F: FnMut()> Drop for Finally<F> { fn drop(&mut self) { (self.0)() } }

/// One at a time, in the order they came.
#[derive(Clone, Default)] pub struct Turn(Rc<RefCell<(bool, std::collections::VecDeque<Waker>)>>);
pub struct Mine(Turn);
impl Turn { pub async fn take(&self) -> Mine { std::future::poll_fn(|c| { let mut t = self.0.borrow_mut(); if t.0 { t.1.push_back(c.waker().clone()); Poll::Pending } else { t.0 = true; Poll::Ready(()) } }).await; Mine(self.clone()) } }
impl Drop for Mine { fn drop(&mut self) { let all: Vec<Waker> = { let mut t = self.0.0.borrow_mut(); t.0 = false; t.1.drain(..).collect() }; for w in all { w.wake() } } }
/// For the end of a task: gives it the app, unless the app itself is ending.
pub fn ending(f: impl FnOnce(&mut App)) { if !NOW.with(Cell::get).is_null() { on(f) } }
