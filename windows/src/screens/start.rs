//! Getting started: one printed page, and what Aangan does with it.
use super::*;
use crate::{app::*, docs::{Fresh, Page, Para}, store::*, ui::{canvas::*, kit::*, text::*}, work};
use serde_json::Value;
use std::{cell::{Cell, RefCell}, rc::Rc, sync::Arc};

const PAPER: &[u8] = include_bytes!("../../../web/art/sample.jpg");
fn sample() -> &'static Value { static S: std::sync::OnceLock<Value> = std::sync::OnceLock::new(); S.get_or_init(|| serde_json::from_str(include_str!("../../../spec/sample/sample.json")).unwrap()) }
fn num(v: &Value) -> f32 { v.as_f64().unwrap_or(0.0) as f32 }

fn done(app: &mut App) { app.state.ready = true; app.state.save(); app.go(View::Pages) }
/// Opens the printed page of the first screen as a document.
pub fn open_sample(app: &mut App) {
    let o = sample();
    let doc = app.docs.list().into_iter().find(|d| d.sample).map(Ok).unwrap_or_else(|| {
        let page = Rc::new(Page { w: Cell::new(num(&o["w"]) as usize), h: Cell::new(num(&o["h"]) as usize), read: Cell::new(true), paras: RefCell::new(o["paras"].as_array().unwrap().iter().map(Para::of).collect()), ..Page::default() });
        app.docs.add(Fresh { title: o["title"].as_str().unwrap().into(), from: "scan", pages: vec![page], pictures: vec![PAPER.to_vec()], sample: true, ..Fresh::default() })
    });
    done(app);
    match doc { Ok(d) => pages::show(app, &d, Some(0)), Err(_) => app.say(t("error.file")) }
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let (g, at, wide) = (app.ui.gutter(), app.start.min(3), app.ui.wide());
    let missing = app.missing_essentials();
    let seg = app.segments(id("app language"), vec![(false, "नेपाली".into()), (true, "English".into())], &english(), |a, v| { set_english(v); a.state.save() });
    let head = row(0.0, vec![text(t("app"), HEAD, p.ink), seg]).justify(Side::Between).full().pad(g, 10.0);
    let name = ["hello", "two", "three", "four"][at];
    let mut words = vec![app.title(t(&format!("{name}.title"))).arrive(&mut app.ui, id(("start title", at)), 0)];
    if at < 2 {
        words.push(app.lead(t(&format!("{name}.text"))).arrive(&mut app.ui, id(("start text", at)), 2));
    } else if at == 2 {
        if !missing.is_empty() {
            let names = missing.iter().map(|tool| t(&format!("tool.{}", tool.id))).collect::<Vec<_>>().join(", ");
            let total: u64 = missing.iter().map(|tool| tool.size).sum();
            let ids: Vec<String> = missing.iter().map(|tool| tool.id.clone()).collect();
            words.push(app.lead(tf("three.text", &[("tools", names), ("size", size_text(total))])).arrive(&mut app.ui, id(("start text", at)), 2));
            words.push(app.button(id("essentials"), t("three.get"), Btn::Gold, Some("download"), move |a| {
                for key in &ids {
                    let k = key.clone();
                    a.go_on(async move { work::download(&k).await; });
                }
                a.start = 3;
                a.ui.live = true;
            }).arrive(&mut app.ui, id(("start get", at)), 4));
        } else {
            words.push(app.lead(t("three.ready")).arrive(&mut app.ui, id(("start text", at)), 2));
        }
    } else {
        words.push(app.button(id("sample"), t("four.sample"), Btn::Gold, None, open_sample).arrive(&mut app.ui, id(("start text", at)), 2));
    }
    let words = col(0.0, vec![col(18.0, words).full().most(840.0).least(0.0, 144.0)]).align(Side::Mid).full().pad(g, 20.0);
    let stage = stage(app, at);
    let back = if at > 0 { app.round(id("back"), "back", t("back"), 52.0, None, |a| a.start -= 1) } else { space(52.0, 52.0) };
    let dots = app.dots(id("start dots"), 4, at, &[]);
    let has_missing = at == 2 && !missing.is_empty();
    let next_label = t(if at == 0 { "hello.start" } else if at == 3 { "four.own" } else if has_missing { "three.skip" } else { "next" });
    let next_look = if at == 3 || has_missing { Btn::Plain } else { Btn::Gold };
    let next = app.button(id(("next", at)), next_label, next_look, None, |a| if a.start < 3 { a.start += 1; a.ui.live = true } else { done(a) }).least(if wide { 112.0 } else { 96.0 }, 48.0);
    let foot = row(8.0, vec![stack(vec![back]).share(if app.ui.w < 360.0 { 0.4 } else if wide { 1.0 } else { 0.6 }), dots, stack(vec![next]).align(Side::End).share(1.0)]).full().pad(g, 12.0);
    col(0.0, vec![head, stage.grow(), words, foot]).full().tall()
}

/// The page is read from top to bottom, its first lines are spoken, and then they stand beside their English.
fn stage(app: &mut App, at: usize) -> El {
    let p = app.p;
    let o = sample();
    let (w, h, wide, low) = (num(&o["w"]), num(&o["h"]), app.ui.wide(), app.ui.h < 640.0);
    let first = &o["paras"][1];
    // The first sentence is enough for a low window
    let part = |k: &str, end: char| { let s = first[k].as_str().unwrap(); if low { s.split_inclusive(end).next().unwrap().to_string() } else { s.to_string() } };
    let said = part("t", '।');
    let since = if at > 0 || app.ui.still { f64::MAX } else { app.ui.since(id("stage")) };
    let beam = (since / 2200.0).min(1.0) as f32;
    let n = if since > 1200.0 { ((since - 1200.0) / 220.0) as usize } else { usize::MAX };
    let mut to = 0;
    let marks: Vec<_> = said.split(' ').enumerate().filter_map(|(i, x)| { let a = to; to += x.len() + 1; (i == n).then_some((a, a + x.len(), p.voice.tide)) }).collect();
    if since < 1200.0 || !marks.is_empty() { app.ui.live = true }
    let room = app.ui.w - 2.0 * app.ui.gutter();
    let tall = (app.ui.h - 64.0 - 76.0 - 16.0 - if at == 2 && low { 280.0 } else if wide { 200.0 } else if low { 200.0 } else { 236.0 }).clamp(100.0, 560.0);
    let paper = if wide { tall * w / h } else { (tall * w / h).min(room * if at >= 2 { 0.7 } else { 0.42 }) };
    let lines: Vec<[f32; 4]> = o["lines"].as_array().unwrap().iter().map(|b| [0, 1, 2, 3].map(|i| num(&b[i]))).collect();
    let page = draw(move |d, r| {
        d.fill(r, 14.0, WHITE);
        d.image(&Pic { key: "sample".into(), read: Arc::new(|| Some(PAPER.to_vec())), crop: false }, r, 14.0);
        let k = r.w / w;
        for b in &lines { let part = ((beam * (h + 160.0) - b[1]) / 160.0).clamp(0.0, 1.0); if part > 0.0 { d.fill(Rect::new(r.x + b[0] * k, r.y + b[1] * k, b[2] * k * part, b[3] * k), 4.0, LIT) } }
        if beam < 1.0 { d.fill(Rect::new(r.x, r.y + beam * r.h, r.w, 4.0), 0.0, p.accent) }
    }).size(paper, paper * h / w).round(14.0).border(1.0, p.line).clip();
    let mut kids = vec![page];
    if at < 2 {
        let mut words = text(said, if wide { BODY.at(23.0, 1.7) } else if low { BODY.at(14.0, 1.64) } else { BODY.at(16.0, 1.69) }, p.ink);
        if let Kind::Text { marks: m, .. } = &mut words.kind { *m = marks }
        let mut side = vec![words];
        if at == 1 { let come = app.ui.enter(id("stage english"), 0.0, 600.0); side.push(text(part("en", '.'), if wide { BODY } else if low { COMPACT } else { SMALL }, p.indigo.ink).pad(if wide { 18.0 } else { 13.0 }, if wide { 16.0 } else { 11.0 }).fill(p.indigo.fill, 20.0).fade(come).moved(0.0, (1.0 - come) * 16.0)) }
        let gap = if wide { 48.0 } else { 14.0 };
        kids.push(col(14.0, side).width((room - paper - gap).min(416.0)));
        return stack(vec![row(gap, kids)]).mid().full().pad(app.ui.gutter(), 8.0).clip();
    }
    stack(kids).mid().full().pad(app.ui.gutter(), 8.0).clip()
}
