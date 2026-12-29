//! Walks through the whole app against the real files of the site, served from this computer. With AANGAN_SHOTS set to a
//! folder it also keeps pictures of every screen.
use aangan::{app::*, books::Book, screens::reader, sound, store::*, ui::{canvas::Canvas, event, id, Event, Key, Mods}};
use std::{fs, io::{BufRead, BufReader, Write}, net::TcpListener, path::{Path, PathBuf}, rc::Rc, sync::Arc, thread, time::{Duration, Instant}};

/// The site's files, and a small school server that keeps what is sent to it.
fn serve() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    thread::spawn(move || for s in l.incoming().flatten() { thread::spawn(move || {
        let mut r = BufReader::new(&s);
        let mut line = String::new();
        r.read_line(&mut line).unwrap();
        let path = line.split(' ').nth(1).unwrap_or("/").trim_start_matches('/').to_string();
        let mut length = 0;
        loop { let mut h = String::new(); r.read_line(&mut h).unwrap(); if h.len() < 3 { break } if let Some(n) = h.strip_prefix("Content-Length: ") { length = n.trim().parse().unwrap() } }
        if length > 0 { let mut b = vec![0; length]; std::io::Read::read_exact(&mut r, &mut b).unwrap(); (&s).write_all(if b.starts_with(b"PK") { b"HTTP/1.0 201 Created\r\n\r\n" } else { b"HTTP/1.0 400 Bad\r\n\r\n" }).unwrap(); return }
        let data = fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../web").join(&path));
        let _ = match data { Ok(d) => (&s).write_all(b"HTTP/1.0 200 OK\r\n\r\n").and_then(|_| (&s).write_all(&d)), Err(_) => (&s).write_all(b"HTTP/1.0 404 Not Found\r\n\r\n") };
    }); });
    at
}

struct Desk(PathBuf);
impl Shell for Desk {
    fn open_link(&self, _: &str) {}
    fn pick(&self, photo: bool) -> Option<PathBuf> { Some(self.0.join(if photo { "photo" } else { "shared.aangan" })) }
    fn save_as(&self, name: &str) -> Option<PathBuf> { assert!(name.ends_with(".aangan") && !name.contains(' ')); Some(self.0.join("shared.aangan")) }
}

struct Walk { app: App, c: Canvas, scale: f32, start: Instant, tag: String }
impl Walk {
    fn new(tag: &str, w: f32, h: f32, scale: f32) -> Walk {
        let dir = std::env::temp_dir().join(format!("aangan-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("state.json"), format!("{{\"app\":\"en\",\"server\":\"{}\"}}", serve())).unwrap();
        let app = App::new(&dir, Arc::new(|| {}), Rc::new(Desk(dir.clone())));
        Walk { app, c: Canvas::new((w * scale) as usize, (h * scale) as usize), scale, start: Instant::now(), tag: tag.into() }
    }
    fn frame(&mut self) { self.app.work(); let now = self.start.elapsed().as_secs_f64() * 1000.0 + 1.0; self.app.frame(&mut self.c, self.scale, now); }
    fn wait(&mut self, why: &str, ok: impl Fn(&mut App) -> bool) { let t = Instant::now(); loop { self.frame(); if ok(&mut self.app) { return } assert!(t.elapsed() < Duration::from_secs(25), "waited too long for {why}. On the screen: {:?}", self.app.ui.names().iter().map(|n| &n.0).collect::<Vec<_>>()); thread::sleep(Duration::from_millis(8)) } }
    fn rest(&mut self, ms: u64) { let t = Instant::now(); while t.elapsed() < Duration::from_millis(ms) { self.frame(); thread::sleep(Duration::from_millis(10)) } }
    fn tap(&mut self, name: &str) { 
        // What is below the edge is scrolled to, as a person would
        let n = name.to_string(); let t = Instant::now(); let (x, y) = (self.app.ui.w / 2.0, self.app.ui.h * 0.6);
        while self.app.ui.act_of(&n).is_none() && t.elapsed() < Duration::from_secs(12) { if t.elapsed() > Duration::from_millis(500) { event(&mut self.app, Event::Move(x, y)); event(&mut self.app, Event::Wheel(120.0, false)) } self.frame(); thread::sleep(Duration::from_millis(8)) }
        self.wait(name, |a| a.ui.act_of(&n).is_some()); let f = self.app.ui.act_of(name).unwrap(); f(&mut self.app); self.frame() }
    /// A click with the mouse at the middle of something.
    fn click(&mut self, name: &str) { self.rest(700); let r = self.app.ui.names().into_iter().rev().find(|n| n.0 == name).unwrap_or_else(|| panic!("no {name}")).1; let (x, y) = (r.x + r.w / 2.0, r.y + r.h / 2.0); event(&mut self.app, Event::Move(x, y)); event(&mut self.app, Event::Down(x, y, false)); self.frame(); event(&mut self.app, Event::Up(x, y)); self.frame() }
    fn write(&mut self, s: &str) { for c in s.chars() { event(&mut self.app, Event::Char(c)); self.frame() } }
    fn key(&mut self, k: Key) { event(&mut self.app, Event::Key(k, Mods::default())); self.frame() }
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
    fn reader(&mut self) -> &mut reader::Reader { match self.app.view() { View::Reader(r) => r, _ => panic!("not reading") } }
    fn begin(&mut self) -> Arc<Book> {
        self.wait("the catalog", |a| a.books.all().count() == 75 && !a.tools.list.is_empty());
        self.shot("1-hello"); self.click(&t("hello.start")); self.click(&t("thl")); self.shot("2-home");
        assert_eq!((self.app.state.home.as_str(), self.app.state.school.as_str()), ("thl", "ne"));
        self.tap(&t("next")); self.tap(&t("class.2")); self.shot("3-class"); self.tap(&t("next")); self.shot("4-bridge"); self.tap(&t("next")); self.shot("5-first"); self.tap(&t("skip"));
        assert!(self.app.state.ready);
        self.shot("6-read");
        let b = self.app.books.all().filter(|b| b.level == 2 && b.langs.iter().any(|l| l == "thl") && b.id != "603230bd").min_by_key(|b| b.size).unwrap().clone();
        self.tap(b.name("thl")); self.shot("7-book"); self.tap(&tf("book.get", &[("size", size_text(b.size))]));
        self.wait("the book", |a| matches!(a.view(), View::Reader(_)));
        b
    }
}

fn journey(tag: &str, w: f32, h: f32, scale: f32, night: bool) {
    let mut k = Walk::new(tag, w, h, scale);
    k.app.night = night;
    let b = k.begin();
    k.shot("8-reader");
    for n in 1..b.pages { k.key(Key::Right); assert_eq!(k.reader().page, n); }
    k.key(Key::Left); k.key(Key::Letter('4')); k.shot("9-school"); k.tap(&t("next")); k.tap(&t("next"));
    k.shot("10-end"); k.tap(&t("book.practise")); k.shot("11-quiz");
    k.app.go(View::Practise); k.shot("12-practise");
    k.app.go(View::Studio); k.shot("13-studio"); k.tap(&t("studio.new")); k.rest(100); k.tap(b.name("thl")); k.shot("14-begin");
    k.tap(&t("dty")); k.click(&t("studio.speaker")); k.write("Test Speaker"); k.tap(&t("studio.consent")); k.tap(&t("studio.begin"));
    let label = tf("studio.write", &[("lang", t("dty"))]);
    k.wait("the page to write", |a| { event(a, Event::Wheel(60.0, false)); a.ui.names().iter().any(|n| n.0 == label) });
    k.app.ui.focus = k.app.ui.edits.keys().next().copied(); k.write("नमुना कक"); k.key(Key::Back); k.key(Key::Back); k.key(Key::Back); k.shot("15-edit");
    k.wait("the layer saved", |a| a.books.layers.first().is_some_and(|l| l.pages.get(&0).is_some_and(|w| w.text == "नमुना")));
    // Only someone else may say that a page is right
    k.tap(&t("studio.check")); k.rest(500); k.app.ui.focus = Some(id("checker")); k.write("test speaker"); k.tap(&t("save"));
    assert!(!k.app.books.layers[0].pages[&0].checked);
    event(&mut k.app, Event::Key(Key::Letter('A'), Mods { ctrl: true, shift: false })); k.write("Second Person"); k.tap(&t("save")); k.shot("16-checked");
    assert_eq!(k.app.books.layers[0].pages[&0].checked_by, "Second Person");
    // To a file and back
    k.tap(&t("studio.save")); let layer = k.app.books.layers[0].id.clone(); k.tap(&t("studio.delete")); k.tap(&t("studio.delete")); assert!(k.app.books.layers.is_empty());
    k.app.go(View::Studio); k.frame(); k.tap(&t("studio.open")); k.wait("the shared file", |a| !a.books.layers.is_empty());
    assert_eq!((k.app.books.layers[0].id.as_str(), k.app.books.layers[0].pages[&0].text.as_str()), (layer.as_str(), "नमुना"));
    k.app.go(View::Settings); k.shot("17-settings");
}
#[test] fn phone_size() { journey("phone", 390.0, 844.0, 2.0, false) }
#[test] fn desktop_size() { journey("wide", 1280.0, 800.0, 1.0, false) }
#[test] fn small_and_dark() { journey("small", 340.0, 600.0, 1.5, true) }

/// The four models, each downloaded when it is first needed.
#[test]
fn tools() {
    let mut k = Walk::new("tools", 1280.0, 800.0, 1.0);
    k.begin();
    k.wait("a page", |a| !a.ui.names().is_empty());
    let hear = |l: &str| format!("{}, {}", t("reader.listen"), t(l));
    // Tharu is only ever a person's recording
    k.tap(&hear("thl")); assert_eq!(k.reader().message.as_deref(), Some(t("reader.nospeech").as_str())); assert!(!k.reader().sounding());
    k.tap(&hear("ne")); k.shot("ask");
    let get = |k: &mut Walk, id: &str| { let s = size_text(k.app.tools.tool(id).unwrap().size); k.tap(&tf("tool.get", &[("size", s)])) };
    get(&mut k, "voice");
    k.wait("the voice", |a| matches!(a.view(), View::Reader(r) if r.sounding()));
    k.wait("a lit word", |a| matches!(a.view(), View::Reader(r) if !r.marks[1].is_empty()));
    k.shot("hearing"); k.tap(&hear("ne")); assert!(!k.reader().sounding());
    // The reading helper listens to the voice as if it were a child
    let first = { let b = k.reader().book.clone(); aangan::lesson::sentences(&k.app.books.text(&b, 0, "ne"))[0].clone() };
    let m = aangan::tools::Model::open("voice", &k.app.tools.folder("voice")).unwrap();
    let s = m.say(&first, "ne", 0.9).unwrap();
    *sound::VOICE.lock().unwrap() = Some(s.pcm.chunks_exact(3).flat_map(|c| [((c[0] as i32 + c[1] as i32) / 2) as i16, c[2]]).chain([0; 32000]).collect());
    k.tap(&t("reader.aloud")); get(&mut k, "ear");
    k.wait("the answer", |a| matches!(a.view(), View::Reader(r) if r.message.as_deref().is_some_and(|m| m != t("ear.note") && m != t("reader.nospeech"))));
    k.rest(1500); k.shot("heard");
    println!("{:?}", k.reader().message);
    let marks = k.reader().marks[1].clone();
    assert!(marks.values().filter(|m| **m == reader::Mark::Good).count() * 3 >= marks.len() * 2, "{marks:?}");
    // Roman typing in Studio
    let book = k.reader().info.id.clone();
    k.app.go(View::Begin(Box::new(aangan::screens::studio::Begin::new(&k.app, &book, Some("dty"))))); k.click(&t("studio.speaker")); k.write("A"); k.tap(&t("studio.consent")); k.tap(&t("studio.begin"));
    k.rest(100); k.tap(&t("studio.roman")); get(&mut k, "keys");
    let ready = id("roman"); k.rest(800); let _ = ready;
    let field = *k.app.ui.edits.keys().next().unwrap(); k.app.ui.focus = Some(field);
    k.write("ghar"); k.wait("choices", |a| a.ui.act_of("घर").is_some()); k.shot("roman"); k.write(" ");
    k.wait("the word", |a| a.ui.edits.values().any(|e| e.text == "घर "));
    // Recording a page
    k.tap(&t("studio.record")); k.rest(400); k.tap(&t("studio.stop")); k.wait("the recording", |a| a.books.layers[0].pages.get(&0).is_some_and(|w| w.audio));
    k.tap(&t("studio.play")); k.shot("recorded"); k.tap(&t("studio.send")); k.wait("the school server", |a| a.note() == Some(t("studio.sent").as_str()));
    // A printed page
    let page = { let mut c = Canvas::new(900, 500); c.px.fill(0xFFFFFFFF); print(&mut k, &mut c); c };
    let dir = k.app.books.dir.clone(); let f = fs::File::create(dir.join("photo")).unwrap(); let mut e = png::Encoder::new(f, 900, 500); e.set_color(png::ColorType::Rgb); e.write_header().unwrap().write_image_data(&page.px.iter().flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8]).collect::<Vec<_>>()).unwrap();
    k.app.go(View::Photo(Box::default())); k.tap(&t("studio.photo.pick")); get(&mut k, "eye");
    k.wait("the page read", |a| matches!(a.view(), View::Photo(p) if p.lines.as_ref().is_some_and(|l| !l.is_empty())));
    k.shot("photo");
    let read: Vec<String> = match k.app.view() { View::Photo(p) => p.lines.clone().unwrap().into_iter().map(|l| l.text).collect(), _ => vec![] };
    println!("{read:?}");
    assert!(read.concat().contains("घर"));
    k.tap(&t("studio.photo.save")); assert!(matches!(k.app.view(), View::Begin(_)));
    k.app.go(View::Settings); k.shot("settings");
    assert!(["voice", "ear", "eye", "keys"].iter().all(|i| k.app.tools.has(i)));
}
/// Prints two lines with the app's own letters.
fn print(k: &mut Walk, c: &mut Canvas) {
    use aangan::ui::{canvas::rgb, col, text, text::*, Ui};
    let mut ui = Ui::new(k.app.jobs.clone());
    ui.w = 900.0; ui.h = 500.0;
    ui.paint(c, col(20.0, vec![text("मेरो घर", TITLE.at(60.0, 1.5), rgb(0)), text("यो मेरो घर हो ।", BODY.at(40.0, 1.6), rgb(0))]).pad(60.0, 60.0));
}

/// A frame has to be quick: the shelf is the fullest screen.
#[test]
fn speed() {
    let mut k = Walk::new("speed", 1280.0, 800.0, 1.0);
    k.begin(); k.app.level = 0; k.app.go(View::Read); k.rest(2500);
    let t0 = Instant::now();
    for i in 0..60 { event(&mut k.app, Event::Move(600.0, 500.0)); event(&mut k.app, Event::Wheel(if i % 2 == 0 { 90.0 } else { -60.0 }, false)); k.frame() }
    println!("one frame of the shelf: {:.1} ms", t0.elapsed().as_secs_f64() * 1000.0 / 60.0);
}
