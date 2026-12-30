//! Walks through the whole app against the real files of the site, served from this computer. With AANGAN_SHOTS set to a
//! folder it also keeps pictures of every screen.
use aangan::{app::*, docs::{Fresh, Page, Para}, screens::{pages, read::Reading}, sound, store::*, ui::{canvas::Canvas, event, id, Event, Key, Mods}, work::Is};
use std::{cell::RefCell, fs, io::{BufRead, BufReader, Write}, net::TcpListener, path::{Path, PathBuf}, process::{Child, Command, Stdio}, rc::Rc, sync::Arc, thread, time::{Duration, Instant}};

/// The site's files, and one web page with an article.
fn serve() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    thread::spawn(move || for s in l.incoming().flatten() { thread::spawn(move || {
        let mut r = BufReader::new(&s);
        let mut line = String::new();
        r.read_line(&mut line).unwrap();
        let path = line.split(' ').nth(1).unwrap_or("/").trim_start_matches('/').to_string();
        loop { let mut h = String::new(); r.read_line(&mut h).unwrap(); if h.len() < 3 { break } }
        if path == "front" { let l: String = (0..14).map(|i| format!("<a href=\"/story?{i}\">A headline that is long enough {i}</a>")).collect(); let _ = (&s).write_all(b"HTTP/1.0 200 OK\r\nContent-Type: text/html\r\n\r\n").and_then(|_| (&s).write_all(l.as_bytes())); return }
        if path.split('?').next() == Some("story") { let _ = (&s).write_all(b"HTTP/1.0 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n").and_then(|_| (&s).write_all(STORY.as_bytes())); return }
        if path.split('?').next() == Some("translate") { thread::sleep(Duration::from_millis(40)); let _ = (&s).write_all(b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n{\"responseStatus\":200,\"responseData\":{\"translatedText\":\"The house has water and a cloud.\"}}"); return }
        let data = fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../web").join(&path));
        let _ = match data { Ok(d) => (&s).write_all(b"HTTP/1.0 200 OK\r\n\r\n").and_then(|_| (&s).write_all(&d)), Err(_) => (&s).write_all(b"HTTP/1.0 404 Not Found\r\n\r\n") };
    }); });
    at
}

const STORY: &str = "<html><head><title>Rain</title></head><body><nav>Home News</nav><article><h1>Where rain comes from</h1><p>The sun warms the sea and the water turns to vapour. The vapour rises and cools high above the ground.</p><p>Small drops join and make a cloud. When the drops are heavy they fall as rain on the hills and the fields.</p></article></body></html>";

struct Desk { dir: PathBuf, told: Rc<RefCell<Vec<String>>> }
impl Shell for Desk {
    fn open_link(&self, _: &str) {}
    fn pick(&self, photo: bool) -> Vec<PathBuf> { let f = self.dir.join(if photo { "photo.jpg" } else { "paper.pdf" }); if f.exists() { vec![f] } else { vec![] } }
    fn save_as(&self, name: &str) -> Option<PathBuf> { let kind = name.rsplit('.').next().unwrap(); assert!(["txt", "png", "excalidraw"].contains(&kind) && (kind != "txt" || !name.contains(' '))); Some(self.dir.join(format!("saved.{kind}"))) }
    fn notify(&self, s: &str) { self.told.borrow_mut().push(s.into()) }
}

struct Walk { app: App, c: Canvas, scale: f32, start: Instant, tag: String, dir: PathBuf, told: Rc<RefCell<Vec<String>>> }
impl Walk {
    fn new(tag: &str, w: f32, h: f32, scale: f32) -> Walk {
        let dir = std::env::temp_dir().join(format!("aangan-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("state.json"), format!("{{\"app\":\"{}\"}}", std::env::var("AANGAN_LANG").unwrap_or("en".into()))).unwrap();
        let told = Rc::new(RefCell::new(vec![]));
        let mut app = App::new(&dir, Arc::new(|| {}), Rc::new(Desk { dir: dir.clone(), told: told.clone() }));
        app.mirror = format!("{}/", serve());
        aangan::translate::set_endpoint(Some(format!("{}translate", app.mirror)));
        Walk { app, c: Canvas::new((w * scale) as usize, (h * scale) as usize), scale, start: Instant::now(), tag: tag.into(), dir, told }
    }
    fn frame(&mut self) { let now = self.start.elapsed().as_secs_f64() * 1000.0 + 1.0; self.app.work(now); self.app.frame(&mut self.c, self.scale, now); }
    fn wait(&mut self, why: &str, mut ok: impl FnMut(&mut App) -> bool) { let t = Instant::now(); loop { self.frame(); if ok(&mut self.app) { return } assert!(t.elapsed() < Duration::from_secs(25), "waited too long for {why}. It says {:?}. On the screen: {:?}", self.app.note(), self.app.ui.names().iter().map(|n| &n.0).collect::<Vec<_>>()); thread::sleep(Duration::from_millis(8)) } }
    fn rest(&mut self, ms: u64) { let t = Instant::now(); while t.elapsed() < Duration::from_millis(ms) { self.frame(); thread::sleep(Duration::from_millis(10)) } }
    fn tap(&mut self, name: &str) { 
        // What is below the edge is scrolled to, as a person would
        let n = name.to_string(); let t = Instant::now(); let (x, y) = (self.app.ui.w / 2.0, self.app.ui.h * 0.6);
        while self.app.ui.act_of(&n).is_none() && t.elapsed() < Duration::from_secs(12) { if t.elapsed() > Duration::from_millis(500) { event(&mut self.app, Event::Move(x, y)); event(&mut self.app, Event::Wheel(120.0, false)) } self.frame(); thread::sleep(Duration::from_millis(8)) }
        self.wait(name, |a| a.ui.act_of(&n).is_some()); let f = self.app.ui.act_of(name).unwrap(); f(&mut self.app); self.frame() }
    /// A click with the mouse at the middle of something.
    fn click(&mut self, name: &str) { self.rest(700); let r = self.app.ui.names().into_iter().rev().find(|n| n.0 == name).unwrap_or_else(|| panic!("no {name}")).1; let (x, y) = (r.x + r.w / 2.0, r.y + r.h / 2.0); event(&mut self.app, Event::Move(x, y)); event(&mut self.app, Event::Down(x, y, false)); self.frame(); event(&mut self.app, Event::Up(x, y)); self.frame() }
    fn write(&mut self, s: &str) { for c in s.chars() { event(&mut self.app, Event::Char(c)); self.frame() } }
    fn key(&mut self, k: Key) { event(&mut self.app, Event::Key(k, Mods::default())); self.frame(); if k == Key::Escape { self.rest(350) } }
    fn shot(&mut self, name: &str) {
        let Some(to) = std::env::var_os("AANGAN_SHOTS") else { return };
        self.rest(1700);
        fs::create_dir_all(&to).unwrap();
        let f = fs::File::create(Path::new(&to).join(format!("{}-{name}.png", self.tag))).unwrap();
        let mut e = png::Encoder::new(f, self.c.w as u32, self.c.h as u32);
        e.set_color(png::ColorType::Rgb);
        let px: Vec<u8> = self.c.px.iter().flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8]).collect();
        e.write_header().unwrap().write_image_data(&px).unwrap();
    }
    /// The first word of a paragraph.
    fn word(&mut self, n: usize) { self.rest(700); let r = self.app.ui.names().into_iter().filter(|n| n.0.is_empty()).nth(n).expect("a paragraph").1; let (x, y) = (r.x + 20.0, r.y + 18.0); event(&mut self.app, Event::Move(x, y)); event(&mut self.app, Event::Down(x, y, false)); self.frame(); event(&mut self.app, Event::Up(x, y)); self.frame() }
    fn page(&self) -> Rc<Reading> { self.app.page().expect("a page is open") }
    /// Copies a tool's files from the site, as a download would leave them.
    fn has(&mut self, all: &[&str]) {
        self.wait("the list of tools", |a| !a.tools.list.is_empty());
        for t in all { let k = t.to_string(); self.app.go_on(async move { assert!(aangan::work::download(&k).await) }); }
        let all: Vec<String> = all.iter().map(|s| s.to_string()).collect();
        self.wait("the tools", |a| all.iter().all(|t| a.tools.has(t)) && a.works.list.is_empty());
    }
    fn sample(&mut self) { aangan::screens::start::open_sample(&mut self.app); let r = self.page(); self.wait("the page", |_| r.settled()) }
}

fn journey(tag: &str, w: f32, h: f32, scale: f32, night: bool) {
    let mut k = Walk::new(tag, w, h, scale);
    k.app.night = night;
    k.rest(1500); k.shot("01-hello"); k.click(&t("four.sample"));
    assert!(k.app.state.ready);
    let r = k.page();
    k.wait("the page", |_| r.settled());
    k.shot("04-page");
    // The dictionary came inside the program
    assert!(k.app.tools.has("dict"));
    k.word(1); k.wait("the meaning", |a| a.ui.act_of(&t("word.save")).is_some()); k.shot("06-word"); k.tap(&t("word.save")); assert_eq!(k.app.words.list().len(), 1); k.key(Key::Escape);
    // A note, another name, a corrected paragraph, a file
    k.tap(&t("page.note")); k.write("Ask about the clouds"); k.key(Key::Escape); assert_eq!(*r.doc.at(0).note.borrow(), "Ask about the clouds");
    k.tap(&t("page.menu")); k.rest(200); k.shot("07-menu"); k.tap(&t("page.export")); assert!(fs::read_to_string(k.dir.join("saved.txt")).unwrap().contains("[Ask about the clouds]"));
    k.tap(&t("page.menu")); k.tap(&t("page.rename")); k.write(" 2"); k.key(Key::Enter); assert!(r.doc.name().ends_with(" 2"), "{}", r.doc.name());
    r.correct(&mut k.app, 0); k.rest(300); k.app.ui.focus = Some(id("correct")); k.frame(); k.write("!"); k.tap(&t("save")); let d = r.doc.clone(); k.wait("the corrected line", move |_| d.at(0).paras()[0].text.ends_with('!'));
    k.app.close(); k.tap(&t("page.translate")); k.wait("translation on", |a| a.state.both); k.wait("the question", |a| a.sheet() != 0); k.tap(&t("tr.yes")); k.wait("the answer", |a| a.sheet() == 0 && a.state.online); k.shot("08-translate"); k.tap(&t("page.translate")); k.wait("no translation", |a| !a.state.both);
    k.tap(&t("close")); k.shot("09-pages");
    // Text and a link
    k.tap(&t("bring.text")); k.rest(300); k.app.ui.focus = Some(id("write body")); k.frame(); k.write("The hen sits in the yard."); k.shot("10-text"); k.tap(&t("bring.read")); k.wait("the text", |a| a.page().is_some_and(|p| p.settled() && p.doc.from == "text")); k.shot("11-text"); k.key(Key::Escape);
    k.tap(&t("bring.link")); k.rest(300); k.shot("12-link"); let at = format!("{}story", k.app.mirror); k.write(&at); k.key(Key::Enter); k.wait("the article", |a| a.page().is_some_and(|p| p.settled() && p.doc.from == "link")); k.shot("13-article");
    assert!(k.page().doc.name().contains("rain") && !k.page().doc.at(0).text().contains("News"));
    k.key(Key::Escape);
    assert_eq!(k.app.docs.count(), 3);
    k.app.go(View::Words); k.rest(200); k.shot("14-words"); k.app.ui.focus = Some(id("find")); k.write("water"); k.wait("what was found", |a| a.ui.act_of("पानी").is_some()); k.shot("15-find");
    for _ in 0..5 { k.key(Key::Back) }
    k.click(&tf("words.due", &[("n", number(1))])); k.shot("16-practise"); k.tap(&t("words.show")); k.shot("17-shown"); k.tap(&t("words.yes")); k.shot("18-over"); k.tap(&t("done"));
    k.app.go(View::Settings); k.shot("19-settings");
    k.app.go(View::Teacher); k.shot("20-meet");
}
#[test] fn phone_size() { journey("phone", 390.0, 844.0, 2.0, false) }
#[test] fn desktop_size() { journey("wide", 1280.0, 800.0, 1.0, false) }
#[test] fn small_and_dark() { journey("small", 340.0, 600.0, 1.5, true) }

/// The real models: a photo and a PDF are read, heard, read back and translated.
#[test]
fn engines() {
    let mut k = Walk::new("engines", 1280.0, 800.0, 1.0);
    k.has(&["voice", "ear", "eye", "keys", "dict"]);
    k.app.go(View::Pages);
    fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/art/sample.jpg"), k.dir.join("photo.jpg")).unwrap();
    k.app.state.ready = true;
    aangan::camera::OFF.with(|o| o.set(true));
    k.tap(&t("bring.scan")); k.wait("the photo read", |a| a.page().is_some_and(|p| p.settled())); k.shot("photo");
    aangan::camera::OFF.with(|o| o.set(false));
    let r = k.page();
    let s = r.doc.at(0).text(); println!("{s}");
    assert!(s.contains("पानीको चक्र") && s.contains("बादल"), "{s}");
    k.tap(&t("page.listen")); k.wait("the voice", |a| a.ui.act_of(&t("reader.stop")).is_some()); k.rest(900); k.shot("hearing"); k.tap(&t("reader.stop"));
    k.wait("quiet", |a| a.ui.act_of(&t("page.listen")).is_some());
    k.tap(&t("page.translate")); k.wait("the question", |a| a.sheet() != 0); k.tap(&t("tr.yes")); let d = r.doc.clone(); k.wait("the translation", move |_| d.at(0).paras().iter().all(|p| p.tr().is_some())); k.shot("translated");
    println!("{:?}", r.doc.at(0).paras().iter().map(|p| p.tr()).collect::<Vec<_>>());
    // The reading helper listens to the voice as if it were a reader
    let first = r.doc.at(0).paras()[1].text.split_inclusive('।').next().unwrap().to_string();
    let m = aangan::tools::Model::open("voice", &k.app.tools.folder("voice")).unwrap();
    let s = m.say(&first, "ne", 0.9).unwrap();
    *sound::VOICE.lock().unwrap() = Some(s.pcm.chunks_exact(3).flat_map(|c| [((c[0] as i32 + c[1] as i32) / 2) as i16, c[2]]).chain([0; 32000]).collect());
    r.aloud(&mut k.app, 1); k.wait("the answer", |a| a.ui.act_of(&t("again")).is_some()); k.rest(1500); k.shot("aloud");
    // Roman typing
    k.app.go(View::Words); k.frame(); k.tap(&t("write.roman")); k.rest(400); k.app.ui.focus = Some(id("find")); k.write("ghar"); k.wait("choices", |a| a.ui.act_of("घर").is_some()); k.shot("roman"); k.tap("घर"); k.wait("the word", |a| a.ui.edits[&id("find")].text == "घर");
    // A PDF, where the test was given a PDFium for this system
    let Some(lib) = std::env::var_os("AANGAN_PDFIUM") else { return println!("no PDFium, so no PDF") };
    k.has(&["pdf"]); fs::copy(lib, k.app.tools.folder("pdf").join("pdfium.dll")).unwrap();
    let page = |n: usize, s: &str| format!("{} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Resources<</Font<</F 9 0 R>>>>/Contents {} 0 R>>endobj\n{} 0 obj<</Length {}>>stream\n{s}\nendstream endobj\n", n, n + 1, n + 1, s.len());
    fs::write(k.dir.join("paper.pdf"), format!("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>endobj\n{}{}9 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF", page(3, "BT /F 28 Tf 30 120 Td (The water cycle) Tj ET"), page(5, "BT /F 28 Tf 30 120 Td (Rain and clouds) Tj ET"))).unwrap();
    k.app.state.both = false; k.app.go(View::Pages); k.tap(&t("bring.file")); k.wait("the PDF", |a| a.page().is_some_and(|p| p.settled() && p.doc.from == "pdf")); k.shot("pdf");
    assert!(k.page().doc.at(0).text().contains("water"), "{}", k.page().doc.at(0).text());
    k.key(Key::Right); k.wait("the next page", |a| a.page().is_some_and(|p| p.n() == 1 && p.settled())); assert!(k.page().doc.at(1).text().contains("Rain"));
}

/// Long work goes on while the reader is elsewhere: it can wait, go on and be given up.
/// Without the site's mirror, as a reader has it: translation is only over the internet.
#[test]
fn published() {
    let mut k = Walk::new("published", 390.0, 844.0, 2.0);
    k.app.mirror.clear(); k.app.state.online = false; k.app.state.ready = true;
    for id in ["voice", "ear", "eye", "keys", "dict"] { assert!(k.app.offers(id), "{id}"); }
    k.app.go(View::Pages); let asked = Rc::new(RefCell::new(vec![]));
    // The reader is asked before a text goes to the internet, and a no is a no
    for answer in ["tr.no", "tr.yes"] { let a = asked.clone(); k.app.go_on(async move { let r = aangan::ui::parts::can_translate("ne", false).await; a.borrow_mut().push(r) }); k.wait("the question", |a| a.sheet() != 0); k.shot(answer); k.tap(&t(answer)); let a = asked.clone(); let n = if answer == "tr.no" { 1 } else { 2 }; k.wait("the answer", move |_| a.borrow().len() == n); }
    assert_eq!(*asked.borrow(), [false, true]);
    assert!(k.app.state.online && k.app.sheet() == 0); k.shot("translate");
}

#[test]
fn work() {
    let mut k = Walk::new("work", 390.0, 844.0, 2.0);
    k.has(&["dict"]);
    k.app.state.ready = true; k.app.state.online = true;
    // Downloads stop and go on where they were
    k.app.go(View::Settings); k.app.go_on(async { aangan::work::download("ear").await; });
    k.wait("some of it", |a| a.works.list.first().is_some_and(|w| w.done.get() > 0.02));
    k.tap(&t("job.pause")); k.rest(300); let at = k.app.works.list[0].done.get(); k.shot("download"); k.rest(400); assert!(k.app.works.list[0].done.get() - at < 0.02 && k.app.works.list[0].state.get() == Is::Paused);
    k.tap(&t("job.continue")); k.wait("all of it", |a| a.tools.has("ear"));
    let paras = |n: usize| (0..6).map(|i| Rc::new(Para { text: format!("यो पाना {n} को वाक्य {i} हो। हामी पानीको बारेमा पढ्छौँ।"), ..Para::default() })).collect::<Vec<_>>();
    let doc = k.app.docs.add(Fresh { title: "लामो किताब".into(), from: "text", pages: (0..3).map(|n| Page::written(paras(n))).collect(), ..Fresh::default() }).unwrap();
    pages::show(&mut k.app, &doc, None); k.rest(300);
    k.tap(&t("page.menu")); k.tap(&t("page.translateall")); k.wait("the work", |a| a.works.list.first().is_some_and(|w| w.done.get() > 0.1));
    k.app.go(View::Pages); k.shot("translating"); k.tap(&t("job.pause")); k.rest(1500); let at = k.app.works.list[0].done.get(); k.rest(700); assert_eq!(k.app.works.list[0].done.get(), at); k.shot("paused"); k.tap(&t("job.continue"));
    k.wait("the end", |a| a.works.list.is_empty());
    assert!(doc.pages().iter().all(|p| p.paras().iter().all(|x| x.tr().is_some())));
    assert!(k.told.borrow().iter().any(|s| s.contains("लामो किताब")), "{:?}", k.told.borrow());
    // Given up half way
    let other = k.app.docs.add(Fresh { title: "अर्को".into(), from: "text", pages: (0..3).map(|n| Page::written(paras(n + 5))).collect(), ..Fresh::default() }).unwrap();
    aangan::work::translate_all(&mut k.app, &other); k.wait("the work", |a| a.works.list.first().is_some_and(|w| w.done.get() > 0.1)); k.tap(&t("job.cancel")); k.wait("nothing", |a| a.works.list.is_empty());
    assert!(other.at(2).paras().iter().any(|x| x.tr().is_none()));
}

/// Something that speaks like Google's service. Node runs it.
struct Fake { child: Child, out: BufReader<std::process::ChildStdout> }
impl Fake {
    fn new() -> (Fake, serde_json::Value) {
        let mut child = Command::new("node").arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/gemini.cjs")).arg("0").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().expect("node");
        let out = BufReader::new(child.stdout.take().unwrap());
        let mut f = Fake { child, out };
        let at = f.line();
        (f, at)
    }
    fn line(&mut self) -> serde_json::Value { let mut s = String::new(); self.out.read_line(&mut s).unwrap(); serde_json::from_str(&s).unwrap_or_else(|_| panic!("{s}")) }
    fn say(&mut self, s: &str) { writeln!(self.child.stdin.as_mut().unwrap(), "{s}").unwrap() }
    fn seen(&mut self) -> serde_json::Value { self.say("[\"seen\"]"); self.line() }
}
impl Drop for Fake { fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); } }

/// A sentence in our own voice, as a microphone would give it.
fn speech(s: &str) -> Vec<i16> {
    let m = aangan::tools::Model::open("voice", &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/models/voice")).unwrap();
    m.say(s, "ne", 0.9).unwrap().pcm.chunks_exact(3).flat_map(|c| [((i32::from(c[0]) + i32::from(c[1])) / 2) as i16, c[2]]).chain([0; 32000]).collect()
}

fn teacher(tag: &str, w: f32, h: f32, scale: f32, night: bool) {
    let (mut g, at) = Fake::new();
    sound::VOICE.lock().unwrap().get_or_insert_with(|| vec![0; 1024]); sound::PACE.store(64, std::sync::atomic::Ordering::Relaxed);
    let mut k = Walk::new(tag, w, h, scale);
    k.app.night = night;
    k.app.teacher.live = at["live"].as_str().map(Into::into); k.app.teacher.chat = at["chat"].as_str().map(Into::into);
    k.has(&["dict"]);
    k.sample(); k.app.go(View::Teacher);
    // The key: a wrong one, then a good one
    k.tap(&t("teacher.setup.start")); k.rest(300); k.shot("1-setup"); k.app.ui.focus = Some(id("key")); k.write("wrong-key-wrong-key-wrong"); k.tap(&t("teacher.adult")); k.tap(&t("teacher.save"));
    k.wait("the refusal", |a| a.ui.act_of(&t("teacher.save")).is_some()); k.shot("2-wrong"); assert!(!k.app.teacher.ready());
    k.app.ui.focus = Some(id("key")); event(&mut k.app, Event::Key(Key::Letter('A'), Mods { ctrl: true, shift: false })); k.write("AIza-not-a-real-key-0000000"); k.key(Key::Enter); k.wait("the key", |a| a.teacher.ready()); k.shot("3-hello");
    // In writing: it looks, draws on the board and answers
    assert!(matches!(&*k.app.view(), View::Teacher)); k.tap(&t("teacher.do1")); assert!(matches!(&*k.app.view(), View::Chat)); k.wait("the answer", |a| a.teacher.answer.is_none() && a.teacher.thread.len() == 2); k.shot("4-chat");
    let last = k.app.teacher.thread[1].clone(); assert!(last.text.borrow().contains("vapour") && last.board.borrow().as_ref().unwrap().some(), "{}", last.text.borrow());
    let turn = k.app.ui.edits.keys().next().copied(); k.app.ui.focus = turn; k.write("And hail?"); k.key(Key::Enter); k.wait("the second answer", |a| a.teacher.answer.is_none() && a.teacher.thread.len() == 4);
    // A chat has a screen of its own; Habre's screen lists it, and a new one leaves it there
    k.tap(&t("back")); assert!(matches!(&*k.app.view(), View::Teacher)); assert_eq!(k.app.teacher.chats().len(), 1); k.shot("4-home"); k.tap(&t("teacher.new")); assert!(k.app.teacher.thread.is_empty() && k.app.teacher.chats().len() == 1); k.shot("4-new"); k.tap(&t("back"));
    let id1 = k.app.teacher.chats()[0].id; aangan::teacher::open_chat(&mut k.app, id1); assert_eq!(k.app.teacher.thread.len(), 4);
    k.tap(&t("teacher.options")); k.rest(300); k.shot("5-options"); k.key(Key::Escape); k.app.go(View::Chat);
    // A call
    k.tap(&t("teacher.call")); k.wait("the call", |a| a.teacher.call.as_ref().is_some_and(|c| *c.state.borrow() == "thinking"));
    g.say("[\"speak\",\"Hello. What are you reading today?\",2]"); k.wait("its voice", |a| a.teacher.call.as_ref().is_some_and(|c| c.voice() > 0.1)); k.shot("6-call");
    // Two tools at once write on one board
    g.say(r#"["use","board",{"title":"The water cycle","lines":"1. The sun warms the sea\n= 100/2 = 50\n! Rain falls"}]"#); g.say(r#"["use","draw",{"kind":"cycle","rows":"(sun) Sun -> (water) Vapour -> (cloud) Cloud -> (rain) Rain"}]"#);
    k.wait("the board", |a| a.teacher.call.as_ref().is_some_and(|c| { let s = c.board.spoken(); s.contains("Rain falls") && s.contains("Vapour") })); k.rest(4700); k.shot("7-board");
    // The reader draws, Habre sees it, and it can be taken back
    let before = g.seen()["pictures"].as_u64().unwrap();
    k.tap(&t("board.pen")); k.tap(&t("board.ink.red")); k.rest(300);
    let spoken = k.app.teacher.call.as_ref().unwrap().board.spoken(); let r = k.app.ui.names().into_iter().find(|n| n.0 == spoken).unwrap().1;
    event(&mut k.app, Event::Down(r.x + 60.0, r.y + 60.0, false)); for n in 1..20 { event(&mut k.app, Event::Move(r.x + 60.0 + n as f32 * r.w / 40.0, r.y + 60.0 + 30.0 * (n as f32 / 3.0).sin())); k.frame() } event(&mut k.app, Event::Up(r.x + 60.0 + r.w / 2.0, r.y + 60.0));
    k.wait("the stroke", |a| a.teacher.call.as_ref().unwrap().board.mine() == 1); k.shot("7-pen"); { let g = std::cell::RefCell::new(&mut g); k.wait("he sees what was drawn", |_| g.borrow_mut().seen()["pictures"].as_u64().unwrap() > before); }
    k.tap(&t("board.undo")); k.wait("it is gone", |a| a.teacher.call.as_ref().unwrap().board.mine() == 0); k.tap(&t("board.done")); k.tap(&t("board.bigger")); k.shot("7-big"); k.tap(&t("board.smaller"));
    k.tap(&t("board.save")); k.rest(300); k.tap(&t("board.picture")); assert!(fs::read(k.dir.join("saved.png")).unwrap().len() > 9000);
    if let Some(to) = std::env::var_os("AANGAN_SHOTS") { let _ = fs::copy(k.dir.join("saved.png"), Path::new(&to).join(format!("{}-saved.png", k.tag))); }
    k.tap(&t("board.save")); k.rest(300); k.tap(&t("board.file")); let f = k.dir.join("saved.excalidraw"); k.wait("the file", |_| f.exists()); k.rest(200); assert!(fs::read_to_string(&f).unwrap().contains("excalidraw"));
    k.tap(&t("board.look")); k.rest(500); assert!(g.seen()["texts"].as_array().unwrap().iter().any(|t| t.as_str().unwrap().contains("board")));
    k.tap(&t("call.camera")); k.wait("the camera", |a| a.teacher.call.as_ref().is_some_and(|c| !c.eye.borrow().is_empty())); k.rest(1500); k.shot("8-camera"); k.tap(&t("call.camera"));
    // It uses the app while the reader looks on, and the call goes on beside every screen
    let id = k.app.docs.list()[0].id.clone(); g.say(&format!(r#"["use","open_page",{{"id":"{id}"}}]"#)); k.wait("the page", |a| a.page().is_some_and(|p| p.settled())); assert!(k.app.teacher.call.is_some());
    g.say(r#"["use","show",{"paragraph":2,"words":"समुद्रको पानी"}]"#); g.say("[\"speak\",\"Look at these words. The water of the sea.\",1]"); k.rest(1200); k.shot("9-show");
    g.say(r#"["use","save_word",{"word":"बादल","meaning":"cloud"}]"#); k.wait("the word", |a| a.words.has("बादल"));
    g.say(r#"["use","nothing_like_this",{}]"#);
    // Our own voice and ear, headlines from a front page, a file, and the print in front of the camera
    macro_rules! answers { ($w:expr) => { { let g = std::cell::RefCell::new(&mut g); move |_: &mut App| g.borrow_mut().seen()["tools"].to_string().contains($w) } } }
    k.has(&["voice", "ear", "eye"]);
    g.say(r#"["use","say",{"text":"नमस्ते। Good morning."}]"#); k.rest(300); k.wait("what was said", answers!("Said."));
    g.say(&format!(r#"["use","open_link",{{"address":"{}front"}}]"#, k.app.mirror)); k.wait("the headlines", |a| a.sheet() != 0); k.rest(500); k.shot("9-found");
    g.say(r#"["use","open_link",{"result":3}]"#); k.wait("the article", |a| a.sheet() == 0 && a.page().is_some_and(|p| p.settled() && p.doc.from == "link"));
    // The tests share one microphone, so only one of them speaks into it
    if night { g.say(r#"["use","listen",{"expected":"पानी पर्छ"}]"#); k.wait("our ear", |a| a.teacher.call.as_ref().unwrap().ear.borrow().is_some()); *sound::VOICE.lock().unwrap() = Some(speech("पानी पर्छ ।")); k.wait("the words", answers!("\"heard\"")); assert!(g.seen()["tools"].to_string().contains("\"clear\":\"पानी"), "{}", g.seen()["tools"]); }
    g.say(r#"["use","camera",{"on":true}]"#); k.wait("the question", |a| a.sheet() != 0); k.rest(400); k.shot("9-camera"); k.tap(&t("ask.camera.on")); k.wait("the camera", answers!("The camera is on."));
    let n = k.app.docs.count(); g.say(r#"["use","scan",{}]"#); k.wait("an honest answer", answers!("No print could be read")); assert_eq!(k.app.docs.count(), n);
    g.say(r#"["use","camera",{"on":false}]"#); k.wait("the camera is off", |a| !a.teacher.call.as_ref().unwrap().camera.get());
    fs::copy(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/art/sample.jpg"), k.dir.join("photo.jpg")).unwrap(); g.say(r#"["use","scan",{}]"#); k.wait("the question", |a| a.sheet() != 0); k.tap(&t("ask.choose")); k.wait("the photo", |a| a.docs.count() == n + 1 && a.page().is_some_and(|p| p.settled() && p.doc.from == "scan" && p.doc.at(0).text().contains("पोखरी"))); assert_eq!(k.app.docs.count(), n + 1);
    k.tap(&t("call.mute")); assert!(k.app.teacher.call.as_ref().unwrap().muted.get()); k.rest(300);
    let seen = g.seen(); assert!(seen["sound"].as_u64().unwrap() > 3 && seen["pictures"].as_u64().unwrap() >= 1, "{seen}"); assert!(seen["tools"].as_array().unwrap().len() >= 4, "{}", seen["tools"]);
    k.tap(&t("call.back")); assert!(matches!(&*k.app.view(), View::Call)); k.tap(&t("call.write")); k.rest(300); k.write("Thank you"); k.tap(&t("teacher.send")); k.rest(400); assert_eq!(g.seen()["texts"].as_array().unwrap().last().unwrap(), "Thank you");
    // A lost line is found again
    g.say("[\"drop\"]"); k.rest(300); k.wait("the line again", |a| a.teacher.call.as_ref().is_some_and(|c| !matches!(c.state.borrow().as_str(), "connecting" | "again"))); assert!(g.seen()["setups"].as_array().unwrap().len() >= 2);
    k.tap(&t("call.end")); k.wait("the end", |a| a.teacher.call.is_none()); assert!(matches!(&*k.app.view(), View::Teacher | View::Chat)); k.shot("10-after");
    assert!(k.app.teacher.thread.len() > 4 && k.app.teacher.used["models"].as_object().unwrap().len() == 2, "{}", k.app.teacher.used);
    // What was said is there the next time
    let again = App::new(&k.dir, Arc::new(|| {}), Rc::new(Desk { dir: k.dir.clone(), told: Rc::default() })); assert!(again.teacher.ready() && again.teacher.thread.len() == k.app.teacher.thread.len());
}
#[test] fn teacher_phone() { teacher("call", 390.0, 844.0, 2.0, false) }
#[test] fn teacher_wide() { teacher("callwide", 1280.0, 800.0, 1.0, true) }

/// A frame has to be quick, also with a long page.
#[test]
fn speed() {
    let mut k = Walk::new("speed", 1280.0, 800.0, 1.0);
    let line = "घामले तताएपछि खोला, पोखरी र समुद्रको पानी बाफ बन्छ। बाफ माथि गएर चिसिन्छ र स-साना थोपा बन्छन्।";
    let doc = k.app.docs.add(Fresh { title: "Long".into(), from: "text", pages: vec![Page::written((0..60).map(|_| Rc::new(Para { text: line.into(), ..Para::default() })).collect())], ..Fresh::default() }).unwrap();
    k.has(&["dict"]); pages::show(&mut k.app, &doc, None); k.rest(1500);
    let t0 = Instant::now();
    for i in 0..60 { event(&mut k.app, Event::Move(600.0, 500.0)); event(&mut k.app, Event::Wheel(if i % 2 == 0 { 90.0 } else { -60.0 }, false)); k.frame() }
    println!("one frame of a long page: {:.1} ms", t0.elapsed().as_secs_f64() * 1000.0 / 60.0);
}

#[test]
fn scan_and_append() {
    let raw = aangan::ui::image::decode(&fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/art/sample.jpg")).unwrap()).unwrap();
    aangan::camera::SAMPLE.with(|s| *s.borrow_mut() = Some((raw.w, raw.h, raw.rgba)));
    aangan::camera::OFF.with(|o| o.set(false));

    let mut k = Walk::new("scan", 1280.0, 800.0, 1.0);
    k.app.state.ready = true;
    k.app.go(View::Pages);
    // 1. Live webcam scan: capture 3 pages, remove 1, confirm Done, 2
    k.tap(&t("bring.scan"));
    k.wait("camera preview", |a| matches!(&*a.view(), View::Scan(s) if s.active() && s.ready()));
    for want in 1..=3 {
        k.tap(&t("scan.take"));
        k.wait("captured page", move |a| matches!(&*a.view(), View::Scan(s) if s.count() == want));
    }
    k.tap(&tf("scan.remove", &[("n", number(2))]));
    k.wait("removed page", |a| matches!(&*a.view(), View::Scan(s) if s.count() == 2));
    k.shot("wide-light-en");
    k.tap(&tf("scan.done", &[("n", number(2))]));
    k.wait("saved scan doc", |a| a.page().is_some_and(|p| p.doc.from == "scan" && p.doc.count() == 2 && p.n() == 0));
    k.wait("ocr sheet", |a| a.sheet() > 0);
    k.key(Key::Escape);

    // 2. More menu on scan doc shows Scan more pages; append 2 pages and land on first added page (index 2)
    k.tap(&t("page.menu"));
    k.wait("scan more menu item", |a| a.ui.act_of(&t("page.more")).is_some());
    k.tap(&t("page.more"));
    k.wait("append scanner preview", |a| matches!(&*a.view(), View::Scan(s) if s.active() && s.ready() && s.doc.is_some()));
    for want in 1..=2 {
        k.tap(&t("scan.take"));
        k.wait("captured append page", move |a| matches!(&*a.view(), View::Scan(s) if s.count() == want));
    }
    k.tap(&tf("scan.done", &[("n", number(2))]));
    k.wait("appended pages", |a| a.page().is_some_and(|p| p.doc.count() == 4 && p.n() == 2));
    k.wait("ocr sheet 2", |a| a.sheet() > 0);
    k.key(Key::Escape);
    let doc_id = k.page().doc.id.clone();
    assert!(k.app.docs.picture(&k.page().doc, 2).exists());
    assert!(k.app.docs.picture(&k.page().doc, 3).exists());
    assert_eq!(aangan::docs::Docs::load(&k.dir).find(&doc_id).unwrap().count(), 4);

    // 3. Camera lifecycle: minimize drops camera, restore resumes it, Escape closes and drops camera
    k.tap(&t("page.menu"));
    k.tap(&t("page.more"));
    k.wait("scanner active", |a| matches!(&*a.view(), View::Scan(s) if s.active()));
    let scanner = match &*k.app.view() { View::Scan(s) => s.clone(), _ => panic!("expected Scan") };
    k.app.hidden(true);
    assert!(!scanner.active(), "camera must drop on minimize");
    k.app.hidden(false);
    assert!(scanner.active(), "camera should resume when window returns");
    k.key(Key::Escape);
    assert!(!scanner.active(), "camera must drop on Escape");
    assert!(k.app.page().is_some());

    // 4. Non-scan documents omit Scan more pages from More menu
    let text_doc = k.app.docs.add(Fresh { title: "Note".into(), from: "text", pages: vec![Page::written(vec![Rc::new(Para { text: "Hello".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    pages::show(&mut k.app, &text_doc, None);
    k.wait("text doc", |a| a.page().is_some_and(|p| p.doc.from == "text" && p.settled()));
    k.tap(&t("page.menu"));
    k.wait("rename in menu", |a| a.ui.act_of(&t("page.rename")).is_some());
    assert!(k.app.ui.act_of(&t("page.more")).is_none(), "text doc must omit Scan more pages");
    k.key(Key::Escape);

    // 5. No-camera fallback for both Scan pages and Scan more pages
    fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/art/sample.jpg"), k.dir.join("photo.jpg")).unwrap();
    aangan::camera::OFF.with(|o| o.set(true));
    k.app.go(View::Pages);
    k.tap(&t("bring.scan"));
    k.wait("fallback new scan", |a| a.page().is_some_and(|p| p.doc.from == "scan" && p.doc.count() == 1));
    assert_eq!(k.app.note(), Some(t("scan.denied").as_str()));
    k.wait("ocr sheet 3", |a| a.sheet() > 0);
    k.key(Key::Escape);
    let fallback_doc = k.page().doc.clone();
    k.tap(&t("page.menu"));
    k.tap(&t("page.more"));
    k.wait("fallback append", move |a| a.page().is_some_and(|p| Rc::ptr_eq(&p.doc, &fallback_doc) && p.doc.count() == 2 && p.n() == 1));
    assert_eq!(k.app.note(), Some(t("scan.denied").as_str()));
    aangan::camera::OFF.with(|o| o.set(false));

    // 6. Visual verification screenshots across sizes, themes, and languages
    if std::env::var_os("AANGAN_SHOTS").is_some() {
        let was_en = english();
        for (tag, w, h, scale, night, en) in [
            ("scan-wide-dark-en", 1280.0, 800.0, 1.0, true, true),
            ("scan-small-light-en", 340.0, 600.0, 1.5, false, true),
            ("scan-small-dark-ne", 340.0, 600.0, 1.5, true, false),
        ] {
            let mut s = Walk::new(tag, w, h, scale);
            s.app.night = night;
            set_english(en);
            s.app.state.ready = true;
            s.app.go(View::Pages);
            s.tap(&t("bring.scan"));
            s.wait("preview", |a| matches!(&*a.view(), View::Scan(sc) if sc.active() && sc.ready()));
            for want in 1..=2 {
                s.tap(&t("scan.take"));
                s.wait("shot", move |a| matches!(&*a.view(), View::Scan(sc) if sc.count() == want));
            }
            s.shot("view");
            s.key(Key::Escape);
        }
        set_english(was_en);
    }
    aangan::camera::SAMPLE.with(|s| *s.borrow_mut() = None);
}

/// Library search, source filters, sort toggle, and reset on Pages.
#[test]
fn library_search_filter_sort() {
    let mut k = Walk::new("library", 1280.0, 800.0, 1.0);
    k.app.state.ready = true;
    let d1 = k.app.docs.add(Fresh { title: "Zebra Scan".into(), from: "scan", pages: vec![Page::written(vec![Rc::new(Para { text: "जलचक्र विज्ञान पाठ".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    let d2 = k.app.docs.add(Fresh { title: "Alpha PDF".into(), from: "pdf", pages: vec![Page::written(vec![Rc::new(Para { text: "Photosynthesis uses sunlight".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    let d3 = k.app.docs.add(Fresh { title: "Canals".into(), from: "link", source: Some("https://example.edu.np/irrigation".into()), pages: vec![Page::written(vec![Rc::new(Para { text: "Water flows to fields".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    k.app.go(View::Pages);
    k.wait("initial list", |a| a.library.ids.as_ref().is_some_and(|ids| ids.len() == 3));
    assert_eq!(k.app.library.from, "all");
    assert_eq!(k.app.library.sort, "recent");
    // Sort A-Z
    assert!(k.app.ui.act_of(&t("pages.sort.az")).is_none()); // the tools for looking wait behind one sign
    k.tap(&t("pages.search"));
    k.tap(&t("pages.sort.az"));
    k.wait("A-Z order", |a| a.library.ids.as_deref() == Some(&[d2.id.clone(), d3.id.clone(), d1.id.clone()][..]));
    // Filter PDFs
    k.tap(&t("pages.filter.pdf"));
    k.wait("PDF filter", |a| a.library.ids.as_deref() == Some(&[d2.id.clone()][..]));
    // Search body keyword that does not match PDF -> empty state + reset
    k.app.ui.focus = Some(id("pages search"));
    k.write("irrigation");
    k.wait("empty state", |a| a.library.ids.as_ref().is_some_and(Vec::is_empty) && a.ui.act_of(&t("pages.reset")).is_some());
    k.tap(&t("pages.reset"));
    k.wait("reset restores all", |a| a.library.ids.as_ref().is_some_and(|ids| ids.len() == 3) && a.library.from == "all" && a.library.sort == "recent");
    // Search by Nepali body text
    k.app.ui.focus = Some(id("pages search"));
    k.write("जलचक्र");
    k.wait("Nepali body match", |a| a.library.ids.as_deref() == Some(&[d1.id.clone()][..]));
}

/// Every screen with something on it, for the eye. AANGAN_SIZE is width, height, scale and a d for dark; AANGAN_LANG is en or ne.
#[test]
fn looks() {
    let Some(size) = std::env::var("AANGAN_SIZE").ok() else { return };
    let p: Vec<&str> = size.split('x').collect();
    let n = |i: usize| p[i].parse::<f32>().unwrap();
    let mut k = Walk::new(&format!("{size}-{}", std::env::var("AANGAN_LANG").unwrap_or("en".into())), n(0), n(1), n(2));
    k.app.night = p.get(3) == Some(&"d");
    k.app.mirror.clear();
    k.shot("01-start");
    k.app.state.ready = true; k.app.go(View::Pages); k.shot("02-home");
    k.app.go(View::Words); k.shot("03-words-empty");
    k.app.go(View::Teacher); k.shot("04-meet"); k.tap(&t("teacher.setup.start")); k.shot("05-setup"); k.app.close();
    aangan::screens::start::open(&mut k.app, 1); k.app.state.both = false; k.rest(200); k.shot("06-text"); let r = k.page(); k.tap(&t("page.translate")); k.wait("translation", |a| a.state.both); r.hear(&mut k.app, 0, 0); k.shot("07-both");
    aangan::screens::start::open(&mut k.app, 0); k.wait("the page", |a| a.page().is_some_and(|p| p.settled())); k.shot("08-page"); k.app.state.both = false; k.rest(100);
    k.word(1); k.wait("the word", |a| a.ui.act_of(&t("word.save")).is_some()); k.shot("09-word"); k.app.close(); k.rest(300);
    k.rest(300); let q = k.app.ui.names().into_iter().filter(|n| n.0.is_empty()).nth(1).unwrap().1; event(&mut k.app, Event::Menu(Some((q.x + 20.0, q.y + 18.0)))); assert!(k.app.has_menu()); k.shot("10-at-hand"); k.key(Key::Escape); assert!(!k.app.has_menu());
    k.tap(&t("page.menu")); k.shot("11-more"); k.app.close();
    k.app.docs.add(Fresh { title: "बिहानको टिपोट".into(), from: "text", pages: vec![Page::written(vec![Rc::new(Para { text: "आज बिहान आँगनमा घाम लाग्यो। हामीले फूलमा पानी हाल्यौँ र कथा पढ्यौँ।".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    k.app.docs.add(Fresh { title: "How bees find their way home".into(), from: "link", pages: vec![Page::written(vec![Rc::new(Para { text: "Bees remember where the sun stands and what the ground looks like. They fly in small loops before they leave, and learn the way.".into(), ..Para::default() })])], ..Fresh::default() }).unwrap();
    k.app.go(View::Pages); k.shot("12-home-docs"); { let (x, y) = (k.app.ui.w * 0.6, k.app.ui.h * 0.7); event(&mut k.app, Event::Move(x, y)); event(&mut k.app, Event::Wheel(4000.0, false)); } k.shot("13-home-end");
    k.tap(&t("pages.search")); k.shot("14-search");
    for (i, (w, m)) in [("बादल", "cloud"), ("समुद्र", "sea; ocean"), ("थोपा", "drop"), ("चिसो", "cold"), ("vapour", "बाफ, वाष्प"), ("खोला", "river; stream")].into_iter().enumerate() { k.app.words.add(aangan::docs::Word { word: w.into(), means: m.into(), sentence: "धेरै थोपा मिलेर बादल बन्छ।".into(), ..Default::default() }); for _ in 0..i { k.app.words.answer(w, true) } }
    k.app.go(View::Words); k.shot("15-words"); k.app.ui.focus = Some(id("find")); k.write("water"); k.wait("what was found", |a| a.ui.act_of("पानी").is_some()); k.shot("16-find");
    aangan::screens::words::begin(&mut k.app); k.shot("17-practise"); if k.app.ui.act_of(&t("words.show")).is_some() { k.tap(&t("words.show")); k.shot("18-shown"); k.tap(&t("words.yes")); if k.app.ui.act_of(&t("done")).is_some() { k.shot("19-over") } }
    k.app.go(View::Settings); k.shot("20-settings"); { let (x, y) = (k.app.ui.w * 0.6, k.app.ui.h * 0.6); event(&mut k.app, Event::Move(x, y)); event(&mut k.app, Event::Wheel(500.0, false)); } k.shot("21-settings-end");
    k.app.go(View::Pages); aangan::screens::pages::ask_text(&mut k.app); k.shot("22-write"); k.app.back(); aangan::screens::pages::ask_link(&mut k.app); k.shot("23-link"); k.app.close();
    fs::create_dir_all(k.dir.join("teacher")).unwrap();
    k.app.teacher.keep_key("AIza-not-a-real-key-0000000");
    fs::write(k.dir.join("teacher/thread.json"), serde_json::json!({"all": [{"who": "me", "text": "How is a cloud made?"}, {"who": "teacher", "text": "Your page says it in **three steps**.\n- The sun warms the sea\n- Vapour rises and cools\n- Small drops join into a cloud"}]}).to_string()).unwrap();
    fs::write(k.dir.join("teacher/chats.json"), serde_json::json!([{"id": 2, "thread": [{"who": "me", "text": "३/४ र १/२ मा कुन ठूलो हो?", "spoken": true}, {"who": "teacher", "text": "राम्रो प्रश्न। दुवैलाई चार भागमा बाँडौँ।"}]}, {"id": 1, "thread": [{"who": "me", "text": "Test me on my saved words"}, {"who": "teacher", "text": "First word: वर्षा. What does it mean?"}]}]).to_string()).unwrap();
    k.app.teacher = aangan::teacher::Teach::load(&k.dir); aangan::teacher::Teach::begin(&mut k.app);
    k.app.go(View::Teacher); k.rest(500); k.shot("24-teacher"); k.app.go(View::Chat); k.shot("25-chat"); k.app.back(); aangan::teacher::fresh(&mut k.app); assert_eq!(k.app.teacher.chats().len(), 3); k.app.go(View::Chat); k.shot("26-chat-new"); k.app.back(); k.tap(&t("teacher.options")); k.shot("27-options");
}
