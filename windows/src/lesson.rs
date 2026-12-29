//! The learning rules, with no screen and no storage: web/js/lesson.js in Rust. spec/lesson-fixtures.json checks that
//! every platform gives the same answers. See docs/lesson.md.

/// mulberry32: the same small random sequence on every platform.
pub struct Random(u32);

impl Random {
    pub fn new(seed: u32) -> Self { Random(seed) }
    pub fn pick(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_add(0x6D2B79F5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((u64::from(t ^ (t >> 14)) * n as u64) >> 32) as usize
    }
    pub fn shuffle<T: Clone>(&mut self, list: &[T]) -> Vec<T> {
        let mut out = list.to_vec();
        for i in (1..out.len()).rev() { let j = self.pick(i + 1); out.swap(i, j); }
        out
    }
}

fn letter(c: char) -> bool { matches!(c, '\u{900}'..='\u{963}' | '\u{966}'..='\u{97F}' | 'A'..='Z' | 'a'..='z' | '0'..='9') }
fn end(c: char) -> bool { "।!?.\n".contains(c) }
fn close(c: char) -> bool { "\"'”’»)".contains(c) }
/// The white space JavaScript's \s knows, so that both split at the same places.
fn space(c: char) -> bool { matches!(c, '\t'..='\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}') }
fn tokens(text: &str) -> impl Iterator<Item = &str> { text.split(space).filter(|t| !t.is_empty()) }

/// Splits a page into sentences. A closing quote stays with its sentence.
pub fn sentences(text: &str) -> Vec<String> {
    let s: Vec<char> = text.chars().collect();
    let mut out: Vec<String> = Vec::new();
    let (mut from, mut i) = (0, 0);
    while i < s.len() {
        if end(s[i]) {
            let mut to = i + 1;
            while to < s.len() && (end(s[to]) || close(s[to]) || (s[to] == ' ' && to + 1 < s.len() && (end(s[to + 1]) || close(s[to + 1])) && !"\"'“".contains(s[to + 1]))) { to += 1; }
            out.push(s[from..to].iter().collect());
            from = to;
            i = to - 1;
        }
        i += 1;
    }
    out.push(s[from..].iter().collect());
    out.iter().map(|t| tokens(t).collect::<Vec<_>>().join(" ")).filter(|t| t.chars().any(letter)).collect()
}

/// Words as a child would point at them: loose punctuation belongs to the word before it.
pub fn words(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut lead = String::new();
    for t in tokens(text) {
        if t.chars().any(letter) {
            out.push(if lead.is_empty() { t.into() } else { format!("{lead} {t}") });
            lead.clear();
        } else if let Some(last) = out.last_mut() { last.push(' '); last.push_str(t) }
        else { if !lead.is_empty() { lead.push(' ') } lead.push_str(t) }
    }
    out
}

fn size(s: &str) -> usize { s.chars().count() }

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// Which page is this line from? The options are pages.
    Picture { options: Vec<usize>, answer: usize },
    Meaning { options: Vec<String>, answer: usize },
    /// `words` is the right order of `options`.
    Order { options: Vec<String>, words: Vec<String> },
}
#[derive(Clone, Debug, PartialEq)]
pub struct Question { pub page: usize, pub text: String, pub kind: Kind }

/// Six questions made from the book itself: match the picture, find the meaning, put the words in order.
pub fn practice(pages: &[(String, String)], seed: u32) -> Vec<Question> {
    let mut r = Random::new(seed);
    let (mut pictures, mut meanings, mut orders) = (Vec::new(), Vec::new(), Vec::new());
    for (n, (h, s)) in pages.iter().enumerate() {
        if h.is_empty() || s.is_empty() { continue }
        if size(h) <= 140 { pictures.push((n, h.clone())) }
        let (a, b) = (sentences(h), sentences(s));
        if a.len() != b.len() { continue }
        for (line, other) in a.iter().zip(&b) {
            let w = words(other);
            if words(line).len() >= 2 && w.len() >= 2 && size(line) <= 70 && size(other) <= 70 { meanings.push((n, line.clone(), other.clone())) }
            if (3..=7).contains(&w.len()) && w.iter().collect::<std::collections::HashSet<_>>().len() == w.len() { orders.push((n, line.clone(), w)) }
        }
    }
    let ps = r.shuffle(&pictures);
    let ms = r.shuffle(&meanings);
    let os = r.shuffle(&orders);
    let mut out = Vec::new();
    for round in 0..2 {
        if let (Some((page, text)), true) = (ps.get(round), pages.len() >= 3) {
            let rest: Vec<usize> = (0..pages.len()).filter(|i| i != page).collect();
            let mut options = vec![*page];
            options.extend(r.shuffle(&rest).into_iter().take(2));
            let options = r.shuffle(&options);
            let answer = options.iter().position(|p| p == page).unwrap();
            out.push(Question { page: *page, text: text.clone(), kind: Kind::Picture { options, answer } });
        }
        if let Some((page, home, school)) = ms.get(round) {
            let mut others: Vec<String> = Vec::new();
            for (_, h, s) in r.shuffle(&meanings) { if others.len() < 2 && s != *school && h != *home && !others.contains(&s) { others.push(s) } }
            if others.len() == 2 {
                others.insert(0, school.clone());
                let options = r.shuffle(&others);
                let answer = options.iter().position(|o| o == school).unwrap();
                out.push(Question { page: *page, text: home.clone(), kind: Kind::Meaning { options, answer } });
            }
        }
        if let Some((page, home, words)) = os.get(round) {
            let mut options = r.shuffle(words);
            if options == *words { options.rotate_left(1) }
            out.push(Question { page: *page, text: home.clone(), kind: Kind::Order { options, words: words.clone() } });
        }
    }
    out
}

/// Bridge steps: 1 home language, 2 home first, 3 school language first, 4 school language.
pub fn next_bridge(step: i64, right: usize, total: usize) -> i64 {
    if total == 0 { step } else if right * 6 >= total * 5 { (step + 1).min(4) } else if right * 6 <= total * 2 { (step - 1).max(1) } else { step }
}

/// The seed of a practice round: the same book gives new questions each time, and the same ones on every device.
pub fn seed_of(book: &str, round: u32) -> u32 {
    book.encode_utf16().fold(0x811C9DC5u32, |h, c| (h ^ u32::from(c)).wrapping_mul(16777619)).wrapping_add(round)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn texts(v: &Value) -> Vec<String> { v.as_array().unwrap().iter().map(|x| x.as_str().map_or_else(|| x.to_string(), String::from)).collect() }

    #[test]
    fn same_lessons_as_on_the_web() {
        let spec: Value = serde_json::from_str(include_str!("../../spec/lesson-fixtures.json")).unwrap();
        for c in spec["sentences"].as_array().unwrap() { assert_eq!(texts(&c[1]), sentences(c[0].as_str().unwrap())) }
        for c in spec["words"].as_array().unwrap() { assert_eq!(texts(&c[1]), words(c[0].as_str().unwrap())) }
        for c in spec["bridge"].as_array().unwrap() { assert_eq!(c[3].as_i64().unwrap(), next_bridge(c[0].as_i64().unwrap(), c[1].as_u64().unwrap() as usize, c[2].as_u64().unwrap() as usize)) }
        let mut n = 0;
        for b in spec["books"].as_array().unwrap() {
            let text = |p: &Value, l: &Value| p["text"][l.as_str().unwrap()].as_str().unwrap_or("").to_string();
            let pages: Vec<_> = b["pages"].as_array().unwrap().iter().map(|p| (text(p, &b["home"]), text(p, &b["school"]))).collect();
            for (round, want) in b["rounds"].as_array().unwrap().iter().enumerate() {
                let seed = want["seed"].as_u64().unwrap() as u32;
                assert_eq!(seed, seed_of(b["id"].as_str().unwrap(), round as u32));
                let got = practice(&pages, seed);
                let want = want["questions"].as_array().unwrap();
                assert_eq!(want.len(), got.len());
                for (w, g) in want.iter().zip(got) {
                    assert_eq!((w["page"].as_u64().unwrap() as usize, w["text"].as_str().unwrap()), (g.page, g.text.as_str()));
                    let (kind, options, answer, words) = match g.kind {
                        Kind::Picture { options, answer } => ("picture", options.iter().map(|p| p.to_string()).collect(), Some(answer), vec![]),
                        Kind::Meaning { options, answer } => ("meaning", options, Some(answer), vec![]),
                        Kind::Order { options, words } => ("order", options, None, words),
                    };
                    assert_eq!(w["kind"], kind);
                    assert_eq!(texts(&w["options"]), options);
                    if let Some(a) = answer { assert_eq!(w["answer"].as_u64().unwrap() as usize, a) } else { assert_eq!(texts(&w["words"]), words) }
                    n += 1;
                }
            }
        }
        assert!(n > 20);
    }
}
