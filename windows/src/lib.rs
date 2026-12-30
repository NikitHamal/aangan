//! Aangan for Windows: point it at any page, and it reads, translates and explains the words.
//!
//! Everything but the window itself (`main.rs`) runs on any system, so the tests can use the whole app on Linux.
pub mod app;
pub mod bring;
pub mod camera;
pub mod dll;
pub mod docs;
pub mod hand;
pub mod net;
pub mod pdf;
pub mod screens;
pub mod socket;
pub mod sound;
pub mod store;
pub mod task;
pub mod teacher;
pub mod tools;
pub mod translate;
pub mod ui;
pub mod work;
