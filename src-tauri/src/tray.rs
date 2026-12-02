use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

use crate::shortcuts::{display, ShortcutStatus};
use crate::{exit, windows};

pub const TRAY_ID: &str = "main";

pub fn tooltip(status: &ShortcutStatus) -> String {
    let name = if crate::state::is_development() { "Jotr (development)" } else { "Jotr" };
    match &status.active {
        Some(s) => format!("{name} - {} to capture", display(s)),
        None => format!("{name} - no shortcut active (see Settings)"),
    }
}

pub fn create(app: &AppHandle, status: &ShortcutStatus) -> tauri::Result<()> {
    let new_note = MenuItem::with_id(app, "new_note", "New Note", true, None::<&str>)?;
    let dashboard = MenuItem::with_id(app, "dashboard", "Open Dashboard", true, None::<&str>)?;
    let tags = MenuItem::with_id(app, "tags", "Manage Tags", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let exit = MenuItem::with_id(app, "exit", "Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&new_note, &dashboard, &tags, &settings, &separator, &exit])?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| tauri::Error::AssetNotFound("default window icon".into()))?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip(tooltip(status))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "new_note" => windows::show_capture(app),
            "dashboard" => windows::show_dashboard(app, Some("notes")),
            "tags" => windows::show_dashboard(app, Some("tags")),
            "settings" => windows::show_dashboard(app, Some("settings")),
            "exit" => {
                log::info!("Exit requested from tray");
                exit::request(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                windows::show_dashboard(tray.app_handle(), None);
            }
        })
        .build(app)?;
    Ok(())
}

pub fn update_tooltip(app: &AppHandle, status: &ShortcutStatus) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip(status)));
    }
}
