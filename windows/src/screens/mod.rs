pub mod call;
pub mod dock;
pub mod pages;
pub mod read;
pub mod scan;
pub mod settings;
pub mod start;
pub mod teacher;
pub mod words;
pub mod write;

use crate::{app::App, ui::*};

/// A page that scrolls, with room at its edges.
pub fn page(app: &mut App, name: Id, most: f32, gap: f32, kids: Vec<El>) -> El {
    let (g, wide) = (app.ui.gutter(), app.ui.wide());
    let mut e = scroll(name, col(0.0, vec![col(gap, kids).full().most(most)]).align(Side::Mid).full().pads([g, if wide { 26.0 } else { 14.0 }, g, if wide { 36.0 } else { 28.0 } + dock::high(app)]));
    e.tall = true;
    e
}
/// How wide the inside of a page with tabs is.
pub fn inside(app: &App) -> f32 { app.ui.w - 2.0 * app.ui.gutter() - if app.ui.wide() { crate::app::RAIL } else { 0.0 } }
