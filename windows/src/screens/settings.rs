//! Settings: languages, look, downloads and the school server.
use super::*;
use crate::{app::*, net::Source, store::*, task::{away, on}, tools::Tool, ui::{canvas::*, kit::*}, work};

pub fn setting<T: Clone + PartialEq + 'static>(app: &mut App, key: &'static str, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
    let (n, s) = (app.name(t(key)), app.segments(id(("set", key)), options, now, f));
    flow(24.0, 8.0, vec![n, s]).justify(Side::Between).full()
}

pub fn view(app: &mut App) -> El {
    let mut kids = vec![app.title(t("nav.settings"))];
    let (theme, slow, notify, online) = (app.state.theme, app.state.slow, app.state.notify, app.state.online);
    let two = || vec![(true, t("set.on")), (false, t("set.off"))];
    kids.push(setting(app, "set.app", vec![(false, "नेपाली".into()), (true, "English".into())], &english(), |a, v| { set_english(v); a.state.save() }));
    kids.push(setting(app, "set.theme", vec![(crate::store::Look::Auto, t("set.auto")), (crate::store::Look::Light, t("set.light")), (crate::store::Look::Dark, t("set.dark"))], &theme, |a, v| { a.state.theme = v; a.state.save() }));
    kids.push(setting(app, "set.speed", vec![(false, t("set.normal")), (true, t("set.slow"))], &slow, |a, v| { a.state.slow = v; a.state.save() }));
    kids.push(setting(app, "set.notify", two(), &notify, |a, v| { a.state.notify = v; a.state.save() }));
    kids.push(setting(app, "set.online", two(), &online, |a, v| { a.state.online = v; a.state.save() }));
    let head = |app: &App, k: &str| app.head(t(k)).pads([0.0, 20.0, 0.0, 0.0]);
    kids.push(head(app, "set.tools"));
    for tool in app.tools.list.clone() { kids.push(tool_row(app, &tool)) }
    kids.push(app.fine(t("set.voice.note")));
    kids.push(head(app, "set.storage"));
    kids.push(app.lead(tf("set.storage.text", &[("n", number(app.docs.count()))])));
    kids.push(head(app, "set.server"));
    kids.push(app.lead(t("set.server.text")));
    let first = app.state.server.trim_end_matches('/').to_string();
    let f = app.field(id("server"), Field { name: t("set.server"), hint: "http://192.168.1.10:8000".into(), first, enter: Some(act(server)), ..Field::default() }, |_, _| {});
    let save = app.button(id("server save"), t("save"), Btn::Plain, None, server);
    kids.push(row(10.0, vec![f.grow(), save]).full());
    kids.push(head(app, "set.about"));
    kids.push(app.lead(t("set.about.text")));
    kids.push(app.fine(format!("Aangan {}", env!("CARGO_PKG_VERSION"))));
    page(app, id("settings"), 760.0, 20.0, kids)
}
fn server(app: &mut App) {
    let s = app.ui.edits.get(&id("server")).map(|e| e.text.split_whitespace().collect::<String>()).unwrap_or_default();
    let url = if s.is_empty() || s.contains("://") { s } else { format!("http://{s}") };
    let url = url.trim_end_matches('/').to_string();
    if url.is_empty() { app.state.server.clear(); app.state.save(); return app.refresh() }
    let url = format!("{url}/");
    app.go_on(async move {
        let from = Source { server: url.clone() };
        let ok = away(move || from.text("models/models.json").is_ok_and(|s| serde_json::from_str::<serde_json::Value>(&s).is_ok_and(|v| v.is_object()))).await;
        on(|a| { if ok { a.state.server = url; a.state.save(); a.refresh() } a.say(t(if ok { "set.server.ok" } else { "set.server.bad" })) });
    });
}

fn tool_row(app: &mut App, tool: &Tool) -> El {
    let p = app.p;
    let here = app.tools.has(&tool.id);
    let (label, part) = app.getting(tool);
    let mut head = vec![app.name(t(&format!("tool.{}", tool.id)))];
    if here { head.push(icon("check", p.translit.ink, 20.0)) }
    let (about, by) = (app.small(t(&format!("tool.{}.text", tool.id))), app.credit(tool));
    let words = col(2.0, vec![row(8.0, head), about, by]);
    let key = tool.id.clone();
    let button = if here { app.button(id(("drop", &key)), t("tool.remove"), Btn::Quiet, None, move |a| a.tools.remove(&key)) } else { app.button(id(("get", &key)), label, Btn::Bare, None, move |a| { let k = key.clone(); a.go_on(async move { work::download(&k).await; }); }).when(part.is_none()) };
    let at = app.ui.anim(id(("tide", &tool.id)), part.unwrap_or(0.0), 300.0);
    let inside = if app.ui.wide() { row(20.0, vec![words.grow(), button]).full().pad(20.0, 16.0) } else { col(8.0, vec![words, button]).full().pad(20.0, 16.0) };
    // The colour fills the row as the tool comes
    let mut e = col(0.0, vec![draw(move |d, r| { d.fill(r, 22.0, p.surface); if at > 0.0 { d.clipped(Rect::new(r.x, r.y, r.w * at, r.h), |d| d.fill(r, 22.0, p.translit.fill)) } }).full(), inside]).full();
    e.kind = Kind::Under;
    e
}
