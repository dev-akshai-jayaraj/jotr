use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};

pub const CAPTURE: &str = "capture";
pub const DASHBOARD: &str = "dashboard";

/// Places the popup under the mouse pointer (clamped to that monitor's work
/// area). Windows delivers touchpad scroll/swipe gestures to the window under
/// the pointer, so this lets swipes reach the popup without clicking it first.
fn position_under_cursor(w: &WebviewWindow) -> tauri::Result<()> {
    let cursor = w.cursor_position()?;
    let Some(monitor) = w.monitor_from_point(cursor.x, cursor.y)?.or(w.primary_monitor()?) else {
        return w.center();
    };
    let area = monitor.work_area();
    let size = w.outer_size()?;
    let margin = (12.0 * monitor.scale_factor()) as i32;

    let (w_px, h_px) = (size.width as i32, size.height as i32);
    let (left, top) = (area.position.x, area.position.y);
    let (right, bottom) = (left + area.size.width as i32, top + area.size.height as i32);

    // Pointer lands near the top of the text area.
    let x = (cursor.x as i32 - w_px / 2).clamp(left + margin, (right - w_px - margin).max(left + margin));
    let y = (cursor.y as i32 - h_px / 4).clamp(top + margin, (bottom - h_px - margin).max(top + margin));
    w.set_position(PhysicalPosition::new(x, y))
}

pub fn show_capture(app: &AppHandle) {
    let Some(w) = app.get_webview_window(CAPTURE) else { return };
    if !w.is_visible().unwrap_or(false) {
        if let Err(e) = position_under_cursor(&w) {
            log::warn!("Could not position popup at cursor: {e}");
            let _ = w.center();
        }
    }
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit("capture:opened", ());
}

/// Asks the capture UI to close; it decides how to handle unsaved text.
pub fn request_capture_close(app: &AppHandle) {
    let _ = app.emit("capture:close-requested", ());
}

/// Shortcut handler: open the popup, or close it if it is already focused.
pub fn toggle_capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(CAPTURE) {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            request_capture_close(app);
            return;
        }
    }
    show_capture(app);
}

pub fn hide_capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(CAPTURE) {
        let _ = w.hide();
    }
}

/// Shows the dashboard, optionally switching to "notes", "tags" or "settings".
pub fn show_dashboard(app: &AppHandle, view: Option<&str>) {
    let Some(w) = app.get_webview_window(DASHBOARD) else { return };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    if let Some(view) = view {
        let _ = app.emit("dashboard:navigate", view);
    }
}
