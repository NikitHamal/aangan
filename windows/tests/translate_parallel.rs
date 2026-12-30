//! Tests and benchmark for bounded parallel online translation and HTTP keep-alive reuse.
use aangan::{app::*, net, translate};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    path::PathBuf,
    rc::Rc,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

struct NoShell;
impl Shell for NoShell {
    fn open_link(&self, _: &str) {}
    fn pick(&self, _: bool) -> Vec<PathBuf> { vec![] }
    fn save_as(&self, _: &str) -> Option<PathBuf> { None }
    fn notify(&self, _: &str) {}
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(path: &str, key: &str) -> String {
    let Some((_, qs)) = path.split_once('?') else { return String::new() };
    for pair in qs.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key { return percent_decode(v) }
        }
    }
    String::new()
}

struct MockServer {
    url: String,
    stop: Arc<AtomicBool>,
    connections: Arc<AtomicUsize>,
    requests: Arc<AtomicUsize>,
    max_in_flight: Arc<AtomicUsize>,
}

impl MockServer {
    fn start(
        handler: impl Fn(usize, &str) -> (u16, String, u64) + Send + Sync + 'static,
    ) -> MockServer {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let connections = Arc::new(AtomicUsize::new(0));
        let requests = Arc::new(AtomicUsize::new(0));
        let in_flight = Arc::new(AtomicUsize::new(0));
        let max_in_flight = Arc::new(AtomicUsize::new(0));
        let handler = Arc::new(handler);

        let (stop_t, conns_t, reqs_t, inf_t, max_t) = (
            stop.clone(),
            connections.clone(),
            requests.clone(),
            in_flight.clone(),
            max_in_flight.clone(),
        );

        thread::spawn(move || {
            while !stop_t.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                        conns_t.fetch_add(1, Ordering::SeqCst);
                        let (reqs, inf, max_inf, h, stop_c) = (
                            reqs_t.clone(),
                            inf_t.clone(),
                            max_t.clone(),
                            handler.clone(),
                            stop_t.clone(),
                        );
                        thread::spawn(move || {
                            let mut reader = BufReader::new(stream.try_clone().unwrap());
                            let mut writer = stream;
                            while !stop_c.load(Ordering::Relaxed) {
                                let mut req_line = String::new();
                                match reader.read_line(&mut req_line) {
                                    Ok(0) | Err(_) => break,
                                    Ok(_) => {}
                                }
                                let path = req_line.split_whitespace().nth(1).unwrap_or("/").to_string();
                                let mut close = false;
                                loop {
                                    let mut hdr = String::new();
                                    match reader.read_line(&mut hdr) {
                                        Ok(n) if n > 2 => {
                                            if hdr.to_ascii_lowercase().starts_with("connection:")
                                                && hdr.to_ascii_lowercase().contains("close")
                                            {
                                                close = true;
                                            }
                                        }
                                        _ => break,
                                    }
                                }
                                let q = query_param(&path, "q");
                                let seq = reqs.fetch_add(1, Ordering::SeqCst);
                                let now_inf = inf.fetch_add(1, Ordering::SeqCst) + 1;
                                max_inf.fetch_max(now_inf, Ordering::SeqCst);
                                let (status, body, delay_ms) = h(seq, &q);
                                if delay_ms > 0 {
                                    thread::sleep(Duration::from_millis(delay_ms));
                                }
                                inf.fetch_sub(1, Ordering::SeqCst);
                                let reason = if status == 200 { "OK" } else if status == 429 { "Too Many Requests" } else { "Error" };
                                let resp = format!(
                                    "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: {}\r\n\r\n{body}",
                                    body.len(),
                                    if close { "close" } else { "keep-alive" }
                                );
                                if writer.write_all(resp.as_bytes()).is_err() || writer.flush().is_err() {
                                    break;
                                }
                                if close { break; }
                            }
                        });
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });

        MockServer {
            url: format!("http://{addr}/get"),
            stop,
            connections,
            requests,
            max_in_flight,
        }
    }
}

impl Drop for MockServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

fn ok_json(text: &str) -> String {
    serde_json::json!({
        "responseStatus": 200,
        "responseData": { "translatedText": text }
    })
    .to_string()
}

fn make_app(tag: &str) -> App {
    let dir = std::env::temp_dir().join(format!("aangan-tr-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let mut app = App::new(&dir, Arc::new(|| {}), Rc::new(NoShell));
    app.state.online = true;
    app
}

fn drive<T: 'static>(app: &mut App, fut: impl std::future::Future<Output = T> + 'static) -> T {
    let slot: Arc<Mutex<Option<T>>> = Arc::new(Mutex::new(None));
    let out = slot.clone();
    app.tasks.start(async move {
        let v = fut.await;
        *out.lock().unwrap() = Some(v);
    });
    let t0 = Instant::now();
    loop {
        app.work(t0.elapsed().as_secs_f64() * 1000.0 + 1.0);
        if let Some(v) = slot.lock().unwrap().take() {
            return v;
        }
        assert!(t0.elapsed() < Duration::from_secs(30), "task timed out");
        thread::sleep(Duration::from_millis(2));
    }
}

// Serialize tests because translate::set_endpoint is process-wide.
static TEST_LOCK: Mutex<()> = Mutex::new(());

#[test]
fn out_of_order_responses_keep_order_and_monotonic_parts() {
    let _g = TEST_LOCK.lock().unwrap();
    // 4 sentences where sentence 0 is slowest, sentence 3 is fastest.
    let delays: HashMap<&'static str, u64> = HashMap::from([
        ("पहिलो वाक्य हो।", 180),
        ("दोस्रो वाक्य हो।", 120),
        ("तेस्रो वाक्य हो।", 60),
        ("चौथो वाक्य हो।", 10),
    ]);
    let srv = MockServer::start(move |_, q| {
        let d = *delays.get(q).unwrap_or(&20);
        let tr = match q {
            "पहिलो वाक्य हो।" => "First sentence.",
            "दोस्रो वाक्य हो।" => "Second sentence.",
            "तेस्रो वाक्य हो।" => "Third sentence.",
            "चौथो वाक्य हो।" => "Fourth sentence.",
            other => other,
        };
        (200, ok_json(tr), d)
    });
    translate::set_endpoint(Some(srv.url.clone()));

    let mut app = make_app("order");
    let parts: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(vec![]));
    let p_clone = parts.clone();
    let res = drive(&mut app, async move {
        translate::paragraph(
            "१. पहिलो वाक्य हो। २. दोस्रो वाक्य हो। ३. तेस्रो वाक्य हो। ४. चौथो वाक्य हो।",
            "ne",
            &move |s| p_clone.lock().unwrap().push(s.to_string()),
        )
        .await
    });
    translate::set_endpoint(None);

    let full = res.expect("translation should succeed");
    assert_eq!(full, "1. First sentence. 2. Second sentence. 3. Third sentence. 4. Fourth sentence.");

    let emitted = parts.lock().unwrap();
    assert!(!emitted.is_empty(), "should emit at least one part update");
    assert_eq!(emitted.last().unwrap(), &full);
    // Every emitted part must be a strict prefix of the next and of the final text.
    for w in emitted.windows(2) {
        assert!(w[1].starts_with(&w[0]), "non-monotonic part: {:?} -> {:?}", w[0], w[1]);
        assert!(w[1].len() > w[0].len(), "duplicate part: {:?}", w[0]);
    }
    assert!(emitted[0].starts_with("1. First sentence."), "first emitted part must start with sentence 1, got {:?}", emitted[0]);
}

#[test]
fn http_429_stops_queued_chunks_and_returns_limit_day() {
    let _g = TEST_LOCK.lock().unwrap();
    let srv = MockServer::start(move |seq, q| {
        if seq == 0 {
            (429, serde_json::json!({"responseStatus": 429}).to_string(), 10)
        } else {
            (200, ok_json(&format!("T:{q}")), 80)
        }
    });
    translate::set_endpoint(Some(srv.url.clone()));

    let mut app = make_app("limit429");
    let para: String = (1..=12).map(|i| format!("वाक्य नम्बर {i} यहाँ छ।")).collect::<Vec<_>>().join(" ");
    let res = drive(&mut app, async move {
        translate::paragraph(&para, "ne", &|_| {}).await
    });
    thread::sleep(Duration::from_millis(120));
    translate::set_endpoint(None);

    assert_eq!(res, Err("tr.limit.day"));
    // At most 4 in-flight workers could have started before 429 stopped the queue; remaining 8+ must never be sent.
    let sent = srv.requests.load(Ordering::SeqCst);
    assert!(sent <= 4, "expected queued chunks to be aborted on 429, but {sent} requests reached server");
}

#[test]
fn cancelling_mid_paragraph_aborts_queued_chunks() {
    let _g = TEST_LOCK.lock().unwrap();
    let srv = MockServer::start(move |_, q| (200, ok_json(&format!("T:{q}")), 120));
    translate::set_endpoint(Some(srv.url.clone()));

    let mut app = make_app("cancel");
    let para: String = (1..=12).map(|i| format!("रद्द गर्ने वाक्य {i} हो।")).collect::<Vec<_>>().join(" ");
    let task = app.tasks.start(async move {
        let _ = translate::paragraph(&para, "ne", &|_| {}).await;
    });
    let t0 = Instant::now();
    // Let the first wave (<= 4 requests) start, then cancel.
    while srv.requests.load(Ordering::SeqCst) == 0 && t0.elapsed() < Duration::from_secs(5) {
        app.work(t0.elapsed().as_secs_f64() * 1000.0 + 1.0);
        thread::sleep(Duration::from_millis(5));
    }
    task.cancel(&mut app);
    // Step to drop the cancelled future.
    app.work(t0.elapsed().as_secs_f64() * 1000.0 + 1.0);
    thread::sleep(Duration::from_millis(250));
    translate::set_endpoint(None);

    let sent = srv.requests.load(Ordering::SeqCst);
    assert!(sent <= 4, "expected queued chunks to be skipped after cancel, but {sent} requests reached server");
}

#[test]
fn benchmark_12_sentence_paragraph_and_keep_alive_reuse() {
    let _g = TEST_LOCK.lock().unwrap();
    // 12 sentences including 2 long multi-chunk Nepali sentences (> 480 UTF-8 bytes each).
    let long_a = format!("{}।", "नेपालको हिमाल पहाड तराईमा पानी पर्छ".repeat(7));
    let long_b = format!("{}।", "विद्यार्थीहरूले किताब पढेर नयाँ कुरा सिक्छन्".repeat(6));
    assert!(long_a.len() > 480 && long_b.len() > 480);
    let mut sentences: Vec<String> = (1..=10).map(|i| format!("यो परीक्षण वाक्य नम्बर {i} हो।")).collect();
    sentences.insert(3, long_a);
    sentences.insert(8, long_b);
    let para = sentences.join(" ");

    let delay_ms = 150u64;
    let srv = MockServer::start(move |_, q| {
        assert!(q.len() <= 480, "chunk exceeded 480 bytes: {}", q.len());
        (200, ok_json(&format!("EN[{q}]")), delay_ms)
    });
    translate::set_endpoint(Some(srv.url.clone()));

    let mut app = make_app("bench");
    let t0 = Instant::now();
    let para_clone = para.clone();
    let patched = drive(&mut app, async move {
        translate::paragraph(&para_clone, "ne", &|_| {}).await
    })
    .expect("parallel translation should succeed");
    let parallel_ms = t0.elapsed().as_millis();

    let total_reqs = srv.requests.load(Ordering::SeqCst);
    let total_conns = srv.connections.load(Ordering::SeqCst);
    let max_inf = srv.max_in_flight.load(Ordering::SeqCst);
    let (sessions, _) = net::pool_stats();

    // Baseline sequential time for the exact same number of 150 ms requests:
    let baseline_ms = (total_reqs as u128) * (delay_ms as u128);
    println!(
        "Windows benchmark (12 sentences, {total_reqs} chunks @ {delay_ms}ms): baseline_seq~{baseline_ms}ms, patched={parallel_ms}ms, max_in_flight={max_inf}, tcp_conns={total_conns}, sessions={sessions}"
    );

    translate::set_endpoint(None);

    assert!(total_reqs >= 14, "expected >12 chunks due to multi-chunk Nepali sentences, got {total_reqs}");
    assert!(max_inf <= 4, "concurrency exceeded 4: {max_inf}");
    assert!(max_inf >= 2, "expected parallel execution, max_in_flight={max_inf}");
    assert!(total_conns <= 4 && total_conns < total_reqs, "expected keep-alive TCP reuse: {total_conns} conns for {total_reqs} reqs");
    assert_eq!(sessions, 1, "expected 1 shared session");
    assert!(parallel_ms * 2 <= baseline_ms, "expected >=50% speedup: patched={parallel_ms}ms vs baseline={baseline_ms}ms");
    assert!(!patched.is_empty());
}
