//! Getting started: five steps along the painted wall.
use super::*;
use crate::{app::*, store::*, ui::{canvas::*, kit::*, text::*}};
use serde_json::Value;
use std::{rc::Rc, sync::Arc};

struct Scene { name: &'static str, w: f32, h: f32, focus: f32, data: &'static [u8] }
const SCENES: [Scene; 5] = [
    Scene { name: "village", w: 946.0, h: 420.0, focus: 0.4, data: include_bytes!("../../../web/art/village.webp") },
    Scene { name: "family", w: 1226.0, h: 420.0, focus: 0.56, data: include_bytes!("../../../web/art/family.webp") },
    Scene { name: "children", w: 1496.0, h: 420.0, focus: 0.2, data: include_bytes!("../../../web/art/children.webp") },
    Scene { name: "journey", w: 1465.0, h: 420.0, focus: 0.79, data: include_bytes!("../../../web/art/journey.webp") },
    Scene { name: "friends", w: 1380.0, h: 420.0, focus: 0.56, data: include_bytes!("../../../web/art/friends.webp") },
];

/// Five scenes from Kailari side by side between two triangle borders, seen through a window that pans.
fn frieze(app: &mut App, at: usize, h: f32) -> El {
    let w = app.ui.w;
    let band = (w * 0.024).clamp(12.0, 18.0).round();
    let inner = h - 2.0 * band;
    let wide: Vec<f32> = SCENES.iter().map(|s| (s.w * inner / s.h).round()).collect();
    let to = (wide[..at].iter().sum::<f32>() + wide[at] * SCENES[at].focus - w / 2.0).clamp(0.0, (wide.iter().sum::<f32>() - w).max(0.0));
    let x = app.ui.moving(id("frieze"), to, 1400.0, |t| bezier(t, 0.45, 0.05, 0.15, 1.0));
    let wall = app.p.wall;
    let mut e = draw(move |d, r| {
        d.fill(r, 0.0, wall);
        let mut left = r.x - x;
        for (s, sw) in SCENES.iter().zip(&wide) { let data = s.data; d.image(&Pic { key: format!("art/{}", s.name), read: Arc::new(move || Some(data.to_vec())), crop: true, part: 1.0 }, Rect::new(left, r.y + band, *sw, inner), 0.0); left += sw }
        // Triangles between two lines, above and below
        let k = d.scale();
        let step = (band * 1.7 * k).round();
        let key = ((w * k) as u32, (band * k) as u32);
        let strip = d.ui.strips.get(&key).cloned().unwrap_or_else(|| {
            let (n, b) = (((w * k) / step) as usize + 3, band * k);
            let (mut fill, mut line) = (vec![], vec![]);
            let half = k.max(1.0) * 0.55;
            for i in 0..n { let a = i as f32 * step; let (p, q, s) = ((a, b - k), (a + step / 2.0, 2.0 * k), (a + step, b - k)); fill.push(vec![p, q, s]); for (m, o) in [(p, q), (q, s)] { let len = (o.0 - m.0).hypot(o.1 - m.1); let (nx, ny) = ((o.1 - m.1) / len * half, (m.0 - o.0) / len * half); line.push(vec![(m.0 + nx, m.1 + ny), (o.0 + nx, o.1 + ny), (o.0 - nx, o.1 - ny), (m.0 - nx, m.1 - ny)]) } }
            let (sw, sh) = ((n as f32 * step) as usize + 2, b.ceil() as usize);
            let s = Rc::new((polygon(sw, sh, &fill), polygon(sw, sh, &line)));
            d.ui.strips.clear();
            d.ui.strips.insert(key, s.clone());
            s
        });
        let ink = rgb(0x1D1A18);
        for top in [r.y, r.y + r.h - band] {
            d.fill(Rect::new(r.x, top, r.w, band), 0.0, rgb(0x25805D));
            let from = r.x - ((x * k) % step) / k;
            d.mask(&strip.0, from, top, rgb(0xD01F42)); d.mask(&strip.1, from, top, ink);
            d.fill(Rect::new(r.x, top, r.w, 2.0), 0.0, ink); d.fill(Rect::new(r.x, top + band - 2.0, r.w, 2.0), 0.0, ink);
        }
    }).full().high(h);
    e.clip = true;
    e
}

fn go(app: &mut App, to: usize) { if to < 5 { *app.view() = View::Start(to); app.ui.focus = None; app.ui.live = true } else { finish(app) } }
fn finish(app: &mut App) { app.state.ready = true; app.level = app.state.level; app.state.save(); app.go(View::Read) }

fn rows(app: &mut App, options: Vec<(String, String)>, now: &str, columns: usize, f: impl Fn(&mut App, &str) + 'static) -> El {
    let f = Rc::new(f);
    let p = app.p;
    let kids = options.into_iter().map(|(v, name)| { let (on, f) = (v == now, f.clone()); let key = id(("choice", &v)); app.chosen(key, on, (p.recognition.fill, p.recognition.ink, p.surface), move |a| f(a, &v), |ink| text(name, if on { NAME } else { BODY }, ink)).align(Side::Start).pad(20.0, 8.0).least(0.0, 56.0) }).collect();
    grid(columns, 8.0, 8.0, kids).full().most(544.0)
}

pub fn view(app: &mut App, at: usize) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let seg = app.segments(id("app language"), vec![(false, "नेपाली".into()), (true, "English".into())], &english(), |a, v| { set_english(v); a.state.save() });
    let head = row(0.0, vec![text("आँगन", HEAD, p.ink), seg]).justify(Side::Between).full().pad(g, 10.0);
    let h = (app.ui.h * if app.ui.wide() { 0.38 } else { 0.29 }).clamp(150.0, 440.0).min((app.ui.h - 550.0).max(150.0)).round();
    let wall = frieze(app, at, h);
    let mut kids: Vec<El> = vec![];
    match at {
        0 => kids = vec![app.title(t("hello.title")), app.lead(t("hello.text"))],
        1 => {
            let home = app.state.home.clone();
            kids.push(app.title(t("home.title")));
            kids.push(rows(app, vec![("thl".into(), t("thl")), ("thr".into(), t("thr")), ("ne".into(), t("home.ne"))], &home, 1, |a, v| a.state.pick_home(v)));
            let open = app.more;
            let mut other = vec![app.link(id("other"), t("home.other"), BODY, p.second, |a| a.more = !a.more)];
            if open { other.push(app.body(t("home.other.text"))) }
            kids.push(col(8.0, other));
        }
        2 => { let level = app.state.level.to_string(); kids.push(app.title(t("class.title"))); kids.push(rows(app, library::levels(false).into_iter().map(|(n, s)| (n.to_string(), s)).collect(), &level, 2, |a, v| { a.state.level = v.parse().unwrap_or(0); a.state.save() })) }
        3 => {
            // Two printed lines from the books, not written for this screen
            let all: Value = serde_json::from_str(include_str!("../../../spec/demo.json")).unwrap();
            let lines = crate::books::list(&all[app.state.home.as_str()]);
            kids.push(app.title(t("bridge.title"))); kids.push(app.lead(t("bridge.text")));
            let (home, school) = (app.state.home.clone(), app.state.school.clone());
            let c = reader::crossing(app, &reader::Lines { key: id("demo"), home: &lines[0], school: &lines[1], home_lang: &home, school_lang: &school, step: app.state.bridge, peek: false, marks: None, playing: None, buttons: false });
            kids.push(app.bridge());
            kids.push(stack(vec![c]).justify(Side::Mid).full().least(0.0, 168.0));
        }
        _ => {
            kids.push(app.title(t("first.title"))); kids.push(app.lead(t("first.text")));
            let mine: Vec<_> = app.books.all().filter(|b| b.langs.contains(&app.state.home) && b.id != "603230bd").cloned().collect();
            let mut fit: Vec<_> = mine.iter().filter(|b| app.state.level == 0 || b.level == app.state.level).cloned().collect();
            if fit.is_empty() { fit = mine }
            fit.sort_by_key(|b| b.size); fit.truncate(3);
            if fit.is_empty() { kids.push(app.body(t("error.catalog"))) }
            let most = (app.ui.w - 2.0 * g).min(if app.ui.h < 860.0 { 540.0 } else { 700.0 });
            let w = ((most - 24.0) / 3.0).floor();
            let cards = fit.iter().map(|b| library::card(app, "first", b, true, w, |a, i| { let k = i.to_string(); a.get_book(i, act(move |a| { finish(a); reader::open(a, &k) })) })).collect();
            kids.push(grid(3, 12.0, 0.0, cards).full().most(most));
        }
    }
    let kids = kids.into_iter().enumerate().map(|(i, k)| k.arrive(&mut app.ui, id(("step", at, i)), i * 2)).collect();
    let mut body = scroll(id(("start", at)), stack(vec![col(16.0, kids).full().most(700.0)]).align(Side::Mid).justify(if app.ui.wide() { Side::Mid } else { Side::Start }).full().tall().pad(g, 22.0));
    body.tall = true;
    let back = if at > 0 { app.round(id("back"), "back", t("back"), 52.0, None, move |a| go(a, at - 1)) } else { space(52.0, 52.0) };
    let dots = (0..5).map(|i| { let v = app.ui.anim(id(("dot", i)), f32::from(i == at), 350.0); space(8.0 + 20.0 * v, 8.0).fill(p.surface3.mix(p.ink, v), 4.0) }).collect();
    let next = app.button(id("next"), t(match at { 0 => "hello.start", 4 => "skip", _ => "next" }), if at == 4 { Btn::Plain } else { Btn::Gold }, None, move |a| go(a, at + 1)).least(112.0, 48.0);
    let foot = row(0.0, vec![stack(vec![back]).share(1.0), row(if app.ui.w < 360.0 { 6.0 } else { 8.0 }, dots), stack(vec![next]).align(Side::End).share(1.0)]).full().pad(g, 12.0);
    col(0.0, vec![head, wall, body.grow(), foot]).full().tall()
}
