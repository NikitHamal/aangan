//! The menu at hand: a right click, Shift+F10, the menu key or a long press. What it offers is said by the thing under the pointer,
//! with `El::menu`; where nothing has one, the app offers what is always useful.
use super::{text::*, *};
use crate::{app::{App, View}, screens::{pages, scan}, store::*};

pub struct Deed { mark: &'static str, label: String, danger: bool, run: Act }
pub fn deed(mark: &'static str, key: &str, f: impl Fn(&mut App) + 'static) -> Deed { Deed { mark, label: t(key), danger: false, run: act(f) } }
impl Deed { pub fn danger(mut self) -> Deed { self.danger = true; self } }

pub struct AtHand { x: f32, y: f32, all: Vec<Rc<Deed>>, from: f64, /** what had the focus before */ back: Option<Id>, ring: bool }

impl App {
    pub fn has_menu(&self) -> bool { self.hand.is_some() }
    pub fn close_menu(&mut self) { if let Some(h) = self.hand.take() { self.ui.focus = h.back; self.ui.ring = h.ring && h.back.is_some(); self.ui.live = true } }
    pub fn at_hand(&mut self, x: f32, y: f32, by_key: bool, found: Option<(Menu, Option<usize>)>) {
        if self.has_menu() { return self.close_menu() }
        let all = match found { Some((f, word)) => f(self, word), None if self.sheet() == 0 && !matches!(&*self.view(), View::Start) => self.always(), None => vec![] };
        if all.is_empty() { return }
        self.hand = Some(AtHand { x, y, all: all.into_iter().map(Rc::new).collect(), from: self.ui.now, back: self.ui.focus, ring: self.ui.ring });
        self.ui.focus = by_key.then(|| id(("at hand", 0usize)));
        self.ui.ring = by_key; self.ui.live = true;
    }
    fn always(&mut self) -> Vec<Deed> {
        let dark = self.ui.dark;
        let mut all = vec![];
        if self.stack.len() > 1 { all.push(deed("back", "back", |a| a.back())) }
        all.push(deed("camera", "bring.scan", |a| scan::open(a, None)));
        all.push(deed("write", "bring.text", pages::ask_text));
        all.push(deed("eye", if dark { "menu.light" } else { "menu.dark" }, move |a| { a.state.theme = if dark { Look::Light } else { Look::Dark }; a.state.save() }));
        all.push(deed("settings", "nav.settings", |a| a.go(View::Settings)));
        all
    }
    pub fn draw_menu(&mut self, layers: &mut Vec<El>) {
        let Some((x, y, all, from)) = self.hand.as_ref().map(|h| (h.x, h.y, h.all.clone(), h.from)) else { return };
        let p = self.p;
        let w = (all.iter().fold(0.0f32, |m, d| m.max(self.ui.wide_of(&d.label, SMALL))) + 70.0).clamp(200.0, 300.0).min(self.ui.w - 16.0);
        let h = all.len() as f32 * 44.0 + 12.0;
        let come = if self.ui.still { 1.0 } else { ease(((self.ui.now - from) / 160.0).clamp(0.0, 1.0) as f32) };
        if come < 1.0 { self.ui.live = true }
        let rows = all.into_iter().enumerate().map(|(i, d)| {
            let c = if d.danger { p.accent } else { p.ink };
            row(12.0, vec![icon(d.mark, c, 20.0), text(d.label.clone(), SMALL, c).lines(1).grow()]).full().high(44.0).pad(12.0, 0.0).round(12.0)
                .on(&mut self.ui, id(("at hand", i)), move |a| { let f = d.run.clone(); a.close_menu(); f(a) })
        }).collect();
        let (left, top) = (if x + w + 8.0 > self.ui.w { x - w } else { x }.max(8.0), y.min(self.ui.h - h - 8.0).max(8.0));
        let mut under = stack(vec![]).full().tall();
        under.modal = true; under.act = Some(act(|a| a.close_menu()));
        layers.push(under);
        let mut card = scroll(id("at hand"), col(0.0, rows).full().pad(6.0, 6.0)).width(w).fill(p.sheet, 18.0).border(1.0, p.strong).fade(come).moved(0.0, (come - 1.0) * 6.0);
        card.max_h = self.ui.h - 16.0;
        layers.push(stack(vec![card]).full().tall().pads([left, top, 0.0, 0.0]));
    }
}
