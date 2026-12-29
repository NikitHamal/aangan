//! The books, by class and theme, and what one book is.
use super::*;
use crate::{app::*, books::Book, store::*, ui::{canvas::*, kit::*, text::*}};
use std::{fs, sync::Arc};

/// A cover. While its book comes, the picture is grey and fills with colour from below.
pub fn cover(app: &mut App, b: &Book, radius: f32) -> El {
    let p = app.p;
    if b.own { return stack(vec![icon("read", p.third, 40.0)]).mid().fill(p.surface2, radius) }
    let part = app.coming.get(&b.id).copied();
    let shown = app.ui.anim(id(("fill", &b.id)), part.unwrap_or(1.0), 400.0);
    let (file, path, from) = (app.books.dir.join(&b.cover), format!("content/{}", b.cover), app.source());
    let pic = Pic { key: format!("cover/{}", b.id), crop: true, part: 1.0, read: Arc::new(move || fs::read(&file).ok().or_else(|| { let d = from.bytes(&path).ok()?; let _ = write(&file, &d); Some(d) })) };
    let veil = p.surface2;
    draw(move |d, r| {
        d.fill(r, radius, veil);
        d.image(&pic, r, radius);
        if part.is_some() { d.clipped(Rect::new(r.x, r.y, r.w, r.h * (1.0 - shown)), |d| d.fill(r, radius, veil.fade(0.78))) }
    })
}
fn percent(p: f32) -> String { tf("downloading", &[("p", number((p * 100.0).round() as i64))]) }

pub fn card(app: &mut App, name: &str, b: &Arc<Book>, small: bool, w: f32, f: impl Fn(&mut App, &str) + 'static) -> El {
    let p = app.p;
    let here = app.books.is_here(&b.id);
    let at = app.state.progress(&b.id);
    let (home, school) = (app.state.home.clone(), app.state.school.clone());
    let line = match app.coming.get(&b.id) { Some(v) => percent(*v), None if !here => size_text(b.size), None if at.page > 0 && !at.done => tf("reader.page", &[("n", number(at.page + 1)), ("total", number(b.pages))]), None => tf("book.pages", &[("n", number(b.pages))]) };
    let mut kids = vec![cover(app, b, 18.0).full().high((w * 0.75).round()), space(0.0, 6.0), text(b.name(&home), if small { LABEL } else { NAME }, p.ink).lines(3)];
    let under = b.under(&home, &school);
    if !small && !under.is_empty() { kids.push(text(under, SMALL, p.second).lines(2)) }
    kids.push(text(line, COMPACT, if here { p.translit.ink } else { p.third }));
    let key = b.id.clone();
    col(2.0, kids).named(b.name(&home)).on(&mut app.ui, id((name, &b.id)), move |a| f(a, &key))
}
/// Covers side by side.
pub fn shelf(app: &mut App, name: &str, books: &[Arc<Book>], f: impl Fn(&mut App, &str) + 'static) -> El {
    let (n, g) = (columns(app), gap(app));
    let w = ((app.ui.w - 2.0 * app.ui.gutter() - if app.ui.wide() { 104.0 } else { 0.0 } - g * (n - 1) as f32) / n as f32).floor();
    let f = std::rc::Rc::new(f);
    let kids = books.iter().map(|b| { let f = f.clone(); let c = card(app, name, b, false, w, move |a, i| f(a, i)); c.flip(id((name, &b.id, "at")), 1.0) }).collect();
    let mut e = grid(n, g, 26.0, kids);
    e.flip_root = true;
    e
}
pub fn levels(any: bool) -> Vec<(i64, String)> { if any { vec![0, 1, 2, 3, 4] } else { vec![1, 2, 3, 4, 0] }.into_iter().map(|n| (n, t(&if n == 0 { "class.any".into() } else { format!("class.{n}") }))).collect() }

pub fn view(app: &mut App) -> El {
    let (level, theme) = (app.level, app.theme);
    let all: Vec<Arc<Book>> = app.books.all().cloned().collect();
    let fits: Vec<_> = all.iter().filter(|b| (level == 0 || b.level == level || b.own) && (theme == 0 || b.theme == theme)).cloned().collect();
    let home = app.state.home.clone();
    let (mine, others): (Vec<_>, Vec<_>) = fits.iter().cloned().partition(|b| b.own || app.books.langs(b).contains(&home));
    let last = if theme != 0 { None } else { all.iter().filter(|b| app.books.is_here(&b.id)).map(|b| (app.state.progress(&b.id), b)).filter(|(p, _)| p.at > 0 && !p.done).max_by_key(|(p, _)| p.at).map(|(p, b)| (p, b.clone())) };

    let title = app.title(t("nav.read"));
    let seg = app.segments(id("level"), levels(true), &level, |a, v| a.level = v);
    let mut themes = vec![(0, t("theme.any"))];
    themes.extend(app.books.themes.iter().map(|t| (t.id, t.name().to_string())));
    let g = app.ui.gutter();
    let chips = app.chips(id("themes"), themes, &theme, |a, v| a.theme = v);
    let chips = stack(vec![chips.width(app.ui.w - if app.ui.wide() { 104.0 } else { 0.0 })]).size(0.0, 44.0).moved(-g, 0.0);
    let mut kids = vec![flow(16.0, 16.0, vec![title, seg]).justify(Side::Between).full(), chips];
    if let Some((at, b)) = last {
        let p = app.p;
        let (c, l, n) = (cover(app, &b, 16.0).size(108.0, 81.0), text(t("read.continue"), COMPACT, p.second), app.name(b.name(&home)).lines(2));
        let m = app.meter(id("last"), (at.page + 1) as f32 / b.pages as f32, 4.0, 4.0);
        let key = b.id.clone();
        kids.push(row(16.0, vec![c, col(4.0, vec![l, n, m]).grow(), icon("next", p.ink, 24.0)]).full().most(560.0).pad(12.0, 12.0).fill(p.surface, 26.0).named(t("read.continue")).on(&mut app.ui, id("continue"), move |a| reader::open(a, &key)));
    }
    if !mine.is_empty() { kids.push(shelf(app, "book", &mine, |a, i| a.open(Sheet::Book(i.into())))) }
    for l in ["thl", "thr"] { if l != home {
        let more: Vec<_> = others.iter().filter(|b| b.langs.iter().any(|x| x == l) && !(l == "thr" && b.langs.iter().any(|x| x == "thl"))).cloned().collect();
        if !more.is_empty() { let h = app.head(tf("read.others", &[("lang", t(l))])); kids.push(h.pads([0.0, 20.0, 0.0, 0.0])); kids.push(shelf(app, "book", &more, |a, i| a.open(Sheet::Book(i.into())))) }
    } }
    if fits.is_empty() { kids.push(app.lead(t(if all.is_empty() { "error.catalog" } else { "read.none" })).pad(0.0, 40.0)) }
    page(app, id("library"), 1e5, 26.0, kids)
}

/// The sheet of one book.
pub fn about(app: &mut App, key: &str) -> (String, Vec<El>) {
    let Some(b) = app.books.book(key) else { return (String::new(), vec![]) };
    let p = app.p;
    let (home, school) = (app.state.home.clone(), app.state.school.clone());
    let here = app.books.is_here(key);
    let part = app.coming.get(key).copied();
    let mut info = vec![];
    if !b.under(&home, &school).is_empty() { info.push(app.lead(b.under(&home, &school))) }
    let mut rows = vec![("book.theme", app.books.themes.iter().find(|x| x.id == b.theme).map_or(String::new(), |x| x.name().into())), ("book.level", if b.level > 0 { t(&format!("class.{}", b.level)) } else { String::new() }), ("book.langs", app.books.langs(&b).iter().map(|l| t(l)).collect::<Vec<_>>().join(", "))];
    let mut source = None;
    if here && !b.own { if let Some(o) = library_book(app, key) {
        let names = |v: &serde_json::Value| crate::books::list(v).join(", ");
        rows.push(("book.by", names(&o.credits["authors"]))); rows.push(("book.art", names(&o.credits["illustrators"])));
        rows.push(("book.translated", o.credits["translators"].as_object().map(|m| m.iter().filter(|(_, v)| !names(v).is_empty()).map(|(l, v)| format!("{}: {}", t(l), names(v))).collect::<Vec<_>>().join("; ")).unwrap_or_default()));
        source = Some((o.licence.clone(), o.source.clone()));
    } }
    let mut list: Vec<El> = rows.into_iter().filter(|r| !r.1.is_empty()).map(|(k, v)| row(0.0, vec![text(t(k), SMALL, p.third).width(130.0), text(v, SMALL, p.ink).grow()]).align(Side::Start).full()).collect();
    if let Some((licence, url)) = source.filter(|s| !s.1.is_empty()) { let l = app.link(id("source"), t("book.source"), SMALL, p.ink, move |a| a.shell.clone().open_link(&url)); list.push(row(0.0, vec![text(licence, SMALL, p.third).width(130.0), l]).full()) }
    info.push(col(6.0, list).full());
    let k = key.to_string();
    let mut act_row = vec![app.button(id("get"), match part { Some(v) => percent(v), None if here => t("book.open"), None => tf("book.get", &[("size", size_text(b.size))]) }, Btn::Gold, None, move |a| { let k2 = k.clone(); a.get_book(&k, act(move |a| { a.close(); reader::open(a, &k2) })) }).when(part.is_none())];
    if here {
        let (k1, k2) = (key.to_string(), key.to_string());
        act_row.push(app.button(id("practise"), t("book.practise"), Btn::Plain, None, move |a| { a.close(); practice::open(a, &k1, false) }));
        act_row.push(app.button(id("remove"), t("book.remove"), Btn::Quiet, None, move |a| { a.books.remove(&k2); a.close() }));
    }
    info.push(flow(10.0, 10.0, act_row));
    let title = b.name(&home).to_string();
    if app.ui.wide() { let c = cover(app, &b, 22.0).size(230.0, 230.0); (title, vec![row(24.0, vec![c, col(20.0, info).grow()]).align(Side::Start).full()]) }
    else { let h = ((app.ui.w - 32.0) * 9.0 / 16.0).round(); let c = cover(app, &b, 22.0).full().high(h); info.insert(0, c); (title, info) }
}
/// The open book of the sheet, kept while the sheet is.
fn library_book(app: &mut App, key: &str) -> Option<Arc<crate::books::OpenBook>> {
    if app.about.as_ref().map_or(true, |b| b.id != key) { app.about = app.books.open(key).map(Arc::new) }
    app.about.clone()
}
