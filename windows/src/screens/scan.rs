//! Live webcam scanner: preview frames from Media Foundation, capture full-resolution pages, remove unwanted shots,
//! and save a new scanned document or append pages to an existing one.
use super::*;
use crate::{app::*, bring::{self, Wrong}, camera::Camera, docs::Doc, store::*, task::*, ui::{canvas::*, kit::*, text::*}};
use std::{cell::{Cell, RefCell}, future::Future, rc::Rc, sync::{atomic::{AtomicBool, Ordering::Relaxed}, Arc}};

struct Captured { id: u64, jpeg: Vec<u8>, thumb: Arc<Vec<u8>> }

/// State for an open webcam scanning session (new document or appending to an existing scanned document).
pub struct Scanner {
    pub doc: Option<Rc<Doc>>,
    want: Arc<AtomicBool>,
    camera: RefCell<Option<Camera>>,
    task: RefCell<Task>,
    frames: RefCell<Vec<(u64, Arc<Vec<u8>>)>>,
    ratio: Cell<f32>,
    taken: RefCell<Vec<Captured>>,
    next_id: Cell<u64>,
    capturing: Cell<bool>,
    saving: Cell<bool>,
    flash: Cell<f64>,
    failed: Cell<bool>,
}

/// Opens the live webcam scanner. `doc` is `None` for a new scan, or `Some(doc)` for `Scan more pages`.
pub fn open(app: &mut App, doc: Option<Rc<Doc>>) {
    let s = Rc::new(Scanner {
        doc,
        want: Arc::new(AtomicBool::new(false)),
        camera: RefCell::default(),
        task: RefCell::default(),
        frames: RefCell::default(),
        ratio: Cell::new(4.0 / 3.0),
        taken: RefCell::default(),
        next_id: Cell::new(0),
        capturing: Cell::new(false),
        saving: Cell::new(false),
        flash: Cell::new(-1000.0),
        failed: Cell::new(false),
    });
    app.go(View::Scan(s.clone()));
    s.start(app);
}

/// Waits for pages being appended to an existing document and navigates to the first added page.
pub async fn appending(doc: Rc<Doc>, f: impl Future<Output = Result<usize, Wrong>>) -> Option<usize> {
    if on(|a| { a.ui.live = true; std::mem::replace(&mut a.opening, true) }) { return None }
    let r = f.await;
    on(|a| {
        a.opening = false;
        a.ui.live = true;
        match r {
            Ok(from) => { pages::show(a, &doc, Some(from)); Some(from) }
            Err(e) => { if !e.is_empty() { a.say(t(&format!("bring.{e}"))) } None }
        }
    })
}

impl Scanner {
    pub fn active(&self) -> bool { self.camera.borrow().is_some() }
    pub fn count(&self) -> usize { self.taken.borrow().len() }
    pub fn ready(&self) -> bool { !self.frames.borrow().is_empty() }

    /// Starts the webcam capture thread and frame loop.
    pub fn start(self: &Rc<Self>, app: &mut App) {
        self.stop(app);
        self.failed.set(false);
        let (send, mut take) = queue();
        let cam = Camera::open(self.want.clone(), move |f| send.send(f));
        *self.camera.borrow_mut() = Some(cam);
        let me = self.clone();
        let task = app.go_on(async move {
            let mut n = 0u64;
            while let Some(f) = take.next().await {
                let Some(f) = f else {
                    on(|a| {
                        me.failed.set(true);
                        me.stop(a);
                        if !matches!(&*a.view(), View::Scan(s) if Rc::ptr_eq(s, &me)) { return }
                        a.say(t("scan.denied"));
                        a.back();
                        let picked = a.shell.clone().pick(true);
                        if picked.is_empty() { return }
                        match me.doc.clone() {
                            None => { a.go_on(async move { pages::opening(bring::files(picked)).await; }); }
                            Some(doc) => { a.go_on(async move { appending(doc.clone(), bring::append_files(doc, picked)).await; }); }
                        }
                    });
                    break;
                };
                if f.w > 0 && f.h > 0 { me.ratio.set(f.w as f32 / f.h as f32) }
                n += 1;
                let preview = f.small.clone();
                {
                    let mut list = me.frames.borrow_mut();
                    if list.len() > 2 { list.remove(0); }
                    list.push((n, f.small));
                }
                if let Some(jpeg) = f.full {
                    let cid = me.next_id.get() + 1;
                    me.next_id.set(cid);
                    me.taken.borrow_mut().push(Captured { id: cid, jpeg, thumb: preview });
                    me.capturing.set(false);
                    on(|a| me.flash.set(a.ui.now));
                }
                on(|a| {
                    a.ui.pics.forget(&format!("scan/live/{}", n.saturating_sub(4)));
                    a.ui.live = true;
                });
            }
        });
        *self.task.borrow_mut() = task;
    }

    /// Immediately stops the webcam thread and drops the Camera handle.
    pub fn stop(&self, app: &mut App) {
        *self.camera.borrow_mut() = None;
        self.task.borrow().cancel(app);
        self.frames.borrow_mut().clear();
        self.capturing.set(false);
        self.want.store(false, Relaxed);
        app.ui.pics.forget("scan/live/");
        app.ui.live = true;
    }

    /// Stops the webcam and clears cached thumbnail bitmaps when leaving the scanner route.
    pub fn leave(&self, app: &mut App) {
        self.stop(app);
        app.ui.pics.forget("scan/thumb/");
    }

    /// Restarts the webcam when the window returns from being minimized.
    pub fn resume(self: &Rc<Self>, app: &mut App) {
        if !self.saving.get() && !self.failed.get() && self.camera.borrow().is_none() {
            self.start(app);
        }
    }

    fn take(&self, app: &mut App) {
        if self.saving.get() || self.capturing.get() || self.camera.borrow().is_none() { return }
        self.capturing.set(true);
        self.want.store(true, Relaxed);
        app.ui.live = true;
    }

    fn remove(&self, app: &mut App, cid: u64) {
        if self.saving.get() { return }
        self.taken.borrow_mut().retain(|c| c.id != cid);
        app.ui.pics.forget(&format!("scan/thumb/{cid}"));
        app.ui.live = true;
    }

    fn finish(self: &Rc<Self>, app: &mut App) {
        if self.saving.get() || self.taken.borrow().is_empty() { return }
        self.saving.set(true);
        self.stop(app);
        let jpegs: Vec<Vec<u8>> = self.taken.borrow().iter().map(|c| c.jpeg.clone()).collect();
        let me = self.clone();
        match self.doc.clone() {
            None => {
                app.go_on(async move {
                    if pages::opening(bring::pictures(jpegs)).await.is_none() {
                        on(|a| {
                            me.saving.set(false);
                            if matches!(&*a.view(), View::Scan(s) if Rc::ptr_eq(s, &me)) { me.start(a) }
                        });
                    }
                });
            }
            Some(doc) => {
                app.go_on(async move {
                    if appending(doc.clone(), bring::append(doc, jpegs)).await.is_none() {
                        on(|a| {
                            me.saving.set(false);
                            if matches!(&*a.view(), View::Scan(s) if Rc::ptr_eq(s, &me)) { me.start(a) }
                        });
                    }
                });
            }
        }
    }
}

fn fit(w: f32, h: f32, ratio: f32) -> (f32, f32, f32, f32) {
    let pw = w.min(h * ratio);
    let ph = pw / ratio;
    ((w - pw) / 2.0, (h - ph) / 2.0, pw, ph)
}

pub fn view(app: &mut App, s: &Rc<Scanner>) -> El {
    let p = app.p;
    let wide = app.ui.wide();
    let narrow = app.ui.w < 520.0;
    let g = app.ui.gutter();
    let line = || stack(vec![]).full().high(1.0).fill(p.line, 0.0);

    let head = row(12.0, vec![
        app.round(id("scan close"), "close", t("close"), 44.0, None, |a| a.back()),
        app.name(t("bring.scan")).lines(1).grow(),
    ]).full().least(0.0, 64.0).pads([(g - 10.0).max(8.0), 0.0, g, 0.0]);

    let frames = s.frames.borrow().clone();
    let ratio = s.ratio.get().clamp(0.4, 2.5);
    let flash_age = app.ui.now - s.flash.get();
    let flash = if !app.ui.still && (0.0..260.0).contains(&flash_age) {
        app.ui.live = true;
        (1.0 - flash_age as f32 / 260.0) * 0.45
    } else {
        0.0
    };
    let preview = draw(move |d, r| {
        let (dx, dy, pw, ph) = fit(r.w, r.h, ratio);
        let at = Rect::new(r.x + dx, r.y + dy, pw, ph);
        d.fill(at, 12.0, rgb(0x0B0C10));
        for (n, b) in &frames {
            let b = b.clone();
            d.image(&Pic { key: format!("scan/live/{n}"), read: Arc::new(move || Some(b.to_vec())), crop: false }, at, 12.0);
        }
        if at.w > 64.0 && at.h > 64.0 {
            let inset = if at.w < 320.0 { 12.0 } else { 20.0 };
            let len = if at.w < 320.0 { 20.0 } else { 28.0 };
            let th = 2.0;
            let guide = WHITE.fade(0.85);
            let (x0, y0, x1, y1) = (at.x + inset, at.y + inset, at.r() - inset, at.b() - inset);
            d.fill(Rect::new(x0, y0, len, th), 0.0, guide);
            d.fill(Rect::new(x0, y0, th, len), 0.0, guide);
            d.fill(Rect::new(x1 - len, y0, len, th), 0.0, guide);
            d.fill(Rect::new(x1 - th, y0, th, len), 0.0, guide);
            d.fill(Rect::new(x0, y1 - th, len, th), 0.0, guide);
            d.fill(Rect::new(x0, y1 - len, th, len), 0.0, guide);
            d.fill(Rect::new(x1 - len, y1 - th, len, th), 0.0, guide);
            d.fill(Rect::new(x1 - th, y1 - len, th, len), 0.0, guide);
        }
        if flash > 0.0 { d.fill(at, 12.0, WHITE.fade(flash)) }
    }).full().tall();
    let pad_f = if wide { 16.0 } else { 10.0 };
    let finder = stack(vec![preview]).full().tall().pad(pad_f, pad_f).fill(ACTION, 18.0);
    let finder_wrap = stack(vec![finder]).mid().full().tall().most(896.0);

    let taken: Vec<(u64, Arc<Vec<u8>>)> = s.taken.borrow().iter().map(|c| (c.id, c.thumb.clone())).collect();
    let count = taken.len();
    let mut main_kids = vec![finder_wrap.grow()];
    if count > 0 {
        let (tw, th) = if wide { (84.0, 100.0) } else { (72.0, 88.0) };
        let thumbs: Vec<El> = taken.into_iter().enumerate().map(|(i, (cid, thumb))| {
            let me = s.clone();
            let pic = picture(Pic { key: format!("scan/thumb/{cid}"), read: Arc::new(move || Some(thumb.to_vec())), crop: true }).tall().round(12.0);
            let badge = stack(vec![icon("close", WHITE, 14.0)]).mid().size(24.0, 24.0).fill(ACTION, 12.0);
            let rm = stack(vec![badge]).align(Side::End).justify(Side::Start).size(44.0, 44.0).pad(6.0, 6.0)
                .named(tf("scan.remove", &[("n", number(i + 1))]))
                .on(&mut app.ui, id(("scan remove", cid)), move |a| me.remove(a, cid));
            stack(vec![pic, stack(vec![rm]).align(Side::End).justify(Side::Start).full().tall()])
                .size(tw, th).fill(p.surface, 12.0).border(1.0, p.line).clip()
        }).collect();
        let strip = across(id("scan strip"), row(12.0, thumbs).pad(4.0, 2.0));
        main_kids.push(stack(vec![strip]).align(Side::Mid).full().most(896.0));
    }
    let body = col(if wide { 16.0 } else { 12.0 }, main_kids)
        .align(Side::Mid).full().pads([g, if wide { 20.0 } else { 12.0 }, g, if wide { 16.0 } else { 10.0 }]);

    let (saving, capturing, active) = (s.saving.get(), s.capturing.get(), s.active());
    let ring = stack(vec![
        stack(vec![icon("camera", p.ground, 24.0)]).mid().size(48.0, 48.0).fill(p.ink, 24.0),
    ]).mid().size(64.0, 64.0).fill(p.ground, 32.0).border(2.0, p.ink);
    let me = s.clone();
    let shutter = col(4.0, vec![ring, text(t("scan.take"), LABEL, p.ink).lines(1)])
        .align(Side::Mid)
        .named(t("scan.take"))
        .on(&mut app.ui, id("scan take"), move |a| me.take(a))
        .when(!saving && !capturing && active);

    let me = s.clone();
    let done = app.button(id("scan done"), tf("scan.done", &[("n", number(count))]), Btn::Gold, None, move |a| me.finish(a));
    let mut done = app.busy(done, saving);
    done.off = saving;

    let foot_inner = if narrow {
        if count > 0 {
            row(12.0, vec![stack(vec![shutter]).align(Side::Mid).grow(), done]).align(Side::Mid).full()
        } else {
            stack(vec![shutter]).mid().full()
        }
    } else {
        let right = stack(vec![if count > 0 { done } else { space(0.0, 48.0) }]).align(Side::End).justify(Side::Mid).grow();
        row(16.0, vec![stack(vec![]).grow(), shutter, right]).align(Side::Mid).full().most(1024.0)
    };
    let foot = stack(vec![foot_inner]).align(Side::Mid).full().pad(g, if narrow { 10.0 } else { 14.0 });

    col(0.0, vec![head, line(), body.grow(), line(), foot]).full().tall()
}
