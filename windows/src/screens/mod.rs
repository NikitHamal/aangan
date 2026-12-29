pub mod library;
pub mod practice;
pub mod reader;
pub mod settings;
pub mod start;
pub mod studio;

use crate::{app::App, ui::*};

/// A page that scrolls, with room at its edges.
pub fn page(app: &mut App, name: Id, most: f32, gap: f32, kids: Vec<El>) -> El {
    let (g, wide) = (app.ui.gutter(), app.ui.wide());
    let mut e = scroll(name, col(0.0, vec![col(gap, kids).full().most(most)]).align(Side::Mid).full().pads([g, if wide { 36.0 } else { 16.0 }, g, if wide { 40.0 } else { 28.0 }]));
    e.tall = true;
    e
}
/// How many covers fit side by side.
pub fn columns(app: &App) -> usize { let w = app.ui.w - 2.0 * app.ui.gutter(); if app.ui.w < 360.0 { 1 } else if app.ui.wide() { ((w - 104.0 + 20.0) / 208.0).max(2.0) as usize } else { 2 } }
pub fn gap(app: &App) -> f32 { if app.ui.wide() { 20.0 } else { 14.0 } }
