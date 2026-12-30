//! Dedicated full-screen note-taking and writing workspace with Roman-to-Nepali transliteration and voice dictation.
use crate::{app::*, bring, screens::pages, store::*, ui::{kit::*, parts::Box1, text::*, *}};
use std::{cell::RefCell, rc::Rc};

#[derive(Default)]
pub struct Draft {
    pub title: RefCell<String>,
    pub body: RefCell<String>,
}

pub fn view(app: &mut App, draft: &Rc<Draft>) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let has_body = !draft.body.borrow().trim().is_empty();
    let word_count = draft.body.borrow().split_whitespace().count();

    let back = app.round(id("write back"), "back", t("back"), 44.0, None, |a| a.back());
    let heading = text(t("bring.text"), NAME.at(19.0, 1.35), p.ink).grow();
    let d_save = draft.clone();
    let mut save = app.button(id("write go"), t("bring.read"), Btn::Gold, None, move |a| {
        let title = d_save.title.borrow().trim().to_string();
        let body = d_save.body.borrow().clone();
        if !body.trim().is_empty() && !a.opening {
            a.go_on(async move { pages::opening(bring::text(&title, &body)).await; });
        }
    });
    save.off = !has_body || app.opening;

    let head = row(10.0, vec![back, heading, save]).align(Side::Mid).full().pads([g, 10.0, g, 10.0]);
    let div1 = stack(vec![]).high(1.0).full().fill(p.line, 0.0);

    let d_title = draft.clone();
    let title_field = app.field(
        id("write title"),
        Field { name: t("write.title"), hint: t("write.title"), style: NAME.at(20.0, 1.4), least: 48.0, ..Field::default() },
        move |_, s| *d_title.title.borrow_mut() = s,
    );
    let d_body = draft.clone();
    let editor = app.writing(
        id("write body"),
        t("write.placeholder"),
        Box1 { full: true, ..Box1::default() },
        move |_, s| *d_body.body.borrow_mut() = s,
    );

    let body = scroll(
        id("write scroll"),
        col(0.0, vec![col(14.0, vec![title_field, editor]).full().most(768.0)])
            .align(Side::Mid)
            .full()
            .pads([g, 16.0, g, 24.0]),
    ).grow();

    let div2 = stack(vec![]).high(1.0).full().fill(p.line, 0.0);
    let foot = row(
        12.0,
        vec![
            app.fine(t("write.hint")).grow(),
            app.fine(tf("write.words", &[("n", number(word_count))])),
        ],
    ).align(Side::Mid).full().pads([g, 10.0, g, 12.0]);

    col(0.0, vec![head, div1, body, div2, foot]).full().tall()
}
