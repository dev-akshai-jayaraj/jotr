//! Quitting from the tray without losing edits: both windows save first and then confirm.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::windows;

/// Longer than the database may wait for a lock (5 seconds).
const TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Default, PartialEq)]
enum Outcome {
    #[default]
    Waiting,
    Exit,
    /// A window still has changes it couldn't save.
    Ask,
}

#[derive(Default)]
struct Request {
    /// Windows that haven't answered yet.
    pending: HashSet<String>,
    unsaved: bool,
    active: bool,
    /// Tells an old timeout apart from the current request.
    id: u64,
}

impl Request {
    /// Returns the request's id, or None if one is already running.
    fn start(&mut self, labels: &[&str]) -> Option<u64> {
        if self.active {
            return None;
        }
        *self = Request { pending: labels.iter().map(|l| l.to_string()).collect(), unsaved: false, active: true, id: self.id + 1 };
        Some(self.id)
    }

    fn answer(&mut self, label: &str, saved: bool) -> Outcome {
        if !self.active || !self.pending.remove(label) {
            return Outcome::Waiting;
        }
        self.unsaved |= !saved;
        if self.pending.is_empty() { self.finish() } else { Outcome::Waiting }
    }

    fn time_out(&mut self, id: u64) -> Outcome {
        if self.active && self.id == id { self.finish() } else { Outcome::Waiting }
    }

    fn finish(&mut self) -> Outcome {
        self.active = false;
        if self.unsaved { Outcome::Ask } else { Outcome::Exit }
    }
}

#[derive(Default)]
pub struct ExitState(Mutex<Request>);

fn update(app: &AppHandle, change: impl FnOnce(&mut Request) -> Outcome) {
    let outcome = match app.state::<ExitState>().0.lock() {
        Ok(mut request) => change(&mut request),
        Err(_) => Outcome::Exit,
    };
    match outcome {
        Outcome::Waiting => {}
        Outcome::Exit => app.exit(0),
        Outcome::Ask => {
            let handle = app.clone();
            app.dialog()
                .message("Some changes haven't been saved.\n\nExit anyway and lose them?")
                .title("Jotr")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom("Exit anyway".into(), "Keep Jotr open".into()))
                .show(move |exit| {
                    if exit {
                        handle.exit(0);
                    }
                });
        }
    }
}

/// Asks both windows to save. A window that doesn't answer in time can't block the exit.
pub fn request(app: &AppHandle) {
    let id = app.state::<ExitState>().0.lock().ok().and_then(|mut r| r.start(&[windows::CAPTURE, windows::DASHBOARD]));
    let Some(id) = id else { return };
    let _ = app.emit("app:exit-requested", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(TIMEOUT);
        update(&app, |r| {
            let outcome = r.time_out(id);
            if outcome != Outcome::Waiting {
                log::warn!("Exit: no answer from {:?}", r.pending);
            }
            outcome
        });
    });
}

/// A window's answer. `saved` is false if it still has changes that aren't stored.
pub fn answer(app: &AppHandle, label: &str, saved: bool) {
    update(app, |r| r.answer(label, saved));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_both_windows() {
        let mut r = Request::default();
        r.start(&["a", "b"]).unwrap();
        assert!(r.start(&["a", "b"]).is_none(), "already running");
        assert_eq!(r.answer("a", true), Outcome::Waiting);
        assert_eq!(r.answer("a", false), Outcome::Waiting, "only the first answer counts");
        assert_eq!(r.answer("b", true), Outcome::Exit);
    }

    #[test]
    fn asks_when_something_is_unsaved_and_can_be_retried() {
        let mut r = Request::default();
        let first = r.start(&["a", "b"]).unwrap();
        r.answer("a", false);
        assert_eq!(r.answer("b", true), Outcome::Ask);

        let second = r.start(&["a", "b"]).unwrap();
        assert_eq!(r.time_out(first), Outcome::Waiting, "an old timeout is ignored");
        assert_eq!(r.time_out(second), Outcome::Exit);

        let third = r.start(&["a", "b"]).unwrap();
        r.answer("b", false);
        assert_eq!(r.time_out(third), Outcome::Ask);
    }
}
