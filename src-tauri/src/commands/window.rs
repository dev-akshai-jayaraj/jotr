use tauri::{AppHandle, WebviewWindow};

use crate::{exit, windows};

#[tauri::command]
pub fn hide_capture(app: AppHandle) {
    windows::hide_capture(&app);
}

#[tauri::command]
pub fn open_capture(app: AppHandle) {
    windows::show_capture(&app);
}

#[tauri::command]
pub fn open_dashboard(app: AppHandle, view: Option<String>) {
    windows::show_dashboard(&app, view.as_deref());
}

/// A window's answer to "app:exit-requested".
#[tauri::command]
pub fn exit_ready(window: WebviewWindow, app: AppHandle, saved: bool) {
    exit::answer(&app, window.label(), saved);
}
