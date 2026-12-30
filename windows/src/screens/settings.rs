//! Settings: languages, look and downloads.
use super::*;
use crate::{app::*, store::*, tools::Tool, ui::{canvas::*, kit::*}, work};

pub fn setting<T: Clone + PartialEq + 'static>(app: &mut App, key: &'static str, options: Vec<(T, String)>, now: &T, f: impl Fn(&mut App, T) + 'static) -> El {
    let (n, s) = (app.name(t(key)), app.segments(id(("set", key)), options, now, f));
    flow(24.0, 8.0, vec![n, s]).justify(Side::Between).full()
}

pub fn view(app: &mut App) -> El {
    let mut kids = vec![app.title(t("nav.settings"))];
    let (theme, motion, slow, notify, online, voice_model) = (app.state.theme, app.state.motion, app.state.slow, app.state.notify, app.state.online, app.state.voice_model.clone());
    let two = || vec![(true, t("set.on")), (false, t("set.off"))];
    kids.push(setting(app, "set.app", vec![(false, "नेपाली".into()), (true, "English".into())], &english(), |a, v| { set_english(v); a.state.save() }));
    kids.push(setting(app, "set.theme", vec![(crate::store::Look::Auto, t("set.auto")), (crate::store::Look::Light, t("set.light")), (crate::store::Look::Dark, t("set.dark"))], &theme, |a, v| { a.state.theme = v; a.state.save() }));
    kids.push(setting(app, "set.motion", vec![(crate::store::Motion::Auto, t("set.auto")), (crate::store::Motion::Off, t("set.off"))], &motion, |a, v| { a.state.motion = v; a.state.save(); a.sync_still() }));
    kids.push(setting(app, "set.speed", vec![(false, t("set.normal")), (true, t("set.slow"))], &slow, |a, v| { a.state.slow = v; a.state.save() }));
    kids.push(setting(app, "set.voice.model", vec![("voice".to_string(), t("set.voice.lite")), ("voice-hq".to_string(), t("set.voice.hq"))], &voice_model, |a, v| { a.state.voice_model = v; a.state.save() }));
    kids.push(setting(app, "set.notify", two(), &notify, |a, v| { a.state.notify = v; a.state.save() }));
    kids.push(setting(app, "set.online", two(), &online, |a, v| { a.state.online = v; a.state.save() }));
    let head = |app: &App, k: &str| app.head(t(k)).pads([0.0, 20.0, 0.0, 0.0]);
    kids.push(head(app, "set.tools"));
    let shown: Vec<_> = app.tools.list.iter().filter(|t| t.size > 0 && app.offers(&t.id)).cloned().collect();
    for tool in shown { kids.push(tool_row(app, &tool)) }
    kids.push(app.fine(t("set.voice.note")));
    kids.push(head(app, "set.storage"));
    kids.push(app.lead(tf("set.storage.text", &[("n", number(app.docs.count()))])));
    kids.push(head(app, "set.about"));
    kids.push(app.lead(t("set.about.text")));
    kids.push(app.fine(format!("Aangan {}", env!("CARGO_PKG_VERSION"))));
    page(app, id("settings"), 760.0, 20.0, kids)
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
