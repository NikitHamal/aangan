//! Read a page, hear it, see it in the other language, look up its words, and read it back.
use super::*;
use crate::{app::*, bring, docs::{Doc, Page, Para}, hand, sound::{self, Mic}, store::*, task::*, tools::{self, ask, lang_of, list, Speech}, translate, ui::{canvas::*, kit::*, parts::{can_translate, need, play_from, say_it, word_card, Box1, There}, text::*}};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, collections::HashMap, rc::Rc, sync::Arc};

/// A sentence, and where each of its words begins and ends in the paragraph.
pub struct Sent { pub text: String, pub lang: String, pub words: Vec<String>, at: Vec<(usize, usize)>, block: usize }
struct Block { para: Rc<Para>, text: String, lang: String, sents: std::ops::Range<usize>, head: bool }
#[derive(Clone, Copy, PartialEq)] enum Mark { Now, Paused, PausedSent, Ask, Good, Soft }
#[derive(Clone, Copy, PartialEq)] enum PlayState { Idle, Playing, Paused }
#[derive(Clone, Copy, PartialEq)] enum Stage { Opening, Reading, Need, Failed, Ready }
#[derive(Default)] struct Inside { blocks: Vec<Block>, sents: Vec<Sent> }

async fn blocks(paras: Vec<Rc<Para>>) -> Inside {
    let mut o = Inside::default();
    for (i, para) in paras.into_iter().enumerate() {
        let (mut text, from) = (String::new(), o.sents.len());
        for s in ask("read", json!([para.text])).await.as_array().into_iter().flatten() {
            let words = list(&s["words"]);
            let at = words.iter().map(|w| { if !text.is_empty() { text.push(' ') } let a = text.len(); text.push_str(w); (a, text.len()) }).collect();
            o.sents.push(Sent { text: s["text"].as_str().unwrap_or("").into(), lang: s["lang"].as_str().unwrap_or("ne").into(), words, at, block: i });
        }
        let head = i < 2 && para.text.chars().count() < 34 && !para.text.ends_with(['।', '?', '.']);
        o.blocks.push(Block { text, lang: lang_of(&para.text).await, sents: from..o.sents.len(), head, para });
    }
    o
}
fn bare(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric() || matches!(c, '\u{900}'..='\u{903}' | '\u{93A}'..='\u{94F}' | '\u{951}'..='\u{957}' | '\u{962}' | '\u{963}')).flat_map(char::to_lowercase).collect() }

/// A page: what is on it, what is being heard, and what is being said.
pub struct Reading {
    pub doc: Rc<Doc>, n: Cell<usize>, stage: Cell<Stage>, line: Cell<(usize, usize)>, inside: RefCell<Rc<Inside>>, /** goes up when the picture of this page is there */ seen: Cell<u64>, /** narrow windows show the picture or the text */ photo: Cell<bool>,
    play_state: Cell<PlayState>, cursor: Cell<Option<(usize, usize, usize)>>, bounded: Cell<bool>, remain: Cell<usize>, cached: RefCell<Option<(usize, usize, bool, Speech)>>,
    mic: RefCell<Option<Mic>>, /** sentence, how many words were heard well, of how many */ result: Cell<Option<(usize, i32, usize)>>, /** the paragraph that is being translated */ coming: Cell<Option<usize>>, part: RefCell<String>, /** the paragraph that the teacher points at */ pointed: Cell<Option<usize>>,
    marks: RefCell<HashMap<(usize, usize), Mark>>, work: RefCell<Task>, change: RefCell<Task>, changing: Cell<bool>, sound: RefCell<Task>, aloud: RefCell<Task>,
}

impl Reading {
    pub fn new(doc: Rc<Doc>, n: usize) -> Rc<Reading> { Rc::new(Reading { doc, n: Cell::new(n), stage: Cell::new(Stage::Opening), line: Cell::new((0, 0)), inside: RefCell::default(), seen: Cell::new(0), photo: Cell::new(false), play_state: Cell::new(PlayState::Idle), cursor: Cell::new(None), bounded: Cell::new(false), remain: Cell::new(usize::MAX), cached: RefCell::default(), mic: RefCell::default(), result: Cell::new(None), coming: Cell::new(None), part: RefCell::default(), pointed: Cell::new(None), marks: RefCell::default(), work: RefCell::default(), change: RefCell::default(), changing: Cell::new(false), sound: RefCell::default(), aloud: RefCell::default() }) }
    pub fn n(&self) -> usize { self.n.get() }
    fn page(&self) -> Rc<Page> { self.doc.at(self.n()) }
    fn inside(&self) -> Rc<Inside> { self.inside.borrow().clone() }
    fn hearing(&self) -> bool { self.play_state.get() == PlayState::Playing }
    /// Whether the page is done opening, well or not.
    pub fn settled(&self) -> bool { !matches!(self.stage.get(), Stage::Opening | Stage::Reading) }

    fn pb_json(&self) -> Value {
        let status = match self.play_state.get() { PlayState::Idle => "idle", PlayState::Playing => "playing", PlayState::Paused => "paused" };
        let cursor = match self.cursor.get() {
            Some((p, s, w)) => json!({ "pageIndex": p, "sentenceIndex": s, "wordIndex": w }),
            None => Value::Null,
        };
        json!({ "status": status, "cursor": cursor, "bounded": self.bounded.get() })
    }
    fn apply_pb(&self, v: &Value) {
        let status = match v["status"].as_str() { Some("playing") => PlayState::Playing, Some("paused") => PlayState::Paused, _ => PlayState::Idle };
        self.play_state.set(status);
        self.bounded.set(v["bounded"].as_bool().unwrap_or(false));
        let cursor = v["cursor"].as_object().map(|c| (
            c.get("pageIndex").and_then(Value::as_u64).unwrap_or(0) as usize,
            c.get("sentenceIndex").and_then(Value::as_u64).unwrap_or(0) as usize,
            c.get("wordIndex").and_then(Value::as_u64).unwrap_or(0) as usize,
        ));
        self.cursor.set(cursor);
    }
    async fn step_pb(&self, event: Value) {
        let next = ask("playback", json!([self.pb_json(), event])).await;
        self.apply_pb(&next);
    }

    async fn load_page(self: &Rc<Self>, auto: bool) -> bool {
        self.clean();
        *self.inside.borrow_mut() = Rc::default();
        self.stage.set(Stage::Opening); self.line.set((0, 0));
        self.doc.page.set(self.n()); self.doc.open.set(now());
        let (me, n) = (self.clone(), self.n());
        on(|a| { a.last = Some((me.doc.id.clone(), n)); a.ui.live = true });
        if !me.page().read.get() {
            loop {
                me.stage.set(Stage::Opening);
                let (a, b) = (me.clone(), me.clone());
                match bring::read(&me.doc, n, &|| { a.stage.set(Stage::Reading); a.seen.set(a.seen.get() + 1); on(|a| a.ui.live = true) }, &|x, y| { b.line.set((x, y)); on(|a| a.ui.live = true) }).await {
                    Ok(true) => break,
                    Ok(false) => {
                        if auto { me.stage.set(Stage::Need); on(|a| a.ui.live = true); return false }
                        let k = on(|a| bring::lacks(a, &me.doc)).unwrap_or("eye");
                        if !need(k, false).await { me.stage.set(Stage::Need); on(|a| a.ui.live = true); return false }
                    }
                    Err(_) => { me.stage.set(Stage::Failed); on(|a| a.ui.live = true); return false }
                }
            }
        } else { on(|a| a.docs.save(&me.doc)) }
        me.draw().await;
        true
    }

    pub fn open(self: &Rc<Self>, app: &mut App) {
        self.quiet(app);
        self.change.borrow().cancel(app); self.work.borrow().cancel(app);
        let me = self.clone();
        let task = app.tasks.start(async move { me.load_page(false).await; });
        *self.work.borrow_mut() = task;
    }
    async fn draw(self: &Rc<Self>) { let b = blocks(self.page().paras()).await; *self.inside.borrow_mut() = Rc::new(b); self.stage.set(Stage::Ready); self.seen.set(self.seen.get() + 1); on(|a| { self.translate(a); a.ui.live = true }) }
    pub fn turn(self: &Rc<Self>, app: &mut App, way: i64) { let to = self.n() as i64 + way; if to >= 0 && (to as usize) < self.doc.count() { self.n.set(to as usize); self.open(app) } }

    fn unmark(&self) { self.marks.borrow_mut().retain(|_, m| !matches!(*m, Mark::Now | Mark::Paused | Mark::PausedSent)) }
    fn only(&self, s: usize, w: usize) { self.unmark(); self.marks.borrow_mut().insert((s, w), Mark::Now); on(|a| a.ui.live = true) }
    fn mark_paused(&self, s: usize, w: usize) {
        self.unmark();
        let all = self.inside();
        let Some(sent) = all.sents.get(s) else { return };
        let last = sent.words.len().saturating_sub(1);
        let at = w.min(last);
        let mut marks = self.marks.borrow_mut();
        for k in 0..sent.words.len() { marks.insert((s, k), if k == at { Mark::Paused } else { Mark::PausedSent }); }
    }
    fn clean(&self) { self.marks.borrow_mut().clear(); self.result.set(None); self.pointed.set(None) }
    pub fn stop(&self, app: &mut App) {
        self.play_state.set(PlayState::Idle); self.cursor.set(None); self.bounded.set(false); self.remain.set(usize::MAX);
        *self.cached.borrow_mut() = None;
        self.sound.borrow().cancel(app);
        self.unmark();
        app.ui.live = true;
    }
    pub fn pause(&self, app: &mut App) {
        if self.play_state.get() != PlayState::Playing { return }
        self.play_state.set(PlayState::Paused);
        self.sound.borrow().cancel(app);
        if let Some((p, s, w)) = self.cursor.get() {
            if p == self.n() { self.mark_paused(s, w) } else { self.unmark() }
        } else { self.unmark() }
        app.ui.live = true;
    }
    pub fn toggle(self: &Rc<Self>, app: &mut App) {
        match self.play_state.get() {
            PlayState::Playing => self.pause(app),
            PlayState::Paused => {
                if let Some((p, s, w)) = self.cursor.get() {
                    if p == self.n() {
                        if !self.inside().blocks.is_empty() { self.start(app, s, if self.bounded.get() { self.remain.get() } else { usize::MAX }, w, None) }
                        else if !self.page().read.get() { self.open(app) }
                        return;
                    }
                }
                if !self.inside().blocks.is_empty() { self.hear(app, 0, usize::MAX) }
            }
            PlayState::Idle => if !self.inside().blocks.is_empty() { self.hear(app, 0, usize::MAX) },
        }
    }
    /// Nothing is heard and nobody listens.
    pub fn quiet(&self, app: &mut App) { self.stop(app); self.aloud.borrow().cancel(app) }

    // Hearing. The next sentence is made while this one is heard.
    pub fn hear(self: &Rc<Self>, app: &mut App, from: usize, count: usize) { self.start(app, from, count, 0, None) }
    fn start(self: &Rc<Self>, app: &mut App, from: usize, count: usize, start_word: usize, whole: Option<Tell<bool>>) {
        self.sound.borrow().cancel(app);
        self.pointed.set(None);
        let me = self.clone();
        let is_bounded = count != usize::MAX;
        let task = app.tasks.start(async move {
            if !need("voice", false).await { return }
            me.clean();
            let mut sentence_at = from;
            let mut word_at = start_word;
            me.remain.set(count);
            me.step_pb(json!({ "type": "start", "pageIndex": me.n(), "sentenceIndex": sentence_at, "wordIndex": word_at, "bounded": is_bounded })).await;
            on(|a| a.ui.live = true);
            let x = me.clone();
            let _end = Finally(move || {
                if x.play_state.get() == PlayState::Playing {
                    x.play_state.set(PlayState::Idle); x.cursor.set(None); x.bounded.set(false); x.remain.set(usize::MAX);
                    *x.cached.borrow_mut() = None;
                    x.unmark();
                }
                ending(|a| a.ui.live = true)
            });
            loop {
                let all = me.inside();
                let to = all.sents.len().min(sentence_at.saturating_add(me.remain.get()));
                let slow = on(|a| a.state.slow);
                let cached = me.cached.borrow().clone();
                // Asked for now, waited for later
                let make = |i: usize, reuse: Option<&(usize, usize, bool, Speech)>| -> Option<std::pin::Pin<Box<dyn std::future::Future<Output = Option<Result<Speech, ()>>>>>> {
                    if i >= to { return None }
                    if let Some((cp, cs, cslow, sp)) = reuse {
                        if *cp == me.n() && *cs == i && *cslow == slow {
                            let sp = sp.clone();
                            return Some(Box::pin(async move { Some(Ok(sp)) }));
                        }
                    }
                    let (s, l) = (all.sents[i].text.clone(), all.sents[i].lang.clone());
                    let r = on(|a| { let rate = if a.state.slow { 0.8 } else { 1.0 }; a.tools.call("voice", move |m| m.say(&s, &l, rate)) });
                    Some(Box::pin(async move { r.await.map(|res| res.map_err(|_| ())) }))
                };
                if sentence_at < to {
                    let mut ready = make(sentence_at, cached.as_ref());
                    for i in sentence_at..to {
                        let w0 = if i == sentence_at { word_at } else { 0 };
                        if me.remain.get() != usize::MAX { me.remain.set(to - i) }
                        me.cursor.set(Some((me.n(), i, w0)));
                        let speech = match ready.take() { Some(r) => r.await, None => None };
                        if let Some(Ok(ref s)) = speech { *me.cached.borrow_mut() = Some((me.n(), i, slow, s.clone())) } else { *me.cached.borrow_mut() = None }
                        ready = make(i + 1, None);
                        let last = all.sents[i].words.len().saturating_sub(1);
                        let clamped = w0.min(last);
                        me.only(i, clamped);
                        if let Some(Ok(s)) = speech {
                            play_from(s, clamped, &|w| {
                                let k = w.min(last);
                                me.cursor.set(Some((me.n(), i, k)));
                                me.only(i, k);
                            }).await;
                        }
                    }
                }
                *me.cached.borrow_mut() = None;
                me.step_pb(json!({ "type": "pageEnded", "pageIndex": me.n(), "pageCount": me.doc.count() })).await;
                if me.play_state.get() != PlayState::Playing {
                    if let Some(w) = whole { w.tell(true) }
                    break;
                }
                let next_page = me.cursor.get().map_or(me.n() + 1, |c| c.0);
                me.n.set(next_page);
                on(|a| { me.change.borrow().cancel(a); me.work.borrow().cancel(a); a.ui.live = true });
                let ok = me.load_page(true).await;
                if !ok {
                    me.step_pb(json!({ "type": "ocrBlocked", "pageIndex": me.n() })).await;
                    me.unmark();
                    on(|a| a.ui.live = true);
                    break;
                }
                sentence_at = 0; word_at = 0; me.remain.set(usize::MAX);
            }
        });
        *self.sound.borrow_mut() = task;
    }
    /// Reads a paragraph, or from it to the end. True when nothing stopped it.
    pub async fn hear_paragraph(self: &Rc<Self>, i: usize, only: bool) -> bool {
        let at = self.inside().blocks[i].sents.clone();
        let (tell, told) = once();
        on(|a| self.start(a, at.start, if only { at.len() } else { usize::MAX }, 0, Some(tell)));
        told.await == Some(true)
    }
    /// Marks words of a paragraph, or the whole paragraph. False when the words are not in it.
    pub fn show(&self, app: &mut App, i: usize, words: &str) -> bool {
        self.stop(app); self.clean(); self.photo.set(false);
        let all = self.inside();
        let Some(b) = all.blocks.get(i) else { return false };
        let want: Vec<String> = words.split_whitespace().map(bare).filter(|w| !w.is_empty()).collect();
        let have: Vec<((usize, usize), String)> = b.sents.clone().flat_map(|s| all.sents[s].words.iter().enumerate().map(move |(w, x)| ((s, w), bare(x)))).collect();
        let at = if want.is_empty() { None } else { have.windows(want.len()).position(|w| w.iter().zip(&want).all(|(a, b)| a.1 == *b)) };
        match at { Some(k) => { for x in &have[k..k + want.len()] { self.marks.borrow_mut().insert(x.0, Mark::Now); } true } None => { self.pointed.set(Some(i)); want.is_empty() } }
    }

    // Reading back
    pub fn aloud(self: &Rc<Self>, app: &mut App, at: usize) {
        if self.mic.borrow().is_some() || at >= self.inside().sents.len() { return }
        self.aloud.borrow().cancel(app);
        let me = self.clone();
        let task = app.tasks.start(async move {
            if !need("ear", false).await { return }
            on(|a| me.stop(a)); me.clean();
            let all = me.inside();
            let s = &all.sents[at];
            for w in 0..s.words.len() { me.marks.borrow_mut().insert((at, w), Mark::Ask); }
            let mic = Mic::default();
            *me.mic.borrow_mut() = Some(mic.clone());
            on(|a| a.ui.live = true);
            let x = me.clone();
            let end = Finally(move || { if let Some(m) = x.mic.borrow_mut().take() { m.stop() } ending(|a| a.ui.live = true) });
            let wave = away(move || sound::record(&mic, true, 22)).await;
            drop(end);
            let Some(wave) = wave else { me.clean(); return on(|a| a.say(t("mic.denied"))) };
            let heard = tools::follow(wave, s.words.join(" ").replace('\u{a0}', " ")).await.ok();
            me.marks.borrow_mut().clear();
            let Some(h) = heard.filter(|h| !h.text.is_empty()) else { me.result.set(Some((at, -1, s.words.len()))); return on(|a| a.ui.live = true) };
            let mut k = 0;
            let good: Vec<bool> = s.words.iter().map(|w| { let c = w.split('\u{a0}').count(); let top = (k..k + c).filter_map(|i| h.words.get(i)).max().copied().unwrap_or(0); k += c; top >= 60 }).collect();
            me.result.set(Some((at, good.iter().filter(|g| **g).count() as i32, good.len())));
            for (i, g) in good.into_iter().enumerate() { me.marks.borrow_mut().insert((at, i), if g { Mark::Good } else { Mark::Soft }); on(|a| a.ui.live = true); sleep(60.0).await }
        });
        *self.aloud.borrow_mut() = task;
    }

    pub fn translate(self: &Rc<Self>, app: &mut App) {
        self.change.borrow().cancel(app);
        app.ui.live = true;
        let all = self.inside();
        if !app.state.both || all.blocks.is_empty() { return }
        let (me, p) = (self.clone(), self.page());
        self.changing.set(true);
        let task = app.tasks.start(async move {
            let x = me.clone();
            let _end = Finally(move || { x.coming.set(None); x.changing.set(false); ending(|a| a.ui.live = true) });
            if p.paras().iter().any(|x| x.tr().is_none()) && !can_translate(&lang_of(&p.text()).await, false).await { return on(|a| { a.state.both = false; a.state.save() }) }
            for (i, b) in all.blocks.iter().enumerate() {
                if b.para.tr().is_some() || on(|a| translate::way(a, &b.lang)).is_none() { continue }
                me.part.borrow_mut().clear(); me.coming.set(Some(i)); on(|a| a.ui.live = true);
                match translate::paragraph(&b.para.text, &b.lang, &|s| { *me.part.borrow_mut() = s.into(); on(|a| a.ui.live = true) }).await { Ok(s) => *b.para.tr.borrow_mut() = Some(s), Err(e) => { on(|a| a.say(t(e))); break } }
            }
            on(|a| a.docs.save(&me.doc));
        });
        *self.change.borrow_mut() = task;
    }
    /// Shows or hides the translation, and waits until it is there.
    pub async fn both(self: &Rc<Self>, on_: bool) { on(|a| { a.state.both = on_; a.state.save(); self.translate(a) }); let me = self.clone(); until(180_000.0, move |_| !me.changing.get()).await; }

    /// Writes other text in the place of a paragraph.
    pub async fn replace(self: &Rc<Self>, i: usize, text: &str) {
        let p = self.page();
        let was = p.paras()[i].clone();
        let fresh: Vec<Rc<Para>> = ask("typed", json!([text])).await.as_array().into_iter().flatten().enumerate().map(|(k, o)| Rc::new(Para { text: o["t"].as_str().unwrap_or("").into(), at: if k == 0 { was.at } else { None }, tr: RefCell::new(None) })).collect();
        let all = p.paras().into_iter().flat_map(|x| if Rc::ptr_eq(&x, &was) { fresh.clone() } else { vec![x] }).collect();
        *p.paras.borrow_mut() = all;
        on(|a| { a.docs.save(&self.doc); self.quiet(a) });
        self.clean();
        self.draw().await;
    }
    pub fn correct(self: &Rc<Self>, app: &mut App, i: usize) {
        let first = self.inside().blocks[i].para.text.clone();
        let value = Rc::new(RefCell::new(first.clone()));
        let me = self.clone();
        app.ui.edits.remove(&id("correct"));
        app.show(t("page.correct"), |_| {}, move |a| {
            let (v, w, me) = (value.clone(), value.clone(), me.clone());
            let f = a.writing(id("correct"), t("page.correct"), Box1 { first: first.clone(), ..Box1::default() }, move |_, s| *v.borrow_mut() = s);
            let b = a.button(id("correct save"), t("save"), Btn::Gold, None, move |a| { let (me, s) = (me.clone(), w.borrow().clone()); a.close(); a.go_on(async move { me.replace(i, &s).await }); });
            vec![f, b]
        });
    }
    fn note(self: &Rc<Self>, app: &mut App) {
        let (p, d) = (self.page(), self.doc.clone());
        app.ui.edits.remove(&id("note"));
        app.show(t("page.note"), move |a| a.docs.save(&d), move |a| { let q = p.clone(); let first = p.note.borrow().clone(); vec![a.writing(id("note"), t("page.note"), Box1 { first, ..Box1::default() }, move |_, s| *q.note.borrow_mut() = if s.trim().is_empty() { String::new() } else { s })] });
        app.ui.focus = Some(id("note"));
    }
    /// The whole document as text, with what is shown under it.
    fn out(&self, both: bool) -> String { self.doc.pages().iter().map(|p| { let s = p.paras().iter().map(|x| x.text.clone() + &x.tr().filter(|_| both).map_or(String::new(), |t| format!("\n{t}"))).collect::<Vec<_>>().join("\n\n"); let n = p.note.borrow(); if n.is_empty() { s } else { format!("{s}\n\n[{n}]") } }).collect::<Vec<_>>().join("\n\n\n") }
    fn long(&self, app: &mut App, translate: bool) { let d = self.doc.clone(); app.go_on(async move { if hand::whole(&d, translate).await == Some(false) { on(|a| a.say(t("job.nothing"))) } }); }
    fn rename(&self, app: &mut App) {
        let d = self.doc.clone();
        app.ui.edits.remove(&id("rename"));
        app.show(t("page.rename"), |_| {}, move |a| {
            let first = d.title.borrow().clone();
            let e = d.clone();
            let save = act(move |a| { let s: String = a.ui.edits.get(&id("rename")).map(|e| e.text.trim().chars().take(80).collect()).unwrap_or_default(); *e.title.borrow_mut() = s; a.docs.save(&e); a.close() });
            let go = save.clone();
            vec![a.field(id("rename"), Field { name: t("page.rename"), first, enter: Some(save), ..Field::default() }, |_, _| {}), a.button(id("rename save"), t("save"), Btn::Gold, None, move |a| go(a))]
        });
        app.ui.focus = Some(id("rename"));
    }
    fn more(self: &Rc<Self>, app: &mut App) {
        let me = self.clone();
        app.show(self.doc.name(), |_| {}, move |a| {
            let (ink, d) = (a.p.ink, me.doc.clone());
            let mut l = vec![];
            let m = || me.clone();
            if a.teacher.offered { let q = tf("ask.page", &[("name", d.name())]); l.push(a.menu("teacher", t("page.ask"), ink, move |a| { a.close(); super::teacher::ask_habre(a, q.clone()) })) }
            if d.count() > 1 && d.pages().iter().any(|p| !p.read.get()) { let r = m(); l.push(a.menu("text", t("page.readall"), ink, move |a| { a.close(); r.long(a, false) })) }
            if d.count() > 1 { let r = m(); l.push(a.menu("translate", t("page.translateall"), ink, move |a| { a.close(); r.long(a, true) })) }
            let r = m(); l.push(a.menu("write", t("page.rename"), ink, move |a| r.rename(a)));
            let r = m(); l.push(a.menu("copy", t("page.copy"), ink, move |a| { let s = r.out(a.state.both); (a.ui.clip_set)(&s); a.close(); a.say(t("page.copied")) }));
            let r = m(); l.push(a.menu("share", t("page.export"), ink, move |a| {
                a.close();
                let mut name = String::new();
                for c in r.doc.name().chars() { if c.is_whitespace() || "\\/:*?\"<>|".contains(c) { if !name.ends_with('-') { name.push('-') } } else { name.push(c) } }
                if let Some(to) = a.shell.clone().save_as(&format!("{name}.txt")) { let s = format!("\u{feff}{}", r.out(a.state.both).replace('\n', "\r\n")); if std::fs::write(to, s).is_err() { a.say(t("error.file")) } }
            }));
            if let Some(s) = d.source.clone() { l.push(a.menu("link", t("page.source"), ink, move |a| { a.close(); a.shell.clone().open_link(&s) })) }
            let red = a.p.accent;
            l.push(a.menu("trash", t("page.delete"), red, move |a| { a.close(); let d = d.clone(); a.go_on(async move { hand::delete(&d).await; }); }));
            vec![col(0.0, l).full()]
        });
    }
}

pub fn view(app: &mut App, r: &Rc<Reading>, serial: u64) -> El {
    let p = app.p;
    let wide = app.ui.wide() && app.ui.w > app.ui.h;
    let small = app.ui.w < 360.0;
    let pictured = r.doc.pictured();
    let busy = !r.settled();
    if busy { app.ui.live = true }
    let g = app.ui.gutter() - 10.0;
    let mut head = vec![app.round(id("close"), "close", t("close"), 44.0, None, |a| a.back()), app.name(r.doc.name()).lines(1).grow()];
    if pictured && !wide { let me = r.clone(); head.push(app.round(id("swap"), if r.photo.get() { "text" } else { "image" }, t("page.swap"), 44.0, None, move |a| { me.photo.set(!me.photo.get()); a.ui.live = true })) }
    let count = r.doc.count();
    if count > 1 {
        let (a, b, s) = (r.clone(), r.clone(), if small { 36.0 } else { 44.0 });
        head.push(app.round(id("before"), "back", t("page.before"), s, None, move |x| a.turn(x, -1)).when(r.n() > 0));
        head.push(text(tf("page.of", &[("n", number(r.n() + 1)), ("total", number(count))]), if small { COMPACT } else { SMALL }, p.third));
        head.push(app.round(id("after"), "next", t("page.after"), s, None, move |x| b.turn(x, 1)).when(r.n() + 1 < count));
    }
    let me = r.clone();
    head.push(app.round(id("more"), "more", t("page.menu"), 44.0, None, move |a| me.more(a)));
    let head = row(if wide { 12.0 } else { 2.0 }, head).full().least(0.0, 64.0).pad(g, 0.0);
    let line = || stack(vec![]).full().high(1.0).fill(p.line, 0.0);
    let body = if wide {
        let mut k = vec![];
        if pictured { k.push(photo(app, r).tall().share(1.0)) }
        k.push(written(app, r, serial).tall().share(1.1));
        row(0.0, k).align(Side::Start).full()
    } else {
        let mut k = vec![];
        if pictured && (r.photo.get() || busy) { k.push(photo(app, r).share(if busy && !r.photo.get() { 1.3 } else { 1.0 })) }
        if !pictured || !r.photo.get() { k.push(written(app, r, serial).grow()) }
        col(0.0, k).full()
    };
    let some = !r.inside().blocks.is_empty();
    let (mark_icon, label_key, active) = match r.play_state.get() {
        PlayState::Playing => ("pause", "reader.pause", true),
        PlayState::Paused => ("play", "reader.resume", false),
        PlayState::Idle => ("speaker", "page.listen", false),
    };
    let (a, b, c, d) = (r.clone(), r.clone(), r.clone(), r.clone());
    let both = app.state.both.then_some(p.indigo);
    let acts = vec![
        deed(app, "translate", t("page.translate"), both, false, false, move |x| { x.state.both = !x.state.both; x.state.save(); a.translate(x) }),
        deed(app, "mic", t("reader.aloud"), None, false, false, move |x| if some { b.aloud(x, 0) }),
        deed(app, mark_icon, t(label_key), None, true, active, move |x| c.toggle(x)),
        deed(app, "write", t("page.note"), None, false, false, move |x| d.note(x)),
    ];
    let foot = col(0.0, vec![row(0.0, acts.into_iter().map(El::grow).collect()).full().most(520.0).pad(8.0, 6.0)]).align(Side::Mid).full();
    col(0.0, vec![head, body.grow(), line(), foot]).full().tall()
}

fn deed(app: &mut App, mark: &'static str, name: String, tone: Option<Tone>, gold: bool, round: bool, f: impl Fn(&mut App) + 'static) -> El {
    let p = app.p;
    let shape = app.ui.anim(id(("deed", if gold { "gold" } else { mark })), f32::from(round || tone.is_some()), 350.0);
    let ink = if gold { WHITE } else { tone.map_or(p.second, |t| t.ink) };
    let b = stack(vec![icon(mark, ink, 24.0)]).mid().size(60.0, 40.0).fill(if gold { ACTION } else { tone.map_or(CLEAR, |t| t.fill) }, 12.0 + 8.0 * shape);
    let b = if gold { b.border(1.5, GOLD) } else { b };
    col(3.0, vec![b, text(name.clone(), COMPACT, p.second).lines(1)]).align(Side::Mid).pad(0.0, 4.0).named(name).on(&mut app.ui, id(("deed", mark)), f)
}

/// Where the paper stands in its room: left edge, width and height.
fn fit(w: f32, h: f32, ratio: f32) -> (f32, f32, f32) { let k = w.min(h * ratio); ((w - k) / 2.0, k, k / ratio) }

/// The picture, with the paragraph that is being heard lit on it.
fn photo(app: &mut App, r: &Rc<Reading>) -> El {
    let p = app.p;
    let page = r.page();
    let file = app.docs.picture(&r.doc, r.n());
    let all = r.inside();
    let lit = r.marks.borrow().iter().filter(|m| matches!(m.1, Mark::Now | Mark::Ask | Mark::Paused)).map(|m| m.0 .0).min().and_then(|s| all.sents.get(s)).and_then(|s| all.blocks[s.block].para.at);
    let (w, h) = (page.w.get() as f32, page.h.get() as f32);
    let ratio = if w > 0.0 && h > 0.0 { w / h } else { 0.72 };
    let sweep = (r.stage.get() == Stage::Reading && !app.ui.still).then(|| { let t = (app.ui.now % 3600.0 / 1800.0) as f32; ease(if t > 1.0 { 2.0 - t } else { t }) });
    let pic = Pic { key: format!("doc/{}/{}/{}", r.doc.id, r.n(), r.seen.get().min(1)), read: Arc::new(move || std::fs::read(&file).ok()), crop: false };
    let me = r.clone();
    let mut e = draw(move |d, r| {
        let (x, pw, ph) = fit(r.w, r.h, ratio);
        let at = Rect::new(r.x + x, r.y, pw, ph);
        d.fill(at, 14.0, p.surface);
        d.image(&pic, at, 14.0);
        let k = pw / w.max(1.0);
        if let Some(b) = lit { d.fill(Rect::new(at.x + b[0] * k, at.y + b[1] * k, b[2] * k, b[3] * k), 6.0, LIT) }
        if let Some(s) = sweep { d.fill(Rect::new(at.x, at.y + s * (ph - 4.0), pw, 4.0), 0.0, p.accent) }
    }).full().tall().named(tf("page.photo", &[("n", number(r.n() + 1))]));
    e.id = id("photo");
    e.point = Some(Rc::new(move |a, [x, y, rw, rh]| {
        let (left, pw, _) = fit(rw, rh, ratio);
        let k = pw / w.max(1.0);
        let (x, y) = ((x - left) / k, y / k);
        let all = me.inside();
        if let Some(b) = all.blocks.iter().find(|b| b.para.at.is_some_and(|b| x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3])) { me.stop(a); me.clean(); me.marks.borrow_mut().insert((b.sents.start, 0), Mark::Now); me.photo.set(false) }
    }));
    let g = app.ui.gutter();
    stack(vec![e]).full().pad(g, 8.0)
}

fn written(app: &mut App, r: &Rc<Reading>, serial: u64) -> El {
    let p = app.p;
    let side = (app.ui.w * 0.034).clamp(16.0, 56.0);
    let mut kids = vec![];
    let (at, of) = r.line.get();
    match r.stage.get() {
        Stage::Opening => kids.push(app.lead(t("page.opening"))),
        Stage::Reading => { kids.push(app.lead(if of > 0 { tf("page.reading", &[("n", number(at)), ("total", number(of))]) } else { t("page.opening") })); kids.push(app.meter(id("reading"), if of > 0 { at as f32 / of as f32 } else { 0.0 }, 6.0, 3.0).pads([0.0, 14.0, 0.0, 0.0]).high(20.0)) }
        s @ (Stage::Need | Stage::Failed) => { let me = r.clone(); let need = s == Stage::Need; kids.push(app.lead(t(if need { "page.need" } else { "page.failed" }))); kids.push(app.button(id("try"), t(if need { "page.read" } else { "again" }), if need { Btn::Gold } else { Btn::Plain }, if need { None } else { Some("again") }, move |a| me.open(a))); }
        Stage::Ready => { let all = r.inside(); if all.blocks.is_empty() { kids.push(app.lead(t("page.empty"))) } for i in 0..all.blocks.len() { kids.push(paragraph(app, r, &all, i)) } }
    }
    let ready = r.stage.get() == Stage::Ready;
    let note = r.page().note.borrow().clone();
    if ready && !note.is_empty() { let me = r.clone(); kids.push(row(12.0, vec![icon("write", p.recognition.ink, 24.0), text(note, BODY, p.recognition.ink).grow()]).align(Side::Start).full().pad(16.0, 16.0).fill(p.recognition.fill, 18.0).on(&mut app.ui, id("note card"), move |a| me.note(a))) }
    let bottom = 40.0 + dock::high(app);
    let mut body = scroll(id(("written", serial, r.n())), col(0.0, vec![col(if ready { 0.0 } else { 16.0 }, kids).full().most(672.0)]).align(Side::Mid).full().pads([side, 12.0, side, bottom]));
    body.tall = true;
    let mut all = vec![body.grow()];
    let mic = r.mic.borrow().clone();
    if mic.is_some() || r.result.get().is_some() {
        let mut k = vec![];
        if let Some(m) = mic {
            app.ui.live = true;
            let mut i = icon("stop", p.ground, 24.0);
            i.scale = app.ui.anim(id("aloud loud"), 1.0 + m.loud() * 0.6, 90.0);
            k.push(row(10.0, vec![i, text(t("page.finish"), NAME, p.ground)]).least(0.0, 48.0).pad(20.0, 10.0).fill(p.voice.ink, 24.0).on(&mut app.ui, id("finish"), move |_| m.stop()));
        }
        if let Some((s, good, total)) = r.result.get() {
            k.push(app.body(if good < 0 { t("ear.none") } else if good as usize == total { t("ear.all") } else { tf("ear.result", &[("n", number(good)), ("total", number(total))]) }));
            let (a, b, c) = (r.clone(), r.clone(), r.clone());
            let mut l = vec![app.button(id("aloud again"), t("again"), Btn::Plain, Some("again"), move |x| a.aloud(x, s))];
            if good >= 0 && s + 1 < r.inside().sents.len() { l.push(app.button(id("aloud next"), t("reader.nextsentence"), Btn::Plain, Some("mic"), move |x| b.aloud(x, s + 1))) }
            l.push(app.round(id("aloud close"), "close", t("close"), 44.0, None, move |x| { c.clean(); x.ui.live = true }));
            k.push(flow(10.0, 8.0, l).full());
        }
        all.push(stack(vec![]).full().high(1.0).fill(p.line, 0.0));
        all.push(col(10.0, k).full().pad(side, 12.0));
    }
    col(0.0, all).full()
}

fn paragraph(app: &mut App, r: &Rc<Reading>, all: &Rc<Inside>, i: usize) -> El {
    let p = app.p;
    let wide = app.ui.wide();
    let b = &all.blocks[i];
    let style = match (b.head, wide) { (true, true) => TITLE.at(34.0, 48.0 / 34.0), (true, false) => TITLE.at(27.0, 38.0 / 27.0), (false, true) => BODY.at(22.0, 38.0 / 22.0), (false, false) => BODY.at(19.5, 34.0 / 19.5) };
    let mut e = text(b.text.clone(), style, p.ink).full().named("");
    e.id = id(("paragraph", r.n(), i));
    let mine: Vec<((usize, usize), Mark)> = r.marks.borrow().iter().filter(|m| b.sents.contains(&m.0 .0)).map(|m| (*m.0, *m.1)).collect();
    let place = |k: &(usize, usize)| all.sents[k.0].at.get(k.1).copied().unwrap_or((0, 0));
    let now = mine.iter().filter(|m| matches!(m.1, Mark::Now | Mark::Ask | Mark::Paused)).map(|m| m.0).min();
    let pointed = r.pointed.get() == Some(i);
    if let Some(k) = now { let (a, z) = place(&k); e.seek = Some((id(("seek", k, r.n())), a, z)) } else if pointed { e.seek = Some((id(("point", i, r.n())), 0, b.text.len())) }
    // One number for every word of the paragraph
    let words: Vec<(usize, usize)> = b.sents.clone().flat_map(|s| (0..all.sents[s].words.len()).map(move |w| (s, w))).collect();
    let mut starts: Vec<usize> = words.iter().map(|k| place(k).0).collect();
    starts.push(b.text.len());
    if let Kind::Text { marks, tap, .. } = &mut e.kind {
        *marks = mine.iter().map(|(k, m)| { let (a, z) = place(k); (a, z, match m { Mark::Now => p.voice.tide, Mark::Paused => p.voice.fill, Mark::PausedSent => p.surface2, Mark::Ask => p.surface2, Mark::Good => p.translit.tide, Mark::Soft => p.recognition.tide }) }).collect();
        let (me, all) = (r.clone(), all.clone());
        *tap = Some((starts, Rc::new(move |a, n| {
            let k = words[n];
            let s = &all.sents[k.0];
            let (me, word, sentence) = (me.clone(), s.words[k.1].clone(), s.text.clone());
            me.stop(a); me.clean(); me.marks.borrow_mut().insert(k, Mark::Now);
            a.go_on(async move {
                let clean = ask("clean", json!([word])).await.as_str().unwrap_or("").to_string();
                let x = me.clone();
                on(|a| word_card(a, word, clean, sentence, move |a| { if !x.hearing() && x.marks.borrow().get(&k) == Some(&Mark::Now) { x.marks.borrow_mut().remove(&k); } a.ui.live = true }, Some(There { page: me, sentence: k.0, block: i })));
            });
        })));
    }
    let mut kids = vec![e];
    if app.state.both {
        let coming = r.coming.get() == Some(i);
        if let Some(tr) = b.para.tr().or_else(|| coming.then(|| r.part.borrow().clone())) {
            let s = tr.clone();
            let speaker = stack(vec![icon("speaker", p.indigo.ink, 24.0)]).mid().size(44.0, 44.0).named(t("reader.listen")).moved(-10.0, -6.0);
            let me = r.clone();
            let speaker = speaker.on(&mut app.ui, id(("translation", i)), move |a| { me.stop(a); let s = s.clone(); let task = a.go_on(async move { say_it(&s).await }); *me.sound.borrow_mut() = task });
            let words = if tr.is_empty() { app.ui.live = true; let a = 0.65 + 0.35 * ((app.ui.now / 700.0 * std::f64::consts::PI).sin() as f32); stack(vec![space(56.0, 12.0).fill(p.indigo.fill, 6.0).fade(a)]).pads([0.0, 8.0, 0.0, 0.0]) } else { text(tr, BODY, p.second) };
            kids.push(row(0.0, vec![speaker, words.grow()]).align(Side::Start).full().pads([0.0, 4.0, 0.0, 0.0]));
        }
    }
    let e = col(0.0, kids).full();
    let e = if pointed { e.pad(12.0, 4.0).fill(p.recognition.fill, 14.0) } else { e };
    stack(vec![e]).full().pad(0.0, 10.0)
}
