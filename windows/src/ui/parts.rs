//! Larger parts that several screens share: asking for a tool, the writing box, the card of a word.
use super::{canvas::*, kit::*, text::*, *};
use crate::{app::*, docs::Word, screens::{read, teacher::ask_habre}, sound::{self, Mic}, store::*, task::*, tools::{self, ask, lang_of, list, Speech, Tool}, translate, work};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, future::Future};

impl App {
    pub fn go_on(&mut self, f: impl Future<Output = ()> + 'static) -> Task { self.tasks.start(f) }
    pub fn dots(&mut self, name: Id, count: usize, at: usize, done: &[Color]) -> El {
        let p = self.p;
        row(if self.ui.w < 360.0 { 6.0 } else { 8.0 }, (0..count).map(|i| { let v = self.ui.anim(id((name, i)), if i == at { 28.0 } else if i < done.len() { 14.0 } else { 8.0 }, 350.0); space(v, 8.0).fill(if i == at { p.ink } else { done.get(i).copied().unwrap_or(p.surface3) }, 4.0) }).collect())
    }
    /// A gold line that runs along the foot while something is being opened.
    pub fn busy(&mut self, e: El, on: bool) -> El {
        if !on { return e }
        self.ui.live = true;
        let at = ease(((self.ui.now % 1200.0) / 1200.0) as f32) * 2.0 - 1.0;
        let (radius, full, grow, min) = (e.radius[0], e.full, e.grow, (e.min_w, e.min_h));
        let mut o = stack(vec![e, stack(vec![draw(move |d, r| d.clipped(r, |d| d.fill(Rect::new(r.x + r.w * at, r.b() - 4.0, r.w, 4.0), 0.0, SCHOOL))).full().tall()]).full().tall()]).round(radius).clip();
        o.kind = Kind::Over; o.full = full; o.grow = grow; (o.min_w, o.min_h) = min;
        o
    }
    /// A button that stays pressed.
    pub fn toggle(&mut self, name: Id, label: String, on: bool, f: impl Fn(&mut App) + 'static) -> El {
        let p = self.p;
        stack(vec![text(label, LABEL, if on { p.ground } else { p.ink })]).mid().least(0.0, 44.0).pad(18.0, 8.0).fill(if on { p.ink } else { p.surface2 }, 22.0).on(&mut self.ui, name, f)
    }
    pub fn credit(&mut self, tool: &Tool) -> El { let url = tool.link.clone(); let c = self.p.third; self.link(id(("credit", &tool.id)), tool.credit.clone(), COMPACT, c, move |a| a.shell.clone().open_link(&url)) }
    /// The words on the button that downloads a tool, and how much of it came.
    pub fn getting(&self, tool: &Tool) -> (String, Option<f32>) { match self.works.find("download", &tool.id) { Some(w) => (tf("downloading", &[("p", number((w.done.get() * 100.0) as i64))]), Some(w.done.get())), None => (tf("tool.get", &[("size", size_text(tool.size))]), None) } }
}

impl App {
    /// What Habre found on the internet, for the reader to choose from: in a written answer, or on a sheet in a call.
    pub fn found_rows(&mut self, all: &[Value], opened: impl Fn(&mut App) + Clone + 'static) -> El {
        let p = self.p;
        let s = |x: &Value, k: &str| x[k].as_str().unwrap_or("").to_string();
        let rows = all.iter().take(8).map(|x| {
            let (title, address) = (s(x, "title"), s(x, "address"));
            let about = if x["paper"].is_string() { [s(x, "paper"), s(x, "time").chars().skip(5).collect()].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ") } else { s(x, "about").chars().take(60).collect() };
            let mut l = vec![text(title.clone(), NAME, p.ink)];
            if !about.is_empty() { l.push(text(about, COMPACT, p.second)) }
            let name = id(("found", &address));
            let (mark, open) = (address.clone(), opened.clone());
            let e = row(14.0, vec![icon("link", p.third, 24.0), col(2.0, l).grow()]).full().least(0.0, 60.0).pad(16.0, 10.0).fill(p.surface, 16.0).named(title).on(&mut self.ui, name, move |a| { a.opening_of = mark.clone(); let (at, open) = (mark.clone(), open.clone()); a.go_on(async move { let d = crate::screens::pages::opening(crate::bring::link(&at)).await; on(|a| { a.opening_of.clear(); if d.is_some() { open(a) } }) }); });
            let on = self.opening && self.opening_of == address;
            self.busy(e, on)
        }).collect();
        col(6.0, rows).full().most(608.0)
    }
    pub fn hide_found(&mut self) { let n = std::mem::take(&mut self.teacher.offer); self.close_only(n) }
    pub fn show_found(&mut self, all: Vec<Value>) {
        self.show(t("found.title"), |_| {}, move |a| vec![a.found_rows(&all, |a| a.hide_found())]);
        self.teacher.offer = self.sheet();
    }
}

/// Asks before a tool is downloaded, wherever it is first needed. True when it is here, or was downloaded just now. With
/// `patient` it also waits for a download that goes on after the card was closed.
pub async fn need(key: &str, patient: bool) -> bool {
    if on(|a| a.tools.has(key)) { return true }
    let (tell, told) = once::<()>();
    let k = key.to_string();
    on(|a| a.show(t(&format!("tool.{key}")), move |_| tell.tell(()), move |a| {
        let Some(tool) = a.tools.tool(&k).cloned() else { return vec![] };
        let mut kids = vec![a.lead(t(&format!("tool.{k}.text")))];
        let (label, part) = a.getting(&tool);
        if let Some(v) = part { kids.push(a.meter(id("tool part"), v, 6.0, 3.0)) }
        let me = k.clone();
        kids.push(a.button(id("tool get"), label, Btn::Gold, Some("download"), move |a| { let (me, card) = (me.clone(), a.sheet()); a.go_on(async move { if work::download(&me).await { on(|a| a.close_only(card)) } }); }).when(part.is_none()));
        kids.push(a.credit(&tool));
        kids
    }));
    told.await;
    on(|a| a.tools.has(key)) || patient && on(|a| a.works.find("download", key).is_some()) && work::download(key).await
}

/// Asks once before the first translation, because the text goes to a service on the internet.
pub async fn can_translate(from: &str, _patient: bool) -> bool {
    if on(|a| translate::way(a, from)).is_some() { return true }
    let (tell, told) = once::<()>();
    on(|a| a.show(t("tr.title"), move |_| tell.tell(()), |a| vec![a.lead(t("tr.ask")), flow(10.0, 8.0, vec![
        a.button(id("tr yes"), t("tr.yes"), Btn::Gold, Some("translate"), |a| { a.state.online = true; a.state.save(); a.close() }), a.button(id("tr no"), t("tr.no"), Btn::Plain, None, |a| a.close())])]));
    told.await;
    on(|a| a.state.online)
}

/// Plays a sound and tells which word is being said.
pub async fn play(s: Speech, word: &dyn Fn(usize)) {
    let p = sound::play(s.pcm, 24000);
    let mut last = usize::MAX;
    while let Some(at) = p.at() { let n = s.marks.iter().filter(|m| i64::from(**m) <= at).count().saturating_sub(1); if n != last { last = n; word(n) } sleep(16.0).await }
}
/// Says a word or a line, after asking for the voice when it is not here yet.
pub async fn say_it(s: &str) { let v = on(tools::active_voice); if !need(v, false).await { return } let l = lang_of(s).await; if let Ok(s) = tools::say(s, &l, 1.0).await { play(s, &|_| {}).await } }

/// The box in which text is written: Nepali with Roman letters, or by voice.
#[derive(Default)] pub struct Writing { roman: Cell<bool>, choices: RefCell<Vec<String>>, /** where words that are being turned into Nepali begin */ waiting: RefCell<Vec<Rc<Cell<usize>>>>, mic: RefCell<Option<Mic>>, busy: Cell<bool>, turn: Cell<u64> }
impl Drop for Writing { fn drop(&mut self) { if let Some(m) = &*self.mic.borrow() { m.stop() } } }
#[derive(Default)] pub struct Box1 { pub first: String, pub line: bool, pub low: bool, pub full: bool, pub before: Vec<El>, pub after: Vec<El>, pub enter: Option<Act> }

fn letters(c: char) -> bool { c.is_ascii_alphabetic() || c == '\'' }
/// The Roman word that is being typed: where it begins.
fn tail(s: &str) -> Option<usize> { let n = s.trim_end_matches(letters).len(); (n < s.len()).then_some(n) }
/// The Roman word that was just ended.
fn ended(s: &str) -> Option<(usize, String)> { let w = s.trim_end_matches(|c: char| c.is_whitespace() || ".,!?।".contains(c)); if w.len() == s.len() { return None } tail(w).map(|n| (n, w[n..].into())) }

type Told1 = Rc<dyn Fn(&mut App, String)>;
fn put(a: &mut App, name: Id, w: &Writing, from: usize, was: &str, now: &str, f: &Told1) {
    let Some(e) = a.ui.edits.get_mut(&name) else { return };
    if !e.replace(from, was, now) { return }
    for x in w.waiting.borrow().iter() { if x.get() > from { x.set(x.get() + now.len() - was.len()) } }
    let s = e.text.clone();
    a.ui.live = true;
    f(a, s);
}
fn typed(a: &mut App, name: Id, s: String, f: &Told1) {
    f(a, s.clone());
    let Some(w) = a.writings.get(&name).cloned().filter(|w| w.roman.get()) else { return };
    let head = s[..a.ui.edits[&name].caret].to_string();
    let f = f.clone();
    w.turn.set(w.turn.get() + 1);
    let turn = w.turn.get();
    if let Some((at, word)) = ended(&head) {
        w.choices.borrow_mut().clear();
        let at = Rc::new(Cell::new(at));
        w.waiting.borrow_mut().push(at.clone());
        a.go_on(async move { let r = tools::convert(word.clone()).await; w.waiting.borrow_mut().retain(|x| !Rc::ptr_eq(x, &at)); if let Ok(now) = r { on(|a| put(a, name, &w, at.get(), &word, &now, &f)) } });
    } else if let Some(n) = tail(&head) {
        let word = head[n..].to_string();
        a.go_on(async move { let r = tools::choices(word).await.unwrap_or_default(); if w.turn.get() == turn { *w.choices.borrow_mut() = r; on(|a| a.ui.live = true) } });
    } else { w.choices.borrow_mut().clear() }
}
fn dictate(a: &mut App, name: Id, w: &Rc<Writing>, line: bool, f: Told1) {
    if let Some(m) = &*w.mic.borrow() { return m.stop() }
    let w = w.clone();
    a.go_on(async move {
        if !need("ear", false).await { return }
        let mic = Mic::default();
        *w.mic.borrow_mut() = Some(mic.clone());
        on(|a| a.ui.live = true);
        let wave = away(move || sound::record(&mic, true, 20)).await;
        *w.mic.borrow_mut() = None;
        let Some(wave) = wave else { return on(|a| a.say(t("mic.denied"))) };
        if wave.len() < 5000 { return }
        w.busy.set(true);
        let r = tools::follow(wave, String::new()).await;
        w.busy.set(false);
        let s = r.map(|h| h.text).unwrap_or_default();
        on(|a| {
            if s.is_empty() { return a.say(t("ear.none")) }
            let Some(e) = a.ui.edits.get_mut(&name) else { return };
            if line { *e = Edit::of(&s) } else { let gap = if e.text[..e.caret].chars().next_back().is_some_and(|c| !c.is_whitespace()) { " " } else { "" }; e.put(&format!("{gap}{s} ")) }
            let all = e.text.clone();
            a.ui.live = true;
            f(a, all);
        });
    });
}

impl App {
    pub fn writing(&mut self, name: Id, label: String, b: Box1, f: impl Fn(&mut App, String) + 'static) -> El {
        let p = self.p;
        let f: Told1 = Rc::new(f);
        let w = self.writings.entry(name).or_default().clone();
        let (g, line, low, full) = (f.clone(), b.line, b.low, b.full);
        let field = self.field(name, Field { name: label.clone(), hint: label, first: b.first, multi: !line, bare: low, room: if line { 88.0 } else { 0.0 }, hide: false, style: BODY.at(if line || low { 15.0 } else { 16.0 }, 1.6), least: if full { (self.ui.h - 306.0).max(190.0) } else if low { 44.0 } else if line { 50.0 } else { 112.0 }, most: if full { (self.ui.h - 306.0).max(900.0) } else if low { 160.0 } else { 420.0 }, enter: b.enter }, move |a, s| typed(a, name, s, &g));
        let mut chips = vec![];
        for (i, c) in w.choices.borrow().iter().enumerate() {
            let (w, f, c2) = (w.clone(), f.clone(), c.clone());
            let chip = stack(vec![text(c.clone(), BODY, p.translit.ink)]).mid().least(0.0, 44.0).pad(14.0, 8.0).fill(if i == 0 { p.translit.tide } else { p.translit.fill }, 22.0);
            chips.push(chip.on(&mut self.ui, id((name, "choice", i)), move |a| {
                let e = &a.ui.edits[&name];
                let head = e.text[..e.caret].to_string();
                if let Some(n) = tail(&head) { let now = if line { c2.clone() } else { format!("{c2} ") }; put(a, name, &w, n, &head[n..], &now, &f) }
                w.choices.borrow_mut().clear(); w.turn.set(w.turn.get() + 1); a.ui.focus = Some(name);
            }));
        }
        let me = w.clone();
        let on_ = w.roman.get();
        let (quiet, rest) = (line || low, if line || low { CLEAR } else { p.surface2 });
        let roman = stack(vec![text("अ", NAME.at(18.0, 1.2), if on_ { p.ground } else { p.ink })]).mid().size(44.0, 44.0).fill(if on_ { p.ink } else { rest }, 22.0).named(t("write.roman")).on(&mut self.ui, id((name, "roman")), move |a| {
            let w = me.clone();
            w.choices.borrow_mut().clear();
            if w.roman.get() { w.roman.set(false); a.ui.focus = Some(name); return }
            a.go_on(async move { if need("keys", false).await { w.roman.set(true); on(|a| { a.ui.focus = Some(name); a.ui.live = true }); let _ = tools::convert("a".into()).await; } });
        });
        let loud = w.mic.borrow().as_ref().map(Mic::loud);
        if loud.is_some() { self.ui.live = true }
        let (fill, ink) = if loud.is_some() { (p.voice.ink, p.ground) } else { (if quiet { CLEAR } else { p.voice.fill }, p.voice.ink) };
        let mut m = icon("mic", ink, 24.0);
        m.scale = self.ui.anim(id((name, "loud")), 1.0 + loud.unwrap_or(0.0) * 0.6, 90.0);
        let me = w.clone();
        let mic = stack(vec![m]).mid().size(44.0, 44.0).fill(fill, 22.0).named(t("write.speak")).on(&mut self.ui, id((name, "mic")), move |a| dictate(a, name, &me, line, f.clone())).when(!w.busy.get());
        let chips = (!chips.is_empty()).then(|| flow(6.0, 6.0, chips).full());
        if line {
            let signs = stack(vec![row(0.0, vec![roman, mic])]).align(Side::End).justify(Side::Mid).full().tall().pads([0.0, 0.0, 4.0, 0.0]);
            let mut o = stack(vec![field, signs]).full();
            o.kind = Kind::Over;
            let mut all = vec![o];
            all.extend(chips);
            return col(10.0, all).full();
        }
        if low {
            // A message: its signs stand in the same box, and the microphone gives way to what is written
            let typed = self.ui.edits.get(&name).is_some_and(|e| !e.text.trim().is_empty());
            let mut all = b.before;
            all.push(field.grow()); all.push(roman);
            if !typed || loud.is_some() || b.after.is_empty() { all.push(mic) }
            all.extend(b.after);
            let mut kids: Vec<El> = chips.map(|c| c.pads([6.0, 6.0, 6.0, 4.0])).into_iter().collect();
            kids.push(row(2.0, all).align(Side::End).full());
            return col(0.0, kids).full().pad(4.0, 4.0).fill(p.surface, 26.0);
        }
        let mut foot = b.before;
        foot.push(chips.unwrap_or_else(|| space(0.0, 44.0)).grow());
        foot.push(roman); foot.push(mic);
        foot.extend(b.after);
        let bar = row(8.0, foot).align(Side::Start).full();
        col(8.0, if full { vec![bar, field] } else { vec![field, bar] }).full()
    }
}

/// What the dictionary says about a word: another word, what it means, its part of speech, and whether a computer wrote it.
#[derive(Clone)] pub struct Meaning { pub word: String, pub lang: String, pub means: Vec<String>, pub part: String, pub machine: bool }
pub async fn meanings(rows: &Value) -> Vec<Meaning> {
    let mut out = vec![];
    for o in rows.as_array().into_iter().flatten() { let word = o["word"].as_str().unwrap_or("").to_string(); out.push(Meaning { lang: lang_of(&word).await, word, means: list(&o["means"]), part: o["part"].as_str().unwrap_or("").into(), machine: o["kind"] == "m" }) }
    out
}

#[derive(Default)] struct Found { lang: String, entry: String, rows: Option<Vec<(String, String)>>, line: String, had: bool }
async fn find(card: Rc<RefCell<Found>>, word: String, plain: String) {
    let lang = lang_of(&plain).await;
    card.borrow_mut().lang = lang.clone();
    if !on(|a| a.tools.has("dict")) { return }
    let r = ask("look", json!([word])).await;
    if let Some(entry) = r["word"].as_str() {
        let all = meanings(&r["rows"]).await;
        let machine = |m: &Meaning| if m.machine { t("dict.machine") } else { String::new() };
        let rows = all.iter().take(5).map(|m| if lang == "en" && m.lang == "ne" { (m.word.clone(), machine(m)) } else { (m.means.iter().take(5).cloned().collect::<Vec<_>>().join("; "), [if m.part.is_empty() { String::new() } else { t(&format!("part.{}", m.part)) }, machine(m)].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ")) }).collect();
        let first: Vec<String> = if lang == "en" { all.iter().filter_map(|m| if m.lang == "ne" { Some(m.word.clone()) } else { m.means.first().cloned() }).collect() } else { all.iter().flat_map(|m| m.means.clone()).collect() };
        let mut c = card.borrow_mut();
        c.entry = entry.into(); c.rows = Some(rows); c.line = first.into_iter().take(3).collect::<Vec<_>>().join("; ");
    } else {
        card.borrow_mut().rows = Some(vec![]);
        if on(|a| translate::way(a, &lang)).is_some() { if let Ok(s) = translate::paragraph(&plain, &lang, &|_| {}).await { let mut c = card.borrow_mut(); c.rows = Some(vec![(s.clone(), t("dict.machine"))]); c.line = s } }
    }
    on(|a| a.ui.live = true);
}
/// Where a word stands on a page, so that its card can go on from there.
#[derive(Clone)] pub struct There { pub page: Rc<read::Reading>, pub sentence: usize, pub block: usize }

/// What a tapped word opens: its sound, its meaning, and a way to keep it.
pub fn word_card(app: &mut App, word: String, clean: String, sentence: String, closed: impl FnOnce(&mut App) + 'static, there: Option<There>) {
    let plain = if clean.is_empty() { word.clone() } else { clean };
    let card = Rc::new(RefCell::new(Found { entry: plain.clone(), had: app.tools.has("dict"), ..Found::default() }));
    app.go_on(find(card.clone(), word.clone(), plain.clone()));
    app.show_large(plain.clone(), closed, move |a| {
        let p = a.p;
        let has = a.tools.has("dict");
        if has && !card.borrow().had { card.borrow_mut().had = true; a.go_on(find(card.clone(), word.clone(), plain.clone())); }
        let c = card.borrow();
        let s = plain.clone();
        let hear = stack(vec![icon("speaker", p.voice.ink, 22.0)]).mid().size(46.0, 46.0).fill(p.voice.fill, 23.0).named(t("reader.listen")).on(&mut a.ui, id("card speaker"), move |a| { let s = s.clone(); a.go_on(async move { say_it(&s).await }); });
        let mut kids = vec![];
        let mut acts = vec![hear];
        if !has { acts.push(a.button(id("card dict"), t("dict.get"), Btn::Plain, Some("download"), |a| { a.go_on(async { need("dict", false).await; }); })) }
        if let Some(rows) = &c.rows {
            let mut l = vec![];
            if c.entry.to_lowercase() != plain.to_lowercase() { l.push(text(c.entry.clone(), NAME, p.translit.ink)) }
            if rows.is_empty() { l.push(a.lead(t("dict.none"))) }
            l.extend(rows.iter().map(|(x, under)| { let mut l = vec![text(x.clone(), BODY.at(17.0, 1.5), p.ink)]; if !under.is_empty() { l.push(text(under.clone(), COMPACT, p.second)) } col(0.0, l).full() }));
            kids.push(col(10.0, l).full().pad(20.0, 16.0).fill(p.green.fill, 22.0));
            if !c.line.is_empty() {
                let kept = a.words.has(&c.entry);
                let w = Word { word: c.entry.clone(), means: c.line.clone(), sentence: sentence.clone(), lang: c.lang.clone(), ..Word::default() };
                acts.push(a.toggle(id("card save"), t(if kept { "word.saved" } else { "word.save" }), kept, move |a| if a.words.has(&w.word) { a.words.remove(&w.word) } else { a.words.add(w.clone()) }).least(0.0, 46.0));
            }
        }
        kids.push(flow(8.0, 8.0, acts));
        if let Some(x) = &there {
            let mut l = vec![];
            let (one, two, three) = (x.clone(), x.clone(), x.clone());
            l.push(a.tile("play", t("word.from"), false, move |a| { a.close(); one.page.hear(a, one.sentence, usize::MAX) }));
            l.push(a.tile("mic", t("word.aloud"), false, move |a| { a.close(); two.page.aloud(a, two.sentence) }));
            if a.teacher.offered && !sentence.is_empty() { let q = tf("ask.word", &[("word", plain.clone()), ("sentence", sentence.clone())]); l.push(a.tile("teacher", t("page.ask"), false, move |a| { a.close(); ask_habre(a, q.clone()) })) }
            l.push(a.tile("write", t("page.correct"), false, move |a| { a.close(); three.page.correct(a, three.block) }));
            kids.push(a.tiles(l));
        }
        kids
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_the_roman_word() { assert_eq!(tail("मेरो ghar"), Some("मेरो ".len())); assert_eq!(tail("ghar "), None); assert_eq!(ended("ma ghar "), Some((3, "ghar".into()))); assert_eq!(ended("घर "), None); assert_eq!(ended("ghar"), None) }
}
