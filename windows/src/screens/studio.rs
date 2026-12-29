//! Studio: people add their language to a book, page by page, in writing or in their own voice.
use super::*;
use crate::{app::*, books::*, sound::{self, Mic, Playing}, store::*, tools::PrintLine, ui::{canvas::*, image::{self, Raw}, kit::*, text::*}};
use std::{fs, path::PathBuf, sync::Arc};

const LANGS: [&str; 6] = ["thl", "thr", "dty", "bho", "mai", "mgp"];

#[derive(Clone)] pub struct Offer { id: String, book: String, lang: String, by: String, size: u64, sha256: String, file: String }
pub fn offers(s: &str) -> Vec<Offer> {
    let v: serde_json::Value = serde_json::from_str(s).unwrap_or_default();
    let x = |o: &serde_json::Value, k: &str| o[k].as_str().unwrap_or("").to_string();
    v["layers"].as_array().map(|a| a.iter().map(|o| Offer { id: x(o, "id"), book: x(o, "book"), lang: x(o, "lang"), by: x(o, "by"), size: o["size"].as_u64().unwrap_or(0), sha256: x(o, "sha256"), file: x(o, "file") }).collect()).unwrap_or_default()
}

pub fn home(app: &mut App) -> El {
    let p = app.p;
    let wide = app.ui.wide();
    let mut kids = vec![app.title(t("studio.title")), app.lead(t("studio.text"))];
    let ways = [("read", "studio.new", p.translit), ("camera", "studio.photo", p.recognition), ("open", "studio.open", p.indigo)];
    let cards: Vec<El> = ways.into_iter().enumerate().map(|(i, (mark, label, tone))| {
        col(0.0, vec![icon(mark, tone.ink, 32.0), text(t(label), NAME, tone.ink)]).justify(Side::Between).full().high(if wide { 150.0 } else { 108.0 }).pad(20.0, 20.0).fill(tone.fill, 26.0)
            .on(&mut app.ui, id(("way", i)), move |a| match i { 0 => a.go(View::PickBook), 1 => a.go(View::Photo(Box::default())), _ => { let sh = a.shell.clone(); if let Some(f) = sh.pick(false) { a.open_file(f) } } }).arrive(&mut app.ui, id(("way in", i)), i * 2)
    }).collect();
    kids.push(grid(if wide { 3 } else { 1 }, 12.0, 12.0, cards).full());
    let work: Vec<Layer> = app.books.layers.iter().filter(|l| app.books.book(&l.book).is_some()).cloned().collect();
    if !work.is_empty() { kids.push(app.head(t("studio.mine")).pads([0.0, 16.0, 0.0, 0.0])) }
    for l in work {
        let b = app.books.book(&l.book).unwrap();
        let under = format!("{} · {}", t(&l.lang), tf("studio.progress", &[("n", number(l.done())), ("total", number(b.pages))]));
        let (key, book) = (l.id.clone(), l.book.clone());
        kids.push(item(app, &l.id, Some(&b), b.name(&app.state.home.clone()), under, "next", move |a| { let k = key.clone(); a.get_book(&book, act(move |a| open(a, &k))) }));
    }
    let fresh: Vec<Offer> = app.offers.iter().filter(|o| app.books.layers.iter().all(|l| l.id != o.id)).cloned().collect();
    if !fresh.is_empty() { kids.push(app.head(t("studio.shared")).pads([0.0, 16.0, 0.0, 0.0])) }
    for o in fresh {
        let b = app.books.book(&o.book);
        let under = format!("{} · {} · {}", t(&o.lang), o.by, size_text(o.size));
        let name = b.as_ref().map_or(o.book.clone(), |b| b.name(&app.state.home).to_string());
        let offer = o.clone();
        kids.push(item(app, &o.id, b.as_ref(), &name, under, "download", move |a| {
            let (from, o, to) = (a.source(), offer.clone(), a.books.dir.join("offer.aangan"));
            a.jobs.run(move || { from.download(&[o.file], o.size, &o.sha256, &to, &mut |_| {})?; let d = fs::read(&to); let _ = fs::remove_file(&to); d.map_err(|_| crate::net::Broken::File) }, |a, r| match r { Ok(d) => a.open_data(d), Err(e) => a.say(e.text()) });
        }));
    }
    page(app, id("studio"), 1e5, 20.0, kids)
}
fn item(app: &mut App, key: &str, b: Option<&Arc<Book>>, name: &str, under: String, mark: &'static str, f: impl Fn(&mut App) + 'static) -> El {
    let p = app.p;
    let mut kids = vec![];
    if let Some(b) = b { kids.push(library::cover(app, b, 14.0).size(88.0, 66.0)) }
    kids.push(col(0.0, vec![app.name(name).lines(2), app.small(under)]).grow());
    kids.push(icon(mark, p.ink, 24.0));
    row(16.0, kids).full().pad(0.0, 4.0).named(name).on(&mut app.ui, id(("item", key)), f)
}
fn back_title(app: &mut App, s: String) -> El { let b = app.round(id("back"), "back", t("back"), 44.0, None, |a| a.back()); let h = app.title(s).grow(); row(8.0, vec![b, h]).full() }

pub fn pick(app: &mut App) -> El {
    let mut books: Vec<_> = app.books.all().cloned().collect();
    books.sort_by_key(|b| !app.books.is_here(&b.id));
    // On a wide window the tabs are not beside this list, so there is more room
    let kids = vec![back_title(app, t("studio.new")), library::shelf(app, "pick", &books, |a, i| { let k = i.to_string(); a.get_book(i, act(move |a| { let b = Begin::new(a, &k, None); a.go(View::Begin(Box::new(b))) })) })];
    page(app, id("pick"), 1e5, 26.0, kids)
}

pub struct Begin { book: String, lang: String, consent: bool }
impl Begin { pub fn new(app: &App, book: &str, lang: Option<&str>) -> Begin { let has = app.books.book(book).map(|b| b.langs.clone()).unwrap_or_default(); Begin { book: book.into(), lang: lang.map_or_else(|| LANGS.iter().find(|l| !has.iter().any(|h| h == *l)).unwrap_or(&LANGS[0]).to_string(), String::from), consent: false } } }

pub fn begin(app: &mut App, b: &mut Begin, serial: u64) -> El {
    let Some(info) = app.books.book(&b.book) else { return space(0.0, 0.0) };
    let (who, other) = (id((serial, "who")), id((serial, "other")));
    let mut kids = vec![back_title(app, info.name(&app.state.home.clone()).into())];
    let mut langs: Vec<(String, String)> = LANGS.iter().map(|l| (l.to_string(), t(l))).collect();
    langs.push(("other".into(), t("studio.other")));
    let l = app.name(t("studio.language"));
    let c = app.chip_flow(id("langs"), langs, &b.lang, |a, v| if let View::Begin(b) = a.view() { b.lang = v });
    kids.push(col(8.0, vec![l, c]));
    if b.lang == "other" { kids.push(app.field(other, Some(t("studio.langname")), "", false, BODY, |_, _| {})) }
    kids.push(app.field(who, Some(t("studio.speaker")), "", false, BODY, |_, _| {}));
    kids.push(app.check(id("consent"), b.consent, t("studio.consent"), |a| if let View::Begin(b) = a.view() { b.consent = !b.consent }));
    let typed = |app: &App, n: Id, most: usize| app.ui.edits.get(&n).map_or(String::new(), |e| e.text.trim().chars().take(most).collect());
    let ready = b.consent && !typed(app, who, 60).is_empty() && (b.lang != "other" || !typed(app, other, 40).is_empty());
    let (book, lang) = (b.book.clone(), b.lang.clone());
    kids.push(app.button(id("begin layer"), t("studio.begin"), Btn::Gold, None, move |a| {
        let layer = Layer { id: format!("l{}{}", base36(now()), base36(1296 + u64::from(std::process::id()) * 7919 % 45360)), book: book.clone(), lang: if lang == "other" { typed(a, other, 40) } else { lang.clone() }, by: typed(a, who, 60), made: today(), pages: Default::default() };
        a.books.save_layer(&layer);
        a.back();
        open(a, &layer.id);
    }).when(ready));
    page(app, id((serial, "begin")), 760.0, 24.0, kids)
}
fn today() -> String {
    // Days since 1970 to a date, after Howard Hinnant's civil_from_days
    let z = (now() / 86_400_000) as i64 + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + i64::from(m <= 2))
}

/// What Roman typing knows about one field.
#[derive(Default)] pub struct Roman { on: bool, choices: Vec<String> }

fn roman_of(app: &mut App) -> Option<&mut Roman> { match app.view() { View::Edit(e) => Some(&mut e.roman), View::Photo(p) => Some(&mut p.roman), _ => None } }
/// The Roman letters before a place, and where they start.
fn tail(s: &str) -> (usize, &str) { let n = s.trim_end_matches(|c: char| c.is_ascii_alphabetic() || c == '\'').len(); (n, &s[n..]) }

/// Turns Roman letters into Devanagari as each word ends.
fn typed(app: &mut App, name: Id, then: fn(&mut App, &str)) {
    let Some(e) = app.ui.edits.get(&name) else { return };
    let (whole, head) = (e.text.clone(), e.text[..e.caret].to_string());
    then(app, &whole);
    let (serial, jobs) = (app.serial(), app.jobs.clone());
    let Some(r) = roman_of(app) else { return };
    if !r.on { return }
    let end = head.trim_end_matches(|c: char| c.is_whitespace() || ".,!?।".contains(c));
    let (from, word) = tail(end);
    if word.is_empty() { r.choices.clear(); return }
    let word = word.to_string();
    if end.len() < head.len() {
        r.choices.clear();
        app.tools.run("keys", move |m| if let Ok(Ok(now)) = m.as_ref().map(|m| m.convert(&word)) { jobs.done(move |a| if a.serial() == serial { put(a, name, from, &word, &now, then) }) });
    } else {
        app.tools.run("keys", move |m| if let Ok(Ok(list)) = m.as_ref().map(|m| m.choices(&word)) { jobs.done(move |a| if a.serial() == serial && a.ui.edits.get(&name).is_some_and(|e| e.text == whole) { if let Some(r) = roman_of(a) { r.choices = list } }) });
    }
}
fn put(app: &mut App, name: Id, from: usize, was: &str, to: &str, then: fn(&mut App, &str)) {
    let Some(e) = app.ui.edits.get_mut(&name) else { return };
    if e.replace(from, was, to) { let s = e.text.clone(); then(app, &s) }
    if let Some(r) = roman_of(app) { r.choices.clear() }
}
/// A text box that can turn Roman letters into Devanagari.
fn writing(app: &mut App, name: Id, first: &str, label: String, roman: &Roman, then: fn(&mut App, &str)) -> El {
    let p = app.p;
    let f = app.field(name, Some(label), first, true, BODY.at(20.0, 1.6), move |a, _| typed(a, name, then));
    let list = roman.choices.iter().enumerate().map(|(i, w)| { let word = w.clone(); stack(vec![text(w.clone(), BODY, p.translit.ink)]).mid().least(0.0, 44.0).pad(14.0, 8.0).fill(p.translit.fill, 12.0).on(&mut app.ui, id(("choice", i)), move |a| { let Some(e) = a.ui.edits.get(&name) else { return }; let (from, was) = tail(&e.text[..e.caret]); let was = was.to_string(); put(a, name, from, &was, &format!("{word} "), then); a.ui.focus = Some(name) }) }).collect();
    let on = roman.on;
    let toggle = app.chosen(id("roman"), on, (p.translit.fill, p.translit.ink, p.surface2), move |a| a.need("keys", move |a| { a.tools.run("keys", |_| {}); if let Some(r) = roman_of(a) { r.on = !r.on; r.choices.clear() } a.ui.focus = Some(name) }), |ink| text(t("studio.roman"), LABEL, ink)).pad(16.0, 0.0).least(0.0, 44.0);
    col(8.0, vec![f, row(10.0, vec![flow(6.0, 6.0, list).grow(), toggle]).align(Side::Start).full()]).full()
}

pub struct Editor { pub layer: Layer, info: Arc<Book>, book: Arc<OpenBook>, pub page: usize, changed: Option<f64>, mic: Option<Mic>, playing: Option<Playing>, roman: Roman }
impl Editor { pub fn quiet(&mut self) { if let Some(m) = &self.mic { m.stop() } self.playing = None } }
fn me(app: &mut App) -> Option<&mut Editor> { if let View::Edit(e) = app.view() { Some(e) } else { None } }

pub fn open(app: &mut App, key: &str) {
    let Some(layer) = app.books.layers.iter().find(|l| l.id == key).cloned() else { return };
    let (Some(info), Some(book)) = (app.books.book(&layer.book), app.books.open(&layer.book)) else { return app.say(t("error.file")) };
    app.go(View::Edit(Box::new(Editor { layer, info, book: Arc::new(book), page: 0, changed: None, mic: None, playing: None, roman: Roman::default() })));
}
/// Any change makes a page a draft again.
fn change(app: &mut App, f: impl FnOnce(&mut Work)) { let now = app.ui.now; if let Some(e) = me(app) { let w = e.layer.pages.entry(e.page).or_default(); f(w); w.checked = false; w.checked_by.clear(); e.changed = Some(now) } }
pub fn flush(app: &mut App) { if let Some(e) = me(app) { if e.changed.take().is_some() { let l = e.layer.clone(); app.books.save_layer(&l) } } }
pub fn tick(app: &mut App) {
    let now = app.ui.now;
    let Some(e) = me(app) else { return };
    let due = e.changed.is_some_and(|c| now - c > 500.0);
    if e.playing.as_ref().is_some_and(|p| p.at().is_none()) { e.playing = None }
    if e.changed.is_some() || e.mic.is_some() || e.playing.is_some() { app.ui.live = true }
    if due { flush(app) }
}
fn turn(app: &mut App, by: i32) { flush(app); let Some(e) = me(app) else { return }; let to = e.page as i32 + by; if to >= 0 && (to as usize) < e.book.pages.len() { e.quiet(); e.page = to as usize; e.roman.choices.clear(); app.ui.focus = None } }

pub fn record(app: &mut App) {
    let Some(e) = me(app) else { return };
    if let Some(m) = &e.mic { return m.stop() }
    e.playing = None;
    let mic = Mic::default();
    e.mic = Some(mic.clone());
    let (at, key) = (e.page, e.layer.id.clone());
    app.jobs.run(move || sound::record(&mic, false, 60), move |a, wave| {
        let here = me(a).filter(|e| e.layer.id == key).map(|e| { e.mic = None; e.page });
        let Some(wave) = wave else { return a.say(t("mic.denied")) };
        if wave.len() > 4000 && here == Some(at) && a.books.save_sound(&key, at, &sound::to_wav(&wave)).is_ok() { change(a, |w| w.audio = true); flush(a) }
    });
}

pub fn edit(app: &mut App, e: &mut Editor, serial: u64) -> El {
    let p = app.p;
    let g = app.ui.gutter();
    let (n, total) = (e.page, e.book.pages.len());
    let lang = t(&e.layer.lang);
    let title = e.info.name(&app.state.home).to_string();
    let file = format!("{}-{}.aangan", title.split(|c: char| c.is_whitespace() || "\\/:*?\"<>|".contains(c)).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("-"), e.layer.lang);
    let mut actions = vec![app.round(id("share"), "share", t("studio.save"), 44.0, None, move |a| { flush(a); let Some(l) = me(a).map(|e| e.layer.clone()) else { return }; let sh = a.shell.clone(); if let Some(to) = sh.save_as(&file) { let ok = fs::write(to, a.books.share(&l)).is_ok(); a.say(t(if ok { "done" } else { "error.file" })) } })];
    if !app.state.server.is_empty() { actions.push(app.round(id("send"), "send", t("studio.send"), 44.0, None, |a| { flush(a); let Some(l) = me(a).map(|e| e.layer.clone()) else { return }; let (from, data) = (a.source(), a.books.share(&l)); a.jobs.run(move || from.send("api/layers", &data).is_ok(), |a, ok| a.say(t(if ok { "studio.sent" } else { "set.server.bad" }))) })) }
    let key = e.layer.id.clone();
    actions.push(app.round(id("trash"), "trash", t("studio.delete"), 44.0, None, move |a| a.open(Sheet::Delete(key.clone()))));
    let count = if app.ui.wide() { tf("reader.page", &[("n", number(n + 1)), ("total", number(total))]) } else { String::new() };
    let head = reader::header(app, format!("{title} · {lang}"), count, Some(e.layer.done() as f32 / total as f32), actions);

    let mut desk = vec![];
    let given = &e.book.pages[n].text;
    for (l, s) in given { if *l != e.layer.lang { desk.push(col(0.0, vec![text(t(l), COMPACT, p.third), app.body(s.clone())])) } }
    let work = e.layer.pages.get(&n).cloned().unwrap_or_default();
    if let Some(s) = given.get(&e.layer.lang) { desk.push(col(0.0, vec![text(lang.clone(), COMPACT, p.third), text(s.clone(), BODY.at(20.0, 1.6), p.ink)])) }
    else { let label = tf("studio.write", &[("lang", lang)]); let l = app.fine(label.clone()); let w = writing(app, id((serial, "page", n)), &work.text, label, &e.roman, |a, s| { let s = s.trim().to_string(); change(a, |w| w.text = s) }); desk.push(col(6.0, vec![l, w]).full()) }
    if !work.text.is_empty() || work.audio {
        let mut kids = vec![text(if work.checked { tf("studio.checked", &[("name", work.checked_by.clone())]) } else { t("studio.draft") }, SMALL, if work.checked { p.translit.ink } else { p.third })];
        if !work.checked { kids.push(app.button(id("check"), t("studio.check"), Btn::Plain, Some("check"), |a| a.open(Sheet::Check))) }
        desk.push(flow(12.0, 8.0, kids));
    }
    let across = app.ui.w > app.ui.h && app.ui.wide();
    let pic = picture(page_pic(&e.book, n, false)).fill(p.surface, 22.0);
    let body = if across { let mut d = scroll(id((serial, "desk", n)), col(18.0, desk).full().pad(6.0, 6.0)); d.tall = true; row(24.0, vec![pic.tall().grow(), d.grow()]).align(Side::Start).full().pad(g, 14.0) }
    else { desk.insert(0, pic.high((app.ui.h * 0.28).round())); let mut d = scroll(id((serial, "desk", n)), col(18.0, desk).full().pad(g, 14.0)); d.tall = true; d };
    let back = if n > 0 { app.round(id("turn back"), "back", t("back"), 56.0, Some(Btn::Plain), |a| turn(a, -1)) } else { space(56.0, 56.0) };
    let mut mid = vec![app.mic_button(id("record"), t(if e.mic.is_some() { "studio.stop" } else if work.audio { "studio.rerecord" } else { "studio.record" }), e.mic.is_some(), e.mic.as_ref().map_or(0.0, Mic::loud), record)];
    if work.audio && e.mic.is_none() { let on = e.playing.is_some(); mid.push(app.round(id("play"), if on { "stop" } else { "play" }, t(if on { "studio.stop" } else { "studio.play" }), 48.0, Some(Btn::Plain), move |a| { let Some(e) = me(a) else { return }; if e.playing.take().is_some() { return } let (l, n) = (e.layer.id.clone(), e.page); let s = a.books.read_sound(&l, n).as_deref().and_then(sound::from_wav); if let (Some((pcm, rate)), Some(e)) = (s, me(a)) { e.playing = Some(sound::play(pcm, rate)) } })) }
    let next = if n + 1 < total { app.round(id("turn"), "next", t("next"), 56.0, Some(Btn::Plain), |a| turn(a, 1)) } else { space(56.0, 56.0) };
    col(0.0, vec![head, body.grow(), row(0.0, vec![back, row(8.0, mid), next]).justify(Side::Between).full().pad(g, 10.0)]).full().tall()
}

pub fn delete(app: &mut App, key: &str) -> (String, Vec<El>) {
    let what = app.books.layers.iter().find(|l| l.id == key).cloned().and_then(|l| Some(format!("{} · {}", app.books.book(&l.book)?.name(&app.state.home), t(&l.lang)))).unwrap_or_default();
    let k = key.to_string();
    let lead = app.lead(what);
    let yes = app.button(id("delete"), t("studio.delete"), Btn::Danger, None, move |a| { if let Some(e) = me(a) { e.changed = None } a.close(); a.back(); a.books.remove_layer(&k) });
    let no = app.button(id("cancel"), t("cancel"), Btn::Plain, None, |a| a.close());
    (t("studio.delete"), vec![lead, row(10.0, vec![yes, no])])
}
/// Someone other than the writer says that a page is right.
pub fn check(app: &mut App) -> (String, Vec<El>) {
    let name = id("checker");
    let f = app.field(name, Some(t("studio.checker")), "", false, BODY, |_, _| {});
    let ready = app.ui.edits.get(&name).is_some_and(|e| !e.text.trim().is_empty());
    let b = app.button(id("checked"), t("save"), Btn::Gold, None, move |a| {
        let who = a.ui.edits.get(&name).map_or(String::new(), |e| e.text.trim().chars().take(60).collect());
        let now = a.ui.now;
        let Some(e) = me(a) else { return };
        if who.to_lowercase() == e.layer.by.to_lowercase() { return a.say(t("studio.same")) }
        let w = e.layer.pages.entry(e.page).or_default();
        w.checked = true; w.checked_by = who; e.changed = Some(now);
        flush(a); a.close();
    }).when(ready);
    (t("studio.check"), vec![f, b])
}

#[derive(Default)] pub struct Photo { shape: Option<(usize, usize)>, jpeg: Arc<Vec<u8>>, serial: u64, pub lines: Option<Vec<PrintLine>>, words: String, title: String, roman: Roman }
fn shot(app: &mut App) -> Option<&mut Photo> { if let View::Photo(p) = app.view() { Some(p) } else { None } }

fn choose(app: &mut App) { let sh = app.shell.clone(); if let Some(f) = sh.pick(true) { read(app, f) } }
/// A photo of a textbook page becomes a lesson that a teacher can then write in the home language.
pub fn read(app: &mut App, file: PathBuf) {
    app.need("eye", move |a| {
        let (serial, file) = (a.serial(), file.clone());
        a.jobs.run(move || fs::read(file).ok().and_then(|d| image::decode(&d)).map(|r| image::smaller(r, 1800)).map(|r| (image::jpeg(&r), r)), move |a, r: Option<(Vec<u8>, Raw)>| {
            if a.serial() != serial { return }
            let Some((jpeg, r)) = r else { return a.say(t("studio.photo.none")) };
            let Some(x) = shot(a) else { return };
            x.shape = Some((r.w, r.h)); x.jpeg = Arc::new(jpeg); x.serial += 1; x.lines = None;
            let jobs = a.jobs.clone();
            a.tools.run("eye", move |m| { let got = m.as_ref().map_err(Clone::clone).and_then(|m| m.read(&r.rgba, r.w, r.h)).unwrap_or_default(); jobs.done(move |a| if a.serial() == serial { if let Some(x) = shot(a) { x.title = got.first().map_or(String::new(), |l| l.text.chars().take(80).collect()); x.words = got.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n"); x.lines = Some(got) } }) });
        });
    });
}

pub fn photo(app: &mut App, x: &mut Photo, serial: u64) -> El {
    let p = app.p;
    let mut kids = vec![back_title(app, t("studio.photo"))];
    if let Some((w, h)) = x.shape {
        let room = (app.ui.w - 2.0 * app.ui.gutter()).min(760.0);
        let k = (room / w as f32).min(app.ui.h * 0.8 / h as f32);
        let (jpeg, lines) = (x.jpeg.clone(), x.lines.clone());
        let pic = Pic { key: format!("photo/{serial}/{}", x.serial), read: Arc::new(move || Some(jpeg.to_vec())), crop: true, part: 1.0 };
        let t0 = app.ui.since(id((serial, "sweep")));
        if lines.is_none() { app.ui.live = true }
        let v = (t0 / 1800.0) % 2.0;
        let sweep = ease(if v < 1.0 { v } else { 2.0 - v } as f32);
        kids.push(draw(move |d, r| {
            d.image(&pic, r, 22.0);
            match &lines { None => d.clipped(r, |d| d.fill(Rect::new(r.x, r.y + (r.h - 4.0) * sweep, r.w, 4.0), 0.0, p.accent)), Some(l) => for m in l { d.bar(Rect::new(r.x + m.at[0] * r.w, r.y + m.at[1] * r.h, m.at[2] * r.w, m.at[3] * r.h), 4.0, SCHOOL.fade(0.3)) } }
        }).size((w as f32 * k).round(), (h as f32 * k).round()));
        if x.lines.is_none() { kids.push(app.lead(t("studio.photo.reading"))) }
    }
    if x.shape.is_none() || x.lines.as_ref().is_some_and(Vec::is_empty) {
        kids.push(app.lead(t(if x.shape.is_none() { "tool.eye.text" } else { "studio.photo.none" })));
        kids.push(app.button(id("choose"), t("studio.photo.pick"), Btn::Gold, Some("camera"), choose));
    } else if x.lines.is_some() {
        kids.push(app.field(id((serial, "title", x.serial)), Some(t("studio.photo.title")), &x.title, false, BODY, |a, s| if let Some(x) = shot(a) { x.title = s }));
        kids.push(writing(app, id((serial, "words", x.serial)), &x.words, t("studio.photo"), &x.roman, |a, s| { let s = s.to_string(); if let Some(x) = shot(a) { x.words = s } }));
        kids.push(app.button(id("make"), t("studio.photo.save"), Btn::Gold, None, |a| {
            let Some(x) = shot(a) else { return };
            let title: String = x.title.trim().chars().take(80).collect();
            let (title, jpeg, words, (w, h)) = (if title.is_empty() { t("studio.photo") } else { title }, x.jpeg.to_vec(), x.words.clone(), x.shape.unwrap_or((0, 0)));
            match a.books.add_own(&title, jpeg, w, h, &words) { Ok(k) => { let b = Begin::new(a, &k, None); a.swap(View::Begin(Box::new(b))) } Err(_) => a.say(t("error.file")) }
        }));
    }
    page(app, id((serial, "photo")), 760.0, 22.0, kids)
}
