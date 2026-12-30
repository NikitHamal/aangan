//! A sheet to write or paste on, with Roman letters turned into Nepali, or by voice.
use crate::{app::*, bring, screens::pages, store::*, ui::{canvas::CLEAR, kit::*, parts::Box1, text::*, *}};
use std::{cell::RefCell, rc::Rc};

#[derive(Default)] pub struct Draft { pub title: RefCell<String>, pub body: RefCell<String> }

pub fn view(app: &mut App, draft: &Rc<Draft>) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let some = !draft.body.borrow().trim().is_empty();
    let words = draft.body.borrow().split_whitespace().count();
    let d = draft.clone();
    let save = app.button(id("write go"), t("bring.read"), Btn::Gold, None, move |a| {
        let (title, body) = (d.title.borrow().trim().to_string(), d.body.borrow().clone());
        if !body.trim().is_empty() && !a.opening { a.go_on(async move { pages::opening(bring::text(&title, &body)).await; }); }
    }).when(some && !app.opening);
    let head = row(8.0, vec![app.round(id("write back"), "back", t("back"), 44.0, None, |a| a.back()), text(t("bring.text"), NAME, p.ink).lines(1).grow(), save]).full().high(62.0).pads([(g - 10.0).max(4.0), 0.0, g, 0.0]);
    let (x, y) = (draft.clone(), draft.clone());
    let title = app.field(id("write title"), Field { name: t("write.title"), hint: t("write.title"), bare: true, style: HEAD, least: 46.0, ..Field::default() }, move |_, s| *x.title.borrow_mut() = s);
    let line = stack(vec![]).high(1.0).full().fill(p.green.deep, 0.0);
    let editor = app.writing(id("write body"), t("write.placeholder"), Box1 { full: true, ..Box1::default() }, move |_, s| *y.body.borrow_mut() = s);
    let pad = if app.ui.wide() { 26.0 } else { 16.0 };
    let paper = col(10.0, vec![title, line, editor]).full().most(820.0).pads([pad, pad * 0.6, pad, pad]).fill(p.green.fill, 26.0);
    let body = scroll(id("write scroll"), col(0.0, vec![paper]).align(Side::Mid).full().pads([g, 0.0, g, 12.0])).grow();
    let foot = col(0.0, vec![row(12.0, vec![app.fine(t("write.hint")).grow(), app.fine(tf("write.words", &[("n", number(words))])).lines(1)]).full().most(820.0)]).align(Side::Mid).full().pads([g, 6.0, g, 14.0]).fill(CLEAR, 0.0);
    col(0.0, vec![head, body, foot]).full().tall()
}
