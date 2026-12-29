//! What the teacher does in the app when it uses a tool. The names and their meaning stand in core/js/teacher.js. Deleting and
//! downloading always ask the reader.
use crate::{app::*, bring, docs::*, screens::{read::Reading, pages, words}, store::*, task::*, teacher::{hang_up, Call, Message}, tools::{self, ask, lang_of}, translate, ui::{board::Board, kit::Btn, parts::{can_translate, need}, *}, work};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::Rc};

/// The conversation a tool is used in.
pub struct Hands { pub call: Option<Rc<Call>>, pub reply: Option<Rc<Message>> }
type Sorry = String;
type Answer = Result<(Value, String), Sorry>;
const TOOLS: [&str; 7] = ["eye", "voice", "ear", "keys", "ne-en", "en-ne", "dict"];

fn cut(s: &str, n: usize) -> String { let mut c = s.char_indices(); match c.nth(n) { Some((i, _)) => format!("{}…", &s[..i]), None => s.into() } }
fn text<'a>(o: &'a Value, k: &str) -> &'a str { o[k].as_str().unwrap_or("") }
fn int(o: &Value, k: &str) -> i64 { o[k].as_i64().or_else(|| o[k].as_f64().map(|f| f as i64)).or_else(|| o[k].as_str()?.parse().ok()).unwrap_or(0) }
fn yes(o: &Value, k: &str) -> bool { o[k] == true || o[k] == "true" }

fn here(a: &App) -> Option<(Rc<Doc>, usize)> { a.page().map(|p| (p.doc.clone(), p.n())).or_else(|| { let (id, n) = a.last.clone()?; let d = a.docs.find(&id)?; let n = n.min(d.count() - 1); Some((d, n)) }) }
fn about(d: &Doc, n: usize) -> Value { json!({"id": d.id, "title": d.name(), "kind": match d.from.as_str() { "pdf" => "PDF", "link" => "web article", k => k }, "page": n + 1, "pages": d.count()}) }
fn with(mut o: Value, more: Value) -> Value { if let (Some(o), Value::Object(m)) = (o.as_object_mut(), more) { o.extend(m.into_iter().filter(|x| !x.1.is_null())) } o }
fn numbered(p: &Page, most: usize) -> Vec<Value> {
    let mut left = most;
    let mut out = vec![];
    for (i, x) in p.paras().iter().enumerate() { if left == 0 { break } let s = cut(&x.text, left); left = left.saturating_sub(s.chars().count()); out.push(with(json!({"paragraph": i + 1, "text": s}), json!({"translation": x.tr().map(|t| cut(&t, 600))}))) }
    out
}
fn running(a: &App) -> Vec<Value> { a.works.list.iter().map(|w| json!({"work": w.kind, "of": w.name(), "done": if w.kind == "download" { format!("{}%", (w.done.get() * 100.0) as i64) } else { format!("{} of {}", w.done.get() as i64, w.total as i64) }, "state": format!("{:?}", w.state.get()).to_lowercase()})).collect() }

/// One line for the start of a conversation.
pub fn now(a: &App) -> String {
    let t = (crate::store::now() as i64 + local() * 60_000) as u64;
    let (y, m, d) = date(t);
    let day = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][(t / 86_400_000 % 7) as usize];
    let page = here(a).map_or(" No page was opened yet.".into(), |(d, n)| format!(" {}: \"{}\", page {} of {}, id {}.", if a.page().is_some() { "Open" } else { "Last opened" }, d.name(), n + 1, d.count(), d.id));
    format!("{day} {} {d:02} {y}, {}:{:02}. The reader is on the screen \"{}\".{page} {} documents, {} saved words.", MONTHS[m - 1], t / 3_600_000 % 24, t / 60_000 % 60, name_of(&a.view()), a.docs.count(), a.words.list().len())
}
/// Minutes to add to the world's time for the time on this computer's clock.
#[cfg(windows)]
pub fn local() -> i64 { use windows_sys::Win32::System::Time::*; unsafe { let mut z: TIME_ZONE_INFORMATION = std::mem::zeroed(); let k = GetTimeZoneInformation(&mut z); -i64::from(z.Bias + if k == 2 { z.DaylightBias } else { z.StandardBias }) } }
#[cfg(not(windows))]
pub fn local() -> i64 { 0 }

fn which(a: &App, o: &Value) -> Result<(Rc<Doc>, usize), Sorry> {
    let (id, at) = (text(o, "id"), here(a));
    let doc = if id.is_empty() { at.as_ref().map(|x| x.0.clone()).ok_or("No page is open. Use list_pages and open_page.")? } else { a.docs.find(id).ok_or("No document has this id. Use list_pages.")? };
    let page = int(o, "page");
    let n = if page > 0 { page as usize - 1 } else { match &at { Some((d, n)) if Rc::ptr_eq(d, &doc) => *n, _ => doc.page.get() } };
    if n >= doc.count() { return Err(format!("It has {} pages.", doc.count())) }
    Ok((doc, n))
}
/// Shows a page and waits until its text is there.
async fn on_screen(o: &Value) -> Result<Rc<Reading>, Sorry> {
    let (doc, n) = on(|a| which(a, o))?;
    if on(|a| a.page()).map_or(true, |p| !Rc::ptr_eq(&p.doc, &doc) || p.n() != n) { on(|a| pages::show(a, &doc, Some(n))) }
    let p = on(|a| a.page()).ok_or("The page did not open.")?;
    let q = p.clone();
    if !until(25000.0, move |_| q.settled()).await { return Err("The page is still being read. Try again in a moment.".into()) }
    if !doc.at(p.n()).read.get() { return Err("The page is open but not read yet. It needs the page reader (get_tool eye).".into()) }
    Ok(p)
}
fn para(p: &Reading, o: &Value, k: &str) -> Result<usize, Sorry> { let all = p.doc.at(p.n()).paras().len() as i64; let i = if o[k].is_null() { 1 } else { int(o, k) }; if i < 1 || i > all { Err(format!("The page has {all} paragraphs.")) } else { Ok(i as usize - 1) } }

impl Hands {
    /// Whether the call or the answer still goes on.
    fn alive(&self, a: &App) -> bool { match (&self.call, &self.reply) { (Some(c), _) => crate::teacher::going(a, c), (_, Some(m)) => a.teacher.answer.as_ref().is_some_and(|x| Rc::ptr_eq(&x.reply, m)), _ => true } }
    /// The app's own voice speaks or its own ear listens: Habre finishes what he says, and the microphone waits, or he would hear it.
    async fn hold(&self) -> Option<Finally<impl FnMut()>> {
        let c = self.call.clone()?;
        c.held.set(c.held.get() + 1);
        let (x, y) = (c.clone(), c);
        let f = Finally(move || y.held.set(y.held.get() - 1));
        until(20000.0, move |_| !x.sounding.get()).await;
        Some(f)
    }
    /// What the reader says, as samples of 16 kHz for our own ear.
    async fn listen(&self) -> Result<Vec<f32>, Sorry> {
        const OFF: &str = "The microphone is off or not allowed. Ask the reader to turn it on.";
        if let Some(c) = &self.call {
            if c.muted.get() { return Err(OFF.into()) }
            let _held = self.hold().await;
            *c.ear.borrow_mut() = Some(crate::teacher::Ear::default());
            let x = c.clone();
            until(24000.0, move |a| !crate::teacher::going(a, &x) || x.ear.borrow().as_ref().map_or(true, |e| e.over)).await;
            let r = c.ear.borrow_mut().take();
            return Ok(r.map(|e| e.all).unwrap_or_default())
        }
        let mic = crate::sound::Mic::default();
        let (m, reply) = (mic.clone(), self.reply.clone());
        on(|a| a.tasks.start(async move { let h = Hands { call: None, reply }; until(24000.0, move |a| !h.alive(a)).await; m.stop() }));
        away(move || crate::sound::record(&mic, true, 22)).await.ok_or_else(|| OFF.into())
    }
    /// What the camera sees, or the photo that was sent last, as JPEG.
    async fn picture(&self) -> Option<Vec<u8>> {
        let Some(c) = self.call.clone() else { return on(|a| (!a.teacher.shown.is_empty()).then(|| crate::net::from_base64(&a.teacher.shown))) };
        if !c.camera.get() { return None }
        c.full.borrow_mut().take();
        c.want.store(true, std::sync::atomic::Ordering::Relaxed);
        let x = c.clone();
        until(4000.0, move |_| x.full.borrow().is_some() || !x.camera.get()).await;
        let r = c.full.borrow_mut().take();
        r
    }
    fn found(&self, all: &[Value]) { on(|a| { if let Some(m) = &self.reply { *m.found.borrow_mut() = all.iter().take(8).cloned().collect(); a.ui.live = true } else { a.show_found(all.to_vec()) } }) }
    fn offer(&self, r: Value) -> Answer { if let Some(l) = r["results"].as_array().filter(|l| !l.is_empty()) { on(|a| a.teacher.results = l.clone()); self.found(l) } Ok((r, String::new())) }
}
/// Makes sure that one of our own models is here, or says honestly why not.
async fn mine(k: &str) -> Result<(), Sorry> {
    if on(|a| a.tools.has(k)) { return Ok(()) }
    if on(|a| a.tools.tool(k).is_none()) && crate::app::list().await.is_err() { return Err("It could not be downloaded: the site that Aangan downloads from does not answer. Tell the reader that, and help without it.".into()) }
    if need(k, false).await { Ok(()) } else { Err("It is not downloaded yet: the reader closed the question, or the download did not finish. Without it this cannot be done.".into()) }
}
/// Puts a question with one button to the reader.
async fn sure(title: &str, label: &'static str, mark: &'static str) -> bool {
    let (tell, told) = once::<()>();
    let yes = Rc::new(Cell::new(false));
    let y = yes.clone();
    on(|a| a.show(t(title), move |_| tell.tell(()), move |a| { let y = y.clone(); vec![row(10.0, vec![a.button(id("sure yes"), t(label), Btn::Gold, Some(mark), move |a| { y.set(true); a.close() }), a.button(id("sure no"), t("cancel"), Btn::Plain, None, |a| a.close())])] }));
    told.await;
    yes.get()
}
async fn paras(s: &str) -> Vec<String> { ask("typed", json!([s])).await.as_array().into_iter().flatten().filter_map(|x| x["t"].as_str().map(Into::into)).collect() }

/// Uses a tool. Always answers, also when something went wrong. The second part is a picture, or empty.
pub async fn act(name: &str, o: Value, hands: Hands) -> (Value, String) { match work(name, &o, &hands).await { Ok(r) => r, Err(e) => (json!({"error": e}), String::new()) } }

async fn work(name: &str, o: &Value, hands: &Hands) -> Answer {
    let ok = |v: Value| Ok((v, String::new()));
    let said = |s: &str| Ok((json!(s), String::new()));
    match name {
        "look" => ok(on(|a| {
            let p = here(a).map(|(d, n)| { let g = d.at(n); with(about(&d, n), json!({"read": g.read.get(), "paragraphs": numbered(&g, 3500), "note": *g.note.borrow()})) });
            let (has, not): (Vec<&str>, Vec<&str>) = TOOLS.iter().partition(|t| a.tools.has(t));
            let v = json!({"screen": name_of(&a.view()), "work": running(a), "downloaded": has, "not_downloaded": not, "words_due": a.words.due().len(), "settings": {"language": if english() { "en" } else { "ne" }, "theme": a.state.theme.name(), "slow_voice": a.state.slow, "online_translation": a.state.online}});
            match p { Some(p) => with(v, if a.page().is_some() { json!({"open_page": p}) } else { json!({"last_page": p}) }), None => v }
        })),
        "go" => { on(|a| match text(o, "screen") { "words" => a.go(View::Words), "practice" => words::begin(a), "settings" => a.go(View::Settings), "teacher" => a.go(View::Teacher), _ => a.go(View::Pages) }); said("Opened.") }
        "list_pages" => ok(on(|a| {
            let want: Vec<String> = text(o, "search").to_lowercase().split_whitespace().map(Into::into).collect();
            let all: Vec<_> = a.docs.list().into_iter().filter(|d| { if want.is_empty() { return true } let s = (d.name() + " " + &d.pages().iter().map(|p| p.text()).collect::<Vec<_>>().join(" ")).to_lowercase(); want.iter().all(|w| s.contains(w)) }).collect();
            json!({"documents": all.iter().take(30).map(|d| with(about(d, d.page.get()), json!({"starts": cut(&d.at(0).text(), 90)}))).collect::<Vec<_>>(), "total": all.len()})
        })),
        "open_page" => { let p = on_screen(o).await?; ok(with(about(&p.doc, p.n()), json!({"paragraphs": numbered(&p.doc.at(p.n()), 5000)}))) }
        "read_page" => {
            let (d, n) = on(|a| which(a, o))?;
            if !bring::read(&d, n, &|| {}, &|_, _| {}).await.map_err(|_| "This page could not be read.")? { return Err("This page is not read yet. It needs the page reader (get_tool eye).".into()) }
            ok(with(about(&d, n), json!({"paragraphs": numbered(&d.at(n), 9000), "note": *d.at(n).note.borrow()})))
        }
        "see_page" => {
            let f = on(|a| which(a, o).map(|(d, n)| a.docs.picture(&d, n)))?;
            let d = away(move || std::fs::read(f).ok()).await.ok_or("This page has text only.")?;
            Ok((json!("The picture follows."), bring::small(d, 1024).await.ok_or("The picture could not be opened.")?))
        }
        "show" => { let p = on_screen(&Value::Null).await?; let i = para(&p, o, "paragraph")?; said(if on(|a| p.show(a, i, text(o, "words"))) { "Marked." } else { "Marked the paragraph. Those words are not in it." }) }
        "read_aloud" => {
            if yes(o, "stop") { on(|a| if let Some(p) = a.page() { p.stop(a) }); return said("Stopped.") }
            let p = on_screen(&Value::Null).await?;
            let from = para(&p, o, "from")?;
            mine("voice").await?;
            let _held = hands.hold().await;
            said(if p.hear_paragraph(from, yes(o, "only")).await { "Done." } else { "It was stopped." })
        }
        "translate_page" => { let p = on_screen(&Value::Null).await?; let both = yes(o, "on"); p.both(both).await; if both { ok(json!({"translations": p.doc.at(p.n()).paras().iter().map(|x| x.tr().unwrap_or_default()).collect::<Vec<_>>()})) } else { said("Hidden.") } }
        "new_page" => { let d = bring::text(text(o, "title"), text(o, "text")).await.map_err(|_| "There was no text.")?; on(|a| pages::show(a, &d, None)); ok(about(&d, 0)) }
        "find_online" => { let all = bring::gather(ask("places", json!([o])).await).await; hands.offer(ask("found", json!([o, all])).await) }
        "open_link" => {
            let n = int(o, "result");
            let to = if n > 0 { on(|a| a.teacher.results.get(n as usize - 1).map(|x| text(x, "address").to_string()).ok_or(format!("There are {} results. Use find_online first.", a.teacher.results.len())))? } else { text(o, "address").to_string() };
            if to.is_empty() { return Err("Give an address or the number of a result.".into()) }
            let (front, why) = (RefCell::new(Value::Null), Cell::new(""));
            let d = pages::opening(async { let r = bring::reach(&to, Some(&front)).await; if let Err(e) = &r { why.set(e) } r }).await;
            if !front.borrow().is_null() { return hands.offer(with(front.take(), json!({"note": "This page only leads to articles. These are its headlines; open one of them."}))) }
            let d = d.ok_or(if why.get() == "empty" { "The page came, but there is no article on it that can be read." } else { "This address did not answer." })?;
            on(|a| a.hide_found());
            ok(with(about(&d, 0), json!({"paragraphs": numbered(&d.at(0), 4000)})))
        }
        "scan" => {
            mine("eye").await?;
            let seen = hands.picture().await;
            let stay = seen.is_some() && hands.call.is_some();
            let d = match seen {
                Some(p) => bring::pictures(vec![p]).await,
                None => { let f = if sure("ask.photo", "ask.choose", "image").await { on(|a| a.shell.clone().pick(true)) } else { vec![] }; if f.is_empty() { return said("The reader chose no photo.") } bring::files(f).await }
            }.map_err(|_| "This file could not be read.")?;
            let r = bring::read(&d, 0, &|| {}, &|_, _| {}).await;
            if r != Ok(true) || d.at(0).paras().is_empty() { on(|a| a.docs.remove(&d)); return Err("No print could be read in the picture. Ask them to come closer, hold still and use more light.".into()) }
            // While the camera is on the call stays on the screen, or the camera would close
            on(|a| if stay { a.last = Some((d.id.clone(), 0)) } else { pages::show(a, &d, None) });
            ok(with(about(&d, 0), json!({"paragraphs": numbered(&d.at(0), 9000), "note": stay.then_some("It is kept as a page. open_page shows it.")})))
        }
        "add_file" => {
            let f = if sure("ask.file", "ask.choose", "file").await { on(|a| a.shell.clone().pick(false)) } else { vec![] };
            if f.is_empty() { return said("The reader chose nothing.") }
            let d = pages::opening(bring::files(f)).await.ok_or("This file could not be read.")?;
            ok(with(about(&d, 0), if d.at(0).read.get() { json!({"paragraphs": numbered(&d.at(0), 4000)}) } else { json!({"note": "It is open. read_page gives its text."}) }))
        }
        "say" => {
            mine("voice").await?;
            let mut all = vec![];
            for p in paras(&cut(text(o, "text"), 3000)).await { all.extend(ask("read", json!([p])).await.as_array().cloned().unwrap_or_default()) }
            if all.is_empty() { return Err("There was nothing to say.".into()) }
            let rate = if yes(o, "slow") || on(|a| a.state.slow) { 0.8 } else { 1.0 };
            let _held = hands.hold().await;
            // The next sentence is made while this one is heard
            let make = |i: usize| { let (tell, told) = once(); if let Some(s) = all.get(i) { let (s, l) = (text(s, "text").to_string(), text(s, "lang").to_string()); on(|a| a.tasks.start(async move { if let Ok(x) = tools::say(&s, &l, rate).await { tell.tell(x) } })); } told };
            let mut next = make(0);
            for i in 0..all.len() {
                let now = std::mem::replace(&mut next, make(i + 1)).await;
                let Some(s) = now else { continue };
                let p = crate::sound::play(s.pcm, 24000);
                while p.at().is_some() { if !on(|a| hands.alive(a)) { return said("It was stopped.") } sleep(30.0).await }
            }
            said("Said.")
        }
        "listen" => {
            mine("ear").await?;
            let wave = hands.listen().await?;
            let words = tools::list(&ask("words", json!([text(o, "expected")])).await);
            let r = if wave.len() > 5000 { tools::follow(wave, words.join(" ").replace('\u{a0}', " ")).await.ok() } else { None };
            let Some(r) = r.filter(|r| !r.text.is_empty()) else { return said("Nothing could be heard.") };
            let m = if words.is_empty() { Value::Null } else { ask("matched", json!([words, r.words])).await };
            ok(with(json!({"heard": r.text}), m))
        }
        "translate_text" => {
            let from = lang_of(text(o, "text")).await;
            if on(|a| translate::way(a, &from)).is_none() {
                if on(|a| a.tools.tool(translate::tool(&from)).is_none()) && crate::app::list().await.is_err() { return Err("The translator could not be downloaded: the site that Aangan downloads from does not answer. Translate it yourself and say so.".into()) }
                if !can_translate(&from, false).await { return Err("The reader chose no way to translate. Translate it yourself and say so.".into()) }
            }
            let mut out = vec![];
            for p in paras(&cut(text(o, "text"), 4000)).await { out.push(translate::paragraph(&p, &lang_of(&p).await, &|_| {}).await.map_err(|_| "It could not be translated.")?) }
            ok(json!({"translation": out.join("\n\n")}))
        }
        "to_nepali" => { mine("keys").await?; let mut out = vec![]; for l in cut(text(o, "text"), 2000).split('\n') { out.push(if l.trim().is_empty() { String::new() } else { tools::convert(l.into()).await? }) } ok(json!({"nepali": out.join("\n")})) }
        "camera" => {
            let Some(c) = hands.call.clone() else { return Err("There is no call.".into()) };
            if !yes(o, "on") { on(|a| crate::screens::call::look(a, false)); return said("The camera is off.") }
            if !sure("ask.camera", "ask.camera.on", "camera").await { return said("The reader kept the camera off.") }
            on(|a| { if !matches!(&*a.view(), View::Call) { a.go(View::Call) } crate::screens::call::look(a, true) });
            let x = c.clone();
            until(6000.0, move |_| !x.camera.get() || !x.eye.borrow().is_empty()).await;
            said(if c.camera.get() { "The camera is on. A picture comes to you every second." } else { "The camera could not be opened." })
        }
        "note" => { on(|a| { let (d, n) = which(a, o)?; let p = d.at(n); { let mut x = p.note.borrow_mut(); if yes(o, "add") && !x.is_empty() { *x = format!("{x}\n{}", text(o, "text")) } else { *x = text(o, "text").into() } } a.docs.save(&d); a.ui.live = true; Ok::<(), Sorry>(()) })?; said("Written.") }
        "correct" => { let p = on_screen(&Value::Null).await?; let i = para(&p, o, "paragraph")?; p.replace(i, text(o, "text")).await; said("Corrected.") }
        "look_up" => {
            if !on(|a| a.tools.has("dict")) { return Err("The dictionary is not downloaded (get_tool dict). Explain it yourself.".into()) }
            let r = ask("look", json!([text(o, "word")])).await;
            if r.is_null() { return said("Not in the dictionary.") }
            ok(json!({"word": r["word"], "meanings": r["rows"].as_array().into_iter().flatten().take(6).map(|x| json!({"word": x["word"], "part": x["part"], "means": tools::list(&x["means"]).into_iter().take(5).collect::<Vec<_>>()})).collect::<Vec<_>>()}))
        }
        "save_word" => { let w = text(o, "word").to_string(); if w.is_empty() { return Err("Which word?".into()) } let lang = lang_of(&w).await; on(|a| a.words.add(Word { word: w, means: text(o, "meaning").into(), sentence: text(o, "sentence").into(), lang, ..Word::default() })); said("Saved.") }
        "forget_word" => { let w = text(o, "word"); if !on(|a| a.words.has(w)) { return Err("It is not among the saved words.".into()) } on(|a| a.words.remove(w)); said("Removed.") }
        "list_words" => ok(on(|a| json!({"words": a.words.list().iter().take(80).map(|w| json!({"word": w.word, "meaning": w.means})).collect::<Vec<_>>(), "due": a.words.due().into_iter().map(|w| w.word).collect::<Vec<_>>()}))),
        "work" => match text(o, "do") {
            k @ ("read_all" | "translate_all") => { let (d, _) = on(|a| which(a, o))?; said(match whole(&d, k == "translate_all").await { None => "The reader did not download what this needs.", Some(true) => "Started. It goes on in the background.", Some(false) => "Nothing was left to do." }) }
            k => on(|a| { if a.works.list.is_empty() { return said("Nothing is running.") } for w in a.works.list.clone() { match k { "pause" => w.pause(true), "continue" => w.pause(false), "cancel" => w.cancel(a), _ => {} } } a.ui.live = true; ok(json!(running(a))) }),
        },
        "get_tool" => { let k = text(o, "tool"); if !TOOLS.contains(&k) { return Err("There is no such tool.".into()) } mine(k).await?; said("Downloaded.") }
        "set" => {
            let v = o["value"].as_str().map_or_else(|| o["value"].to_string(), Into::into).to_lowercase();
            let is = matches!(v.as_str(), "on" | "true" | "yes");
            on(|a| {
                match text(o, "setting") {
                    "language" => match v.as_str() { "ne" => set_english(false), "en" => set_english(true), _ => return Err("Only ne or en.") },
                    "theme" => a.state.theme = match v.as_str() { "auto" => Look::Auto, "light" => Look::Light, "dark" => Look::Dark, _ => return Err("Only auto, light or dark.") },
                    "slow_voice" => a.state.slow = is, "online_translation" => a.state.online = is,
                    _ => return Err("There is no such setting."),
                }
                a.state.save(); a.ui.live = true;
                Ok(())
            })?;
            said("Changed.")
        }
        "rename_page" => { on(|a| { let (d, _) = which(a, o)?; *d.title.borrow_mut() = text(o, "title").chars().take(80).collect(); a.docs.save(&d); a.ui.live = true; Ok::<(), Sorry>(()) })?; said("Renamed.") }
        "delete_page" => { let (d, _) = on(|a| which(a, o))?; said(if delete(&d).await { "Deleted." } else { "The reader kept it." }) }
        "board" | "draw" => {
            let b = if let Some(c) = &hands.call { c.board.clone() } else if let Some(m) = &hands.reply { let new = Board::new(on(|a| (a.ui.w - 96.0).min(560.0))); m.board.borrow_mut().get_or_insert(new).clone() } else { return Err("It did not work.".into()) };
            let r = b.change(name, o.clone()).await;
            if let Some(c) = &hands.call { c.open.set(true) }
            on(|a| a.ui.live = true);
            Ok((r, String::new()))
        }
        "end_call" => {
            if let Some(c) = hands.call.clone() { on(|a| { a.tasks.start(async move {
                sleep(900.0).await;
                let mine = move |a: &App| a.teacher.call.as_ref().is_some_and(|x| Rc::ptr_eq(x, &c));
                while on(|a| mine(a) && a.teacher.call.as_ref().is_some_and(|x| *x.state.borrow() == "speaking")) { sleep(300.0).await }
                on(|a| if mine(a) { hang_up(a) });
            }); }) }
            said("Say goodbye.")
        }
        _ => Err("There is no such tool.".into()),
    }
}

/// Asks, and then deletes a document. True when it is gone.
pub async fn delete(d: &Rc<Doc>) -> bool {
    let (tell, told) = once::<()>();
    let sure = Rc::new(Cell::new(false));
    let (s, name) = (sure.clone(), d.name());
    on(|a| a.show(t("page.delete"), move |_| tell.tell(()), move |a| {
        let s = s.clone();
        vec![a.lead(name.clone()), row(10.0, vec![a.button(id("delete yes"), t("delete"), Btn::Danger, None, move |a| { s.set(true); a.close() }), a.button(id("delete no"), t("cancel"), Btn::Plain, None, |a| a.close())])]
    }));
    told.await;
    if !sure.get() { return false }
    on(|a| { if a.page().is_some_and(|p| Rc::ptr_eq(&p.doc, d)) { a.go(View::Pages) } if a.last.as_ref().is_some_and(|l| l.0 == d.id) { a.last = None } a.docs.remove(d); a.ui.live = true });
    true
}

/// Starts reading or translating a whole document, after asking for what it needs. False when nothing was left, None when the
/// reader did not want the download.
pub async fn whole(d: &Rc<Doc>, translate: bool) -> Option<bool> {
    if d.pages().iter().any(|p| !p.read.get()) { while let Some(k) = on(|a| bring::lacks(a, d)) { if !need(k, true).await { return None } } }
    if !translate { return Some(on(|a| work::read_all(a, d))) }
    let s = d.pages().iter().map(|p| p.text()).find(|s| !s.is_empty()).unwrap_or_else(|| d.name());
    let lang = lang_of(&s).await;
    if !can_translate(&lang, true).await { return None }
    Some(on(|a| work::translate_all(a, d)))
}
