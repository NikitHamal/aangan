//! Settings: languages, look and downloads.
use super::*;
use crate::{app::*, store::*, tools::Tool, ui::{canvas::*, kit::*, text::*}, work};

pub fn setting<T: Clone + PartialEq + 'static>(app: &mut App, key: &'static str, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
    let (n, s) = (text(t(key), LABEL, app.p.ink), app.segments(id(("set", key)), options, now, f));
    flow(20.0, 8.0, vec![n, s]).justify(Side::Between).full()
}

pub fn view(app: &mut App) -> El {
    let p = app.p;
    let room = inside(app).min(1400.0);
    let (theme, slow, notify, online, calm, voice_model) = (app.state.theme, app.state.slow, app.state.notify, app.state.online, app.state.calm, app.state.voice_model.clone());
    let two = || vec![(true, t("set.on")), (false, t("set.off"))];
    let prefs = vec![
        setting(app, "set.app", vec![(true, "English".into()), (false, "नेपाली".into())], &english(), |a, v| { set_english(v); a.state.save() }),
        setting(app, "set.theme", vec![(Look::Auto, t("set.auto")), (Look::Light, t("set.light")), (Look::Dark, t("set.dark"))], &theme, |a, v| { a.state.theme = v; a.state.save() }),
        setting(app, "set.speed", vec![(false, t("set.normal")), (true, t("set.slow"))], &slow, |a, v| { a.state.slow = v; a.state.save() }),
        setting(app, "set.voice.model", vec![("voice".to_string(), t("set.voice.lite")), ("voice-hq".to_string(), t("set.voice.hq"))], &voice_model, |a, v| { a.state.voice_model = v; a.state.save() }),
        setting(app, "set.online", two(), &online, |a, v| { a.state.online = v; a.state.save() }),
        setting(app, "set.motion", two(), &calm, |a, v| { a.state.calm = v; a.ui.still = v || a.calm_here; a.state.save() }),
        setting(app, "set.notify", two(), &notify, |a, v| { a.state.notify = v; a.state.save() }),
    ];
    // Side by side where there is room, each on a ground of its own
    let n = if room >= 760.0 { 2 } else { 1 };
    let card = |e: El| stack(vec![e]).justify(Side::Mid).full().pad(18.0, 14.0).fill(p.surface, 20.0);
    let mut prefs: Vec<El> = prefs.into_iter().map(card).collect();
    let last = if n == 2 { prefs.pop() } else { None };
    let mut set = vec![grid(n, 10.0, 10.0, prefs).full()];
    set.extend(last);
    let mut kids = vec![app.title(t("nav.settings")), col(10.0, set).full()];
    let shown: Vec<_> = app.tools.list.iter().filter(|t| t.size > 0 && app.offers(&t.id)).cloned().collect();
    let tools = shown.iter().map(|tool| tool_card(app, tool)).collect();
    let n = ((room + 10.0) / 290.0).clamp(1.0, 3.0) as usize;
    kids.push(col(12.0, vec![app.head(t("set.tools")), grid(n, 10.0, 10.0, tools).full(), app.fine(t("set.voice.note"))]).full());
    let about = |app: &App, k: &str, s: String, more: Option<String>| { let mut l = vec![text(t(k), NAME, p.ink), app.small(s)]; l.extend(more.map(|m| app.fine(m))); col(6.0, l).full().pad(20.0, 18.0).fill(p.surface, 20.0) };
    let both = vec![about(app, "set.storage", tf("set.storage.text", &[("n", number(app.docs.count()))]), None), about(app, "set.about", t("set.about.text"), Some(format!("Aangan {}", env!("CARGO_PKG_VERSION"))))];
    kids.push(grid(if room >= 760.0 { 2 } else { 1 }, 10.0, 10.0, both).full());
    page(app, id("settings"), 1400.0, 28.0, kids)
}
fn tool_card(app: &mut App, tool: &Tool) -> El {
    let p = app.p;
    let here = app.tools.has(&tool.id);
    let (label, part) = app.getting(tool);
    let (mark, ground) = match tool.id.as_str() { "voice" | "voice-hq" => ("speaker", p.pink), "ear" => ("mic", p.pink), "eye" => ("camera", p.amber), "pdf" => ("file", p.amber), "keys" => ("write", p.green), _ => ("words", p.green) };
    let mut head = vec![text(t(&format!("tool.{}", tool.id)), NAME, p.ink)];
    if here { head.push(icon("check", p.translit.ink, 20.0)) }
    let words = col(2.0, vec![flow(8.0, 0.0, head), text(t(&format!("tool.{}.text", tool.id)), SMALL.at(13.5, 1.45), p.second), app.credit(tool)]);
    let key = tool.id.clone();
    let button = if here { app.button(id(("drop", &key)), t("tool.remove"), Btn::Quiet, None, move |a| a.tools.remove(&key)).moved(-14.0, 0.0) } else { app.button(id(("get", &key)), label, Btn::Bare, Some("download"), move |a| { let k = key.clone(); a.go_on(async move { work::download(&k).await; }); }).when(part.is_none()) };
    let at = app.ui.anim(id(("tide", &tool.id)), part.unwrap_or(0.0), 300.0);
    let sign = stack(vec![icon(mark, p.ink, 22.0)]).mid().size(44.0, 44.0).fill(ground.deep, 14.0);
    let inside = col(8.0, vec![row(14.0, vec![sign, words.grow()]).align(Side::Start).full(), button]).justify(Side::Between).full().pads([18.0, 18.0, 18.0, 14.0]);
    // The colour fills the card as the tool comes
    let mut e = col(0.0, vec![draw(move |d, r| { d.fill(r, 20.0, ground.fill); if at > 0.0 { d.clipped(Rect::new(r.x, r.y, r.w * at, r.h), |d| d.fill(r, 20.0, ground.deep)) } }).full(), inside]).full();
    e.kind = Kind::Under;
    e
}
