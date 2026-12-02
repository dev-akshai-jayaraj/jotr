use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use crate::autostart;

use crate::error::{AppError, AppResult};
use crate::services::backup::{self, BackupInfo};
use crate::services::settings::{
    self as store, CAPTURE_BEHAVIORS, KEY_CAPTURE_BEHAVIOR, KEY_ONBOARDED, KEY_PALETTE, KEY_SHORTCUT, KEY_SPELL_LANGUAGE, KEY_THEME, PALETTES,
    SWITCHES, THEMES,
};
use crate::shortcuts::{self, ShortcutStatus, DEFAULT_SHORTCUT};
use crate::state::AppState;
use crate::tray;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDto {
    /// The shortcut the user configured (may differ from the active one).
    pub shortcut: String,
    pub active_shortcut: Option<String>,
    pub shortcut_error: Option<String>,
    pub using_fallback: bool,
    pub autostart: bool,
    pub theme: String,
    pub capture_behavior: String,
    pub data_dir: String,
    /// Whether the first-run tour has been completed or skipped.
    pub onboarded: bool,
    /// Selected colour profile id.
    pub palette: String,
    /// Not the installed app: a development build, or one using another notes folder.
    pub development: bool,
    pub autosave: bool,
    pub spellcheck: bool,
    pub autocorrect: bool,
    /// "auto" or a language tag such as "en-GB".
    pub spell_language: String,
}

fn build(app: &AppHandle, state: &AppState) -> AppResult<SettingsDto> {
    let conn = state.db()?;
    let status = state.shortcut_status();
    Ok(SettingsDto {
        shortcut: store::get_or(&conn, KEY_SHORTCUT, DEFAULT_SHORTCUT)?,
        active_shortcut: status.active,
        shortcut_error: status.error,
        using_fallback: status.using_fallback,
        autostart: autostart::is_enabled(app),
        theme: store::get_or(&conn, KEY_THEME, "system")?,
        capture_behavior: store::get_or(&conn, KEY_CAPTURE_BEHAVIOR, "close")?,
        data_dir: state.paths.root.display().to_string(),
        development: crate::state::is_development(),
        onboarded: store::get(&conn, KEY_ONBOARDED)?.is_some(),
        palette: store::get_or(&conn, KEY_PALETTE, PALETTES[0])?,
        autosave: store::is_on(&conn, "autosave")?,
        spellcheck: store::is_on(&conn, "spellcheck")?,
        autocorrect: store::is_on(&conn, "autocorrect")?,
        spell_language: store::get_or(&conn, KEY_SPELL_LANGUAGE, "auto")?,
    })
}

/// Marks the tour as done, or (false) resets it so it plays again.
#[tauri::command]
pub fn set_onboarded(app: AppHandle, state: State<'_, AppState>, done: bool) -> AppResult<SettingsDto> {
    {
        let conn = state.db()?;
        if done {
            store::set(&conn, KEY_ONBOARDED, "1")?;
        } else {
            store::remove(&conn, KEY_ONBOARDED)?;
        }
    }
    broadcast(&app, &state)
}

fn broadcast(app: &AppHandle, state: &AppState) -> AppResult<SettingsDto> {
    let dto = build(app, state)?;
    let _ = app.emit("settings-changed", &dto);
    Ok(dto)
}

#[tauri::command]
pub fn get_settings(app: AppHandle, state: State<'_, AppState>) -> AppResult<SettingsDto> {
    build(&app, &state)
}

#[tauri::command]
pub fn set_shortcut(app: AppHandle, state: State<'_, AppState>, shortcut: String) -> AppResult<SettingsDto> {
    let normalized = shortcuts::normalize(&shortcut)?;
    let previous = state.shortcut_status().active;
    shortcuts::change(&app, previous.as_deref(), &normalized)?;

    store::set(&*state.db()?, KEY_SHORTCUT, &normalized)?;
    let status = ShortcutStatus { active: Some(normalized), error: None, using_fallback: false };
    tray::update_tooltip(&app, &status);
    if let Ok(mut s) = state.shortcut.lock() {
        *s = status;
    }
    broadcast(&app, &state)
}

/// Async so the Windows StartupTask call (MSIX builds) doesn't block the UI thread.
#[tauri::command]
pub async fn set_autostart(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> AppResult<SettingsDto> {
    autostart::set(&app, enabled)?;
    log::info!("Autostart set to {enabled}");
    broadcast(&app, &state)
}

#[tauri::command]
pub fn set_theme(app: AppHandle, state: State<'_, AppState>, theme: String) -> AppResult<SettingsDto> {
    if !THEMES.contains(&theme.as_str()) {
        return Err(AppError::Validation(format!("Unknown theme \"{theme}\".")));
    }
    store::set(&*state.db()?, KEY_THEME, &theme)?;
    broadcast(&app, &state)
}

#[tauri::command]
pub fn set_palette(app: AppHandle, state: State<'_, AppState>, palette: String) -> AppResult<SettingsDto> {
    if !PALETTES.contains(&palette.as_str()) {
        return Err(AppError::Validation(format!("Unknown colour profile \"{palette}\".")));
    }
    store::set(&*state.db()?, KEY_PALETTE, &palette)?;
    broadcast(&app, &state)
}

#[tauri::command]
pub fn set_capture_behavior(app: AppHandle, state: State<'_, AppState>, behavior: String) -> AppResult<SettingsDto> {
    if !CAPTURE_BEHAVIORS.contains(&behavior.as_str()) {
        return Err(AppError::Validation(format!("Unknown capture behavior \"{behavior}\".")));
    }
    store::set(&*state.db()?, KEY_CAPTURE_BEHAVIOR, &behavior)?;
    broadcast(&app, &state)
}

/// Turns one of the on/off settings in `SWITCHES` on or off.
#[tauri::command]
pub fn set_switch(app: AppHandle, state: State<'_, AppState>, name: String, on: bool) -> AppResult<SettingsDto> {
    if !SWITCHES.iter().any(|(known, _)| *known == name) {
        return Err(AppError::Validation(format!("Unknown setting \"{name}\".")));
    }
    store::set(&*state.db()?, &name, if on { "1" } else { "0" })?;
    broadcast(&app, &state)
}

#[tauri::command]
pub fn set_spell_language(app: AppHandle, state: State<'_, AppState>, language: String) -> AppResult<SettingsDto> {
    let valid = !language.is_empty() && language.len() <= 85 && language.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !valid {
        return Err(AppError::Validation(format!("Unknown language \"{language}\".")));
    }
    store::set(&*state.db()?, KEY_SPELL_LANGUAGE, &language)?;
    broadcast(&app, &state)
}

#[tauri::command]
pub fn create_backup(state: State<'_, AppState>) -> AppResult<BackupInfo> {
    let info = backup::create(&*state.db()?, &state.paths.backups, None)?;
    log::info!("Created backup {}", info.name);
    Ok(info)
}

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> AppResult<Vec<BackupInfo>> {
    backup::list(&state.paths.backups)
}

/// Returns the safety backup taken just before restoring.
#[tauri::command]
pub fn restore_backup(app: AppHandle, state: State<'_, AppState>, name: String) -> AppResult<BackupInfo> {
    let safety = {
        let mut conn = state.db()?;
        backup::restore(&mut conn, &state.paths.backups, &name).inspect_err(|e| log::error!("Restore of {name} failed: {e}"))?
    };
    log::info!("Restored backup {name} (safety copy {})", safety.name);
    let _ = app.emit("tags-changed", ());
    let _ = app.emit("notes-changed", ());
    let _ = app.emit("ignored-words-changed", ());
    let _ = broadcast(&app, &state);
    Ok(safety)
}
