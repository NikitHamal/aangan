//! Settings: languages, look, downloads and the school server. Also the sheet that asks before a tool is downloaded.
use super::*;
use crate::{app::*, net::Source, store::*, tools::Tool, ui::{canvas::*, kit::*, text::*}};

fn setting<T: Clone + PartialEq + 'static>(app: &mut App, key: &str, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
    let (n, s) = (app.name(t(key)), app.segments(id(("set", key)), options, now, f));
    flow(24.0, 8.0, vec![n, s]).justify(Side::Between).full()
}
fn part_name(app: &App, tool: &Tool) -> String { app.coming.get(&tool.id).map_or_else(|| tf("tool.get", &[("size", size_text(tool.size))]), |p| tf("downloading", &[("p", number((p * 100.0) as i64))])) }
fn credit(app: &mut App, tool: &Tool) -> El { let url = tool.link.clone(); let c = app.p.third; app.link(id(("credit", &tool.id)), tool.credit.clone(), COMPACT, c, move |a| a.shell.clone().open_link(&url)) }

pub fn view(app: &mut App) -> El {
    let mut kids = vec![app.title(t("nav.settings"))];
    let (home, level, theme) = (app.state.home.clone(), app.state.level, app.state.theme);
    kids.push(setting(app, "set.home", ["thl", "thr", "ne"].map(|l| (l.to_string(), t(l))).to_vec(), &home, |a, v| a.state.pick_home(&v)));
    kids.push(setting(app, "set.class", library::levels(true), &level, |a, v| { a.state.level = v; a.level = v; a.state.save() }));
    kids.push(setting(app, "set.app", vec![(false, "नेपाली".into()), (true, "English".into())], &english(), |a, v| { set_english(v); a.state.save() }));
    kids.push(setting(app, "set.theme", vec![(crate::store::Look::Auto, t("set.auto")), (crate::store::Look::Light, t("set.light")), (crate::store::Look::Dark, t("set.dark"))], &theme, |a, v| { a.state.theme = v; a.state.save() }));
    let head = |app: &App, k: &str| app.head(t(k)).pads([0.0, 20.0, 0.0, 0.0]);
    kids.push(head(app, "set.tools"));
    for tool in app.tools.list.clone() { kids.push(tool_row(app, &tool)) }
    kids.push(app.fine(t("set.voice.note")));
    kids.push(head(app, "set.storage"));
    let here: Vec<u64> = app.books.all().filter(|b| app.books.is_here(&b.id)).map(|b| b.size).collect();
    kids.push(app.lead(tf("set.storage.text", &[("n", number(here.len())), ("size", size_text(here.iter().sum()))])));
    kids.push(head(app, "set.server"));
    kids.push(app.lead(t("set.server.text")));
    let first = app.state.server.trim_end_matches('/').to_string();
    let f = app.field(id("server"), None, &first, false, BODY, |_, _| {}).named(t("set.server"));
    let save = app.button(id("server save"), t("save"), Btn::Plain, None, |a| {
        let s = a.ui.edits.get(&id("server")).map(|e| e.text.split_whitespace().collect::<String>()).unwrap_or_default();
        let url = if s.is_empty() || s.contains("://") { s } else { format!("http://{s}") };
        let url = url.trim_end_matches('/').to_string();
        if url.is_empty() { a.state.server.clear(); a.state.save(); return a.refresh() }
        let from = Source { server: url.clone() };
        a.jobs.run(move || from.text("content/catalog.json").is_ok_and(|s| serde_json::from_str::<serde_json::Value>(&s).is_ok()), move |a, ok| { if ok { a.state.server = url; a.state.save(); a.refresh() } a.say(t(if ok { "set.server.ok" } else { "set.server.bad" })) });
    });
    kids.push(row(10.0, vec![f.grow(), save]).full());
    kids.push(head(app, "set.about"));
    kids.push(app.lead(t("set.about.text")));
    kids.push(app.fine(format!("Aangan {}", env!("CARGO_PKG_VERSION"))));
    page(app, id("settings"), 760.0, 20.0, kids)
}

fn tool_row(app: &mut App, tool: &Tool) -> El {
    let p = app.p;
    let here = app.tools.has(&tool.id);
    let part = app.coming.get(&tool.id).copied();
    let mut head = vec![app.name(t(&format!("tool.{}", tool.id)))];
    if here { head.push(icon("check", p.translit.ink, 20.0)) }
    let (about, by) = (app.small(t(&format!("tool.{}.text", tool.id))), credit(app, tool));
    let words = col(2.0, vec![row(8.0, head), about, by]);
    let key = tool.id.clone();
    let button = if here { app.button(id(("drop", &key)), t("tool.remove"), Btn::Quiet, None, move |a| a.tools.remove(&key)) } else { let name = part_name(app, tool); app.button(id(("get", &key)), name, Btn::Bare, None, move |a| a.get_tool(&key, act(|_| {}))).when(part.is_none()) };
    let at = app.ui.anim(id(("tide", &tool.id)), part.unwrap_or(0.0), 300.0);
    let inside = if app.ui.wide() { row(20.0, vec![words.grow(), button]).full().pad(20.0, 16.0) } else { col(8.0, vec![words, button]).full().pad(20.0, 16.0) };
    // The colour fills the row as the tool comes
    let mut e = col(0.0, vec![draw(move |d, r| { d.fill(r, 22.0, p.surface); if at > 0.0 { d.clipped(Rect::new(r.x, r.y, r.w * at, r.h), |d| d.fill(r, 22.0, p.translit.fill)) } }).full(), inside]).full();
    e.kind = Kind::Under;
    e
}

/// The sheet that asks before a tool is downloaded.
pub fn ask(app: &mut App, key: &str, then: &Act) -> (String, Vec<El>) {
    let Some(tool) = app.tools.tool(key).cloned() else { return (String::new(), vec![]) };
    let mut kids = vec![app.lead(t(&format!("tool.{key}.text")))];
    let part = app.coming.get(key).copied();
    if let Some(v) = part { kids.push(app.meter(id("tool part"), v, 6.0, 3.0)) }
    let (k, then, name) = (key.to_string(), then.clone(), part_name(app, &tool));
    kids.push(app.button(id("tool get"), name, Btn::Gold, Some("download"), move |a| { let (then, me) = (then.clone(), k.clone()); a.get_tool(&k, act(move |a| if a.asking(&me) { a.close(); then(a) })) }).when(part.is_none()));
    kids.push(credit(app, &tool));
    (t(&format!("tool.{key}")), kids)
}
