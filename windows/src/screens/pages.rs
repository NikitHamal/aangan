//! Home: bring something in, or go on with what is here.
use super::*;
use crate::{app::*, bring::{self, Pending, Wrong}, docs::Doc, store::*, task::{away, on}, ui::{canvas::*, kit::*, parts::Box1, text::*}};
use std::{cell::{Cell, RefCell}, future::Future, path::PathBuf, rc::Rc, sync::Arc};

/// Opens a page of a document, the one it was left at when `n` is not given.
pub fn show(app: &mut App, doc: &Rc<Doc>, n: Option<usize>) {
    if let Some(r) = app.page().filter(|r| Rc::ptr_eq(&r.doc, doc)) { let n = n.unwrap_or_else(|| r.n()); if n != r.n() { r.turn(app, n as i64 - r.n() as i64) } return }
    let r = read::Reading::new(doc.clone(), n.unwrap_or_else(|| doc.page.get()).min(doc.count() - 1));
    app.go(View::Pages);
    app.go(View::Read(r.clone()));
    r.open(app);
}
/// Waits for something that is being brought in, and opens it.
pub async fn opening(f: impl Future<Output = Result<Rc<Doc>, Wrong>>) -> Option<Rc<Doc>> {
    if on(|a| { a.ui.live = true; std::mem::replace(&mut a.opening, true) }) { return None }
    let r = f.await;
    on(|a| {
        a.opening = false; a.ui.live = true;
        match r { Ok(d) => { show(a, &d, None); Some(d) } Err(e) => { if !e.is_empty() { a.say(t(&format!("bring.{e}"))) } None } }
    })
}

/// Loads imported photos into bounded pre-flatten frames and opens the pre-save review sheet before committing.
pub fn review_pictures(app: &mut App, paths: Vec<PathBuf>) {
    if paths.is_empty() { return }
    if std::mem::replace(&mut app.opening, true) { return }
    app.ui.live = true;
    app.go_on(async move {
        let res = bring::load_pictures(paths).await;
        on(|a| {
            a.opening = false; a.ui.live = true;
            match res {
                Ok(items) if !items.is_empty() => show_review_sheet(a, Rc::new(RefCell::new(items))),
                Ok(_) => a.say(t("bring.bad")),
                Err(e) => if !e.is_empty() { a.say(t(&format!("bring.{e}"))) },
            }
        });
    });
}

fn fit_box(w: f32, h: f32, ratio: f32) -> (f32, f32, f32, f32) {
    let pad = 22.0;
    let iw = (w - pad * 2.0).max(1.0);
    let ih = (h - pad * 2.0).max(1.0);
    let pw = iw.min(ih * ratio);
    let ph = pw / ratio;
    ((w - pw) / 2.0, (h - ph) / 2.0, pw, ph)
}

fn show_review_sheet(app: &mut App, items: Rc<RefCell<Vec<Pending>>>) {
    let idx = Rc::new(Cell::new(0usize));
    let confirm_del = Rc::new(Cell::new(false));
    let dragging = Rc::new(Cell::new(None::<usize>));
    let stage_size = Rc::new(Cell::new((320.0f32, 240.0f32)));
    let saving = Rc::new(Cell::new(false));
    app.show(t("scan.review"), |_| {}, move |a| {
        let p = a.p;
        let len = items.borrow().len();
        if len == 0 { return vec![] }
        let at = idx.get().min(len - 1);
        idx.set(at);
        let cur = items.borrow()[at].clone();
        let (ow, oh) = if cur.turns % 2 == 1 { (cur.raw_h, cur.raw_w) } else { (cur.raw_w, cur.raw_h) };
        let ratio = (ow.max(1) as f32) / (oh.max(1) as f32);
        let stage_h = (a.ui.h * 0.38).clamp(180.0, 360.0);

        let raw_jpeg = cur.raw_jpeg.clone();
        let turns = cur.turns;
        let pic = Pic {
            key: format!("review/{}/{}/{}", cur.rev, at, turns),
            read: Arc::new(move || bring::preview_jpeg(&raw_jpeg, turns)),
            crop: false,
        };
        let quad = cur.quad;
        let stage_size_draw = stage_size.clone();
        let mut stage = draw(move |d, r| {
            stage_size_draw.set((r.w, r.h));
            d.fill(r, 18.0, p.surface);
            let (ox, oy, pw, ph) = fit_box(r.w, r.h, ratio);
            let img_rect = Rect::new(r.x + ox, r.y + oy, pw, ph);
            d.image(&pic, img_rect, 8.0);
            let pts: Vec<(f32, f32)> = (0..4).map(|i| (img_rect.x + quad[i * 2] * pw, img_rect.y + quad[i * 2 + 1] * ph)).collect();
            let mut loop_pts = pts.clone();
            loop_pts.push(pts[0]);
            d.line(&loop_pts, 2.5, GOLD);
            for (cx, cy) in pts {
                d.fill(Rect::new(cx - 10.0, cy - 10.0, 20.0, 20.0), 10.0, GOLD);
                d.fill(Rect::new(cx - 7.0, cy - 7.0, 14.0, 14.0), 7.0, p.ground);
            }
        }).full().high(stage_h).named(tf("scan.review.page", &[("n", number(at + 1))]));
        stage.id = id("review stage");

        let (it_pen, idx_pen, drag_pen, sz_pen) = (items.clone(), idx.clone(), dragging.clone(), stage_size.clone());
        stage.pen = Some(Rc::new(move |a, phase, x, y| {
            let (rw, rh) = sz_pen.get();
            let at = idx_pen.get();
            let mut list = it_pen.borrow_mut();
            let Some(item) = list.get_mut(at) else { return };
            let (ow, oh) = if item.turns % 2 == 1 { (item.raw_h, item.raw_w) } else { (item.raw_w, item.raw_h) };
            let ratio = (ow.max(1) as f32) / (oh.max(1) as f32);
            let (ox, oy, pw, ph) = fit_box(rw, rh, ratio);
            if phase == 0 {
                let mut best = None;
                let mut best_d = 28.0f32; // >= 44px diameter touch target
                for i in 0..4 {
                    let hx = ox + item.quad[i * 2] * pw;
                    let hy = oy + item.quad[i * 2 + 1] * ph;
                    let dist = (x - hx).hypot(y - hy);
                    if dist <= best_d { best_d = dist; best = Some(i); }
                }
                drag_pen.set(best);
            }
            if phase == 2 { drag_pen.set(None); return }
            if let Some(corner) = drag_pen.get() {
                let nx = ((x - ox) / pw.max(1.0)).clamp(0.0, 1.0);
                let ny = ((y - oy) / ph.max(1.0)).clamp(0.0, 1.0);
                item.quad[corner * 2] = nx;
                item.quad[corner * 2 + 1] = ny;
                item.dirty = true;
                a.ui.live = true;
            }
        }));

        let mut out = vec![];
        if len > 1 {
            let (i1, i2, c1, c2) = (idx.clone(), idx.clone(), confirm_del.clone(), confirm_del.clone());
            let prev = a.round(id("review prev"), "back", t("page.before"), 44.0, None, move |a| {
                let v = i1.get();
                if v > 0 { i1.set(v - 1); c1.set(false); a.ui.live = true }
            }).when(at > 0);
            let next = a.round(id("review next"), "next", t("page.after"), 44.0, None, move |a| {
                let v = i2.get();
                if v + 1 < len { i2.set(v + 1); c2.set(false); a.ui.live = true }
            }).when(at + 1 < len);
            let count = text(tf("page.of", &[("n", number(at + 1)), ("total", number(len))]), SMALL, p.third);
            out.push(row(8.0, vec![prev, count, next]).justify(Side::Mid).full());
        }
        out.push(stage);

        let (it_rot, idx_rot, c_rot) = (items.clone(), idx.clone(), confirm_del.clone());
        let rot_btn = a.button(id("review rotate"), t("scan.rotate"), Btn::Plain, Some("again"), move |a| {
            let at = idx_rot.get();
            if let Some(item) = it_rot.borrow_mut().get_mut(at) {
                item.turns = (item.turns + 1) % 4;
                item.quad = bring::rotate_quad(item.quad);
                item.dirty = true;
                item.rev += 1;
                c_rot.set(false);
                a.ui.live = true;
            }
        });
        let mut ctrls = vec![rot_btn];
        if len > 1 {
            let (it_e, idx_e, c_e) = (items.clone(), idx.clone(), confirm_del.clone());
            ctrls.push(a.button(id("review earlier"), t("scan.earlier"), Btn::Plain, Some("back"), move |a| {
                let at = idx_e.get();
                if at > 0 {
                    it_e.borrow_mut().swap(at - 1, at);
                    idx_e.set(at - 1);
                    c_e.set(false);
                    a.ui.live = true;
                }
            }).when(at > 0));
            let (it_l, idx_l, c_l) = (items.clone(), idx.clone(), confirm_del.clone());
            ctrls.push(a.button(id("review later"), t("scan.later"), Btn::Plain, Some("next"), move |a| {
                let at = idx_l.get();
                let mut list = it_l.borrow_mut();
                if at + 1 < list.len() {
                    list.swap(at, at + 1);
                    idx_l.set(at + 1);
                    c_l.set(false);
                    a.ui.live = true;
                }
            }).when(at + 1 < len));
        }
        let (it_rt, idx_rt, c_rt) = (items.clone(), idx.clone(), confirm_del.clone());
        ctrls.push(a.button(id("review retake"), t("scan.retake"), Btn::Plain, Some("camera"), move |a| {
            let picked = a.shell.clone().pick(true);
            let Some(first) = picked.into_iter().next() else { return };
            c_rt.set(false);
            let (it_rt, at) = (it_rt.clone(), idx_rt.get());
            a.go_on(async move {
                if let Ok(mut fresh) = bring::load_pictures(vec![first]).await {
                    if let Some(mut one) = fresh.pop() {
                        on(|a| {
                            let mut list = it_rt.borrow_mut();
                            if let Some(slot) = list.get_mut(at) {
                                one.rev = slot.rev + 1;
                                *slot = one;
                                a.ui.live = true;
                            }
                        });
                    }
                } else { on(|a| a.say(t("bring.bad"))) }
            });
        }));
        let c_del = confirm_del.clone();
        ctrls.push(a.button(id("review delete"), t("delete"), Btn::Quiet, Some("trash"), move |a| {
            c_del.set(true);
            a.ui.live = true;
        }));
        out.push(flow(8.0, 8.0, ctrls).full());

        if confirm_del.get() {
            let (it_y, idx_y, c_y, c_n) = (items.clone(), idx.clone(), confirm_del.clone(), confirm_del.clone());
            let yes = a.button(id("review delete yes"), t("delete"), Btn::Danger, None, move |a| {
                let at = idx_y.get();
                let mut list = it_y.borrow_mut();
                if at < list.len() { list.remove(at); }
                let rem = list.len();
                drop(list);
                c_y.set(false);
                if rem == 0 { a.close(); } else { idx_y.set(at.min(rem - 1)); a.ui.live = true }
            });
            let no = a.button(id("review delete no"), t("cancel"), Btn::Plain, None, move |a| {
                c_n.set(false);
                a.ui.live = true;
            });
            out.push(col(10.0, vec![
                a.lead(tf("scan.delete.ask", &[("n", number(at + 1))])),
                row(10.0, vec![yes, no]),
            ]).full().pad(14.0, 14.0).fill(p.surface, 18.0));
        }

        let (it_done, sav_done) = (items.clone(), saving.clone());
        let is_saving = saving.get();
        let done_btn = a.button(id("review done"), tf("scan.done", &[("n", number(len))]), Btn::Gold, None, move |a| {
            if sav_done.get() { return }
            let batch = it_done.borrow().clone();
            if batch.is_empty() { a.close(); return }
            sav_done.set(true);
            let sheet = a.sheet();
            let sav = sav_done.clone();
            a.go_on(async move {
                let shots = away(move || {
                    let mut out = Vec::with_capacity(batch.len());
                    for mut item in batch {
                        bring::reflatten(&mut item)?;
                        out.push(item.shot);
                    }
                    Some(out)
                }).await;
                let doc = shots.and_then(|s| bring::commit_shots(s).ok());
                on(|a| {
                    sav.set(false);
                    match doc {
                        Some(doc) => { a.close_only(sheet); show(a, &doc, None); }
                        None => a.say(t("bring.bad")),
                    }
                });
            });
        }).when(!is_saving);
        out.push(row(0.0, vec![done_btn]).justify(Side::End).full());
        out
    });
}

fn choose(app: &mut App, photo: bool) {
    let all = app.shell.clone().pick(photo);
    if all.is_empty() { return }
    if photo || all.iter().all(|p| bring::is_picture_path(p)) {
        review_pictures(app, all);
    } else {
        app.go_on(async move { opening(bring::files(all)).await; });
    }
}

fn door(app: &mut App, name: &'static str, mark: &'static str, fill: Color, ink: Color, h: f32, f: impl Fn(&mut App) + 'static) -> El {
    let (wide, big, on) = (app.ui.wide(), name == "bring.scan", app.opening);
    let label = text(t(name), if big { NAME.at(22.0, 1.4) } else if wide { NAME } else { LABEL }, ink);
    let mut e = col(12.0, vec![icon(mark, ink, 32.0), label]).justify(Side::Between).full().high(h).pad(if wide { 20.0 } else if big { 18.0 } else { 14.0 }, if wide { 20.0 } else { 14.0 }).fill(fill, 26.0);
    if big { e = e.border(1.5, GOLD); e = app.busy(e, on) }
    let mut e = e.named(t(name)).on(&mut app.ui, id(("door", name)), f);
    e.off = on;
    e
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let (wide, room) = (app.ui.wide(), inside(app));
    let h = if wide { 148.0 } else if app.ui.w < 360.0 { 124.0 } else { 114.0 };
    let scan = door(app, "bring.scan", "camera", ACTION, WHITE, if wide { h } else { 120.0 }, |a| choose(a, true));
    let others = vec![
        door(app, "bring.file", "file", p.recognition.fill, p.recognition.ink, h, |a| choose(a, false)),
        door(app, "bring.link", "link", p.indigo.fill, p.indigo.ink, h, ask_link),
        door(app, "bring.text", "write", p.translit.fill, p.translit.ink, h, ask_text),
    ];
    let bring = if wide { let mut all = vec![scan.share(1.4)]; all.extend(others.into_iter().map(El::grow)); row(12.0, all).full() } else { col(12.0, vec![scan, row(if app.ui.w < 360.0 { 8.0 } else { 12.0 }, others.into_iter().map(El::grow).collect()).full()]).full() };
    let n = if wide { ((room + 18.0) / 182.0).max(2.0) as usize } else { 2 };
    let w = ((room - 18.0 * (n - 1) as f32) / n as f32).floor();
    let cards = app.docs.list().iter().enumerate().map(|(i, d)| card(app, d, w).arrive(&mut app.ui, id(("card in", &d.id)), i)).collect();
    let kids = vec![app.title(t("nav.pages")), bring, grid(n, 18.0, 24.0, cards).full()];
    page(app, id("pages"), f32::MAX, 24.0, kids)
}

fn card(app: &mut App, d: &Rc<Doc>, w: f32) -> El {
    let p = app.p;
    let mark = icon(match d.from.as_str() { "pdf" => "file", "link" => "link", "text" => "write", _ => "camera" }, p.third, 36.0);
    let mut face = vec![stack(vec![mark]).mid().full().tall()];
    if d.pictured() { let f = app.docs.picture(d, 0); face.push(picture(Pic { key: format!("doc/{}/0", d.id), read: Arc::new(move || std::fs::read(&f).ok()), crop: true }).tall().round(18.0)) }
    let words = col(2.0, vec![app.name(d.name()).lines(2), app.fine(tf("book.pages", &[("n", number(d.count()))]))]);
    let me = d.clone();
    col(10.0, vec![stack(face).full().high(w / 0.8).fill(p.surface, 18.0), words]).named(d.name()).on(&mut app.ui, id(("doc", &d.id)), move |a| show(a, &me, None))
}

fn ask_link(app: &mut App) {
    let to = Rc::new(RefCell::new(String::new()));
    let go: Act = { let to = to.clone(); act(move |a| {
        let s = to.borrow().clone();
        if s.trim().is_empty() || a.opening { return }
        let sheet = a.sheet();
        a.go_on(async move { if opening(bring::link(&s)).await.is_some() { on(|a| a.close_only(sheet)) } });
    }) };
    app.ui.edits.remove(&id("link"));
    app.show(t("bring.link"), |_| {}, move |a| {
        let (to, go, on) = (to.clone(), go.clone(), a.opening);
        let f = a.field(id("link"), Field { name: t("bring.link"), hint: "https://".into(), enter: Some(go.clone()), ..Field::default() }, move |_, s| *to.borrow_mut() = s);
        let b = a.button(id("link go"), t("bring.read"), Btn::Gold, None, move |a| go(a));
        let mut b = a.busy(b, on);
        b.off = on;
        vec![f, b]
    });
    app.ui.focus = Some(id("link"));
}
fn ask_text(app: &mut App) {
    let body = Rc::new(RefCell::new(String::new()));
    app.ui.edits.remove(&id("new text"));
    app.show(t("bring.text"), |_| {}, move |a| {
        let (b, c) = (body.clone(), body.clone());
        let w = a.writing(id("new text"), t("bring.text"), Box1::default(), move |_, s| *b.borrow_mut() = s);
        let g = a.button(id("text go"), t("bring.read"), Btn::Gold, None, move |a| { let s = c.borrow().clone(); if !s.trim().is_empty() { a.go_on(async move { opening(bring::text("", &s)).await; }); } });
        vec![w, g.when(!a.opening)]
    });
    app.ui.focus = Some(id("new text"));
}
