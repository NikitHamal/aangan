//! Regression tests for dirty-gated repaints on pointer hover, leave, and interactive drags.
use aangan::{
    app::{App, Shell, View},
    docs::{Fresh, Page, Para},
    screens::pages,
    store::t,
    ui::{
        act,
        board::{Board, Hands},
        canvas::Canvas,
        event, id, Cursor, Event,
    },
};
use std::{fs, path::PathBuf, rc::Rc, sync::Arc};

struct Silent;
impl Shell for Silent {
    fn open_link(&self, _: &str) {}
    fn pick(&self, _: bool) -> Vec<PathBuf> { vec![] }
    fn save_as(&self, _: &str) -> Option<PathBuf> { None }
    fn notify(&self, _: &str) {}
}

struct Stage {
    app: App,
    c: Canvas,
    scale: f32,
    now: f64,
}

impl Stage {
    fn new(tag: &str, w: f32, h: f32) -> Stage {
        let dir = std::env::temp_dir().join(format!("aangan-repaint-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("state.json"), r#"{"app":"en","ready":true}"#).unwrap();
        let mut app = App::new(&dir, Arc::new(|| {}), Rc::new(Silent));
        app.ui.still = true;
        Stage { app, c: Canvas::new(w as usize, h as usize), scale: 1.0, now: 1.0 }
    }

    fn frame(&mut self) {
        self.now += 16.0;
        self.app.work(self.now);
        self.app.frame(&mut self.c, self.scale, self.now);
    }

    fn settle(&mut self) {
        for _ in 0..120 {
            self.frame();
            if !self.app.ui.live {
                return;
            }
        }
        panic!("ui did not settle to live = false");
    }

    fn send(&mut self, e: Event) {
        self.now += 8.0;
        self.app.ui.now = self.now;
        event(&mut self.app, e);
    }
}

#[test]
fn hover_and_leave_do_not_mark_live_and_update_cursor() {
    let mut s = Stage::new("hover", 1280.0, 800.0);
    s.app.go(View::Words);
    s.settle();
    assert!(!s.app.ui.live);

    // Locate a button (Cursor::Hand), the search text field (Cursor::Text), and empty margin (Cursor::Arrow).
    let btn_rect = s
        .app
        .ui
        .names()
        .into_iter()
        .find(|(name, _)| name == &t("nav.pages"))
        .expect("nav.pages button should exist")
        .1;
    let btn_pt = (btn_rect.x + btn_rect.w / 2.0, btn_rect.y + btn_rect.h / 2.0);

    // Find a point inside the search edit box by scanning downwards along the center column.
    let mut edit_pt = None;
    for yi in (40..360).step_by(6) {
        let pt = (420.0, yi as f32);
        s.send(Event::Move(pt.0, pt.1));
        assert!(!s.app.ui.live, "hover probe must not set ui.live");
        if s.app.ui.cursor == Cursor::Text {
            edit_pt = Some(pt);
            break;
        }
    }
    let edit_pt = edit_pt.expect("search text field should produce Cursor::Text on hover");
    let empty_pt = (1270.0, 790.0);

    // Dispatch 100+ Event::Move and Event::Leave events across buttons, text, and empty space.
    for i in 0..40 {
        let dx = (i % 5) as f32;
        s.send(Event::Move(btn_pt.0 + dx, btn_pt.1));
        assert!(!s.app.ui.live);
        assert_eq!(s.app.ui.cursor, Cursor::Hand);

        s.send(Event::Move(edit_pt.0 + dx, edit_pt.1));
        assert!(!s.app.ui.live);
        assert_eq!(s.app.ui.cursor, Cursor::Text);

        s.send(Event::Move(empty_pt.0 - dx, empty_pt.1));
        assert!(!s.app.ui.live);
        assert_eq!(s.app.ui.cursor, Cursor::Arrow);

        s.send(Event::Leave);
        assert!(!s.app.ui.live);
        assert_eq!(s.app.ui.cursor, Cursor::Arrow);
    }

    // Verify 1,000 simulated hover Event::Move calls trigger zero ui.live transitions.
    let mut live_count = 0usize;
    for i in 0..1000 {
        let pt = match i % 3 {
            0 => btn_pt,
            1 => edit_pt,
            _ => empty_pt,
        };
        s.send(Event::Move(pt.0 + (i % 4) as f32, pt.1));
        if s.app.ui.live {
            live_count += 1;
            s.app.ui.live = false;
        }
    }
    assert_eq!(live_count, 0, "plain hover Event::Move should never mark ui.live");
}

#[test]
fn interactive_moves_mark_live() {
    // 1. Text selection (ui.selecting)
    {
        let mut s = Stage::new("select", 1280.0, 800.0);
        s.app.go(View::Words);
        s.settle();

        let mut edit_pt = None;
        for yi in (40..360).step_by(6) {
            let pt = (420.0, yi as f32);
            s.send(Event::Move(pt.0, pt.1));
            if s.app.ui.cursor == Cursor::Text {
                edit_pt = Some(pt);
                break;
            }
        }
        let (ex, ey) = edit_pt.expect("edit field should be hittable");
        s.send(Event::Down(ex, ey, false));
        s.send(Event::Up(ex, ey));
        for ch in "water cycle".chars() {
            s.send(Event::Char(ch));
        }
        s.settle();
        assert!(!s.app.ui.live);

        // Start drag-selecting inside the edit field.
        s.send(Event::Down(ex, ey, false));
        assert!(s.app.ui.live);
        s.frame();
        s.app.ui.live = false;

        for i in 1..=5 {
            s.send(Event::Move(ex + i as f32 * 10.0, ey));
            assert!(s.app.ui.live, "Event::Move while selecting text must set ui.live (step {i})");
            s.app.ui.live = false;
        }
        s.send(Event::Up(ex + 50.0, ey));
        assert!(s.app.ui.live);
    }

    // 2. Touch drag scrolling (ui.dragging)
    {
        let mut s = Stage::new("drag", 390.0, 600.0);
        let paras = (0..24)
            .map(|i| {
                Rc::new(Para {
                    text: format!("Paragraph {i}: The sun warms the sea and the water turns to vapour and rises into clouds."),
                    ..Para::default()
                })
            })
            .collect();
        let doc = s
            .app
            .docs
            .add(Fresh {
                title: "Scroll test".into(),
                from: "text",
                pages: vec![Page::written(paras)],
                ..Fresh::default()
            })
            .unwrap();
        pages::show(&mut s.app, &doc, None);
        s.settle();
        assert!(!s.app.ui.live);

        let (x, y) = (195.0, 420.0);
        s.send(Event::Down(x, y, true));
        assert!(s.app.ui.live);
        s.app.ui.live = false;

        // Drag upward past the 8px touch threshold and continue dragging.
        for i in 1..=5 {
            s.send(Event::Move(x, y - (i as f32 * 15.0)));
            assert!(s.app.ui.live, "Event::Move while touch-dragging scroll must set ui.live (step {i})");
            s.app.ui.live = false;
        }
        assert!(
            s.app.ui.rolls.values().any(|r| r.at > 0.0),
            "touch drag should advance a scroll container"
        );
        s.send(Event::Up(x, y - 75.0));
        assert!(s.app.ui.live);
    }

    // 3. Pen drawing (ui.pen)
    {
        let mut s = Stage::new("pen", 900.0, 700.0);
        s.app.go(View::Pages);
        let board = Board::new(400.0);
        let hands = Hands {
            drawn: act(|_| {}),
            look: act(|_| {}),
            big: act(|_| {}),
            is_big: false,
        };
        let b = board.clone();
        s.app.show("Board", |_| {}, move |a| {
            vec![a.board(id("test-board"), &b, Some(hands.clone())).high(420.0)]
        });
        s.settle();
        assert!(!s.app.ui.live);

        // Press inside the centered modal sheet's board canvas area.
        let (px, py) = (450.0, 360.0);
        s.send(Event::Down(px, py, false));
        assert!(s.app.ui.live);
        s.app.ui.live = false;

        for i in 1..=5 {
            s.send(Event::Move(px + i as f32 * 12.0, py + i as f32 * 6.0));
            assert!(s.app.ui.live, "Event::Move while drawing with pen must set ui.live (step {i})");
            s.app.ui.live = false;
        }
        s.send(Event::Up(px + 60.0, py + 30.0));
        assert!(s.app.ui.live);
    }
}
