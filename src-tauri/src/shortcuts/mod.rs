//! Global shortcut registration with an explicit fallback.
//!
//! Windows or another app may already own a shortcut, so registration can fail.
//! We never report a shortcut as active unless the OS accepted the registration.

use std::str::FromStr;

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::error::{AppError, AppResult};

pub const DEFAULT_SHORTCUT: &str = "Alt+X";
pub const FALLBACK_SHORTCUT: &str = "Ctrl+Shift+Q";

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    /// The shortcut the OS actually accepted, if any.
    pub active: Option<String>,
    /// Why the configured shortcut is not the active one.
    pub error: Option<String>,
    pub using_fallback: bool,
}

/// Human-readable form, e.g. "Super+Q" -> "Win+Q".
pub fn display(accel: &str) -> String {
    accel.replace("Super", "Win")
}

/// Normalizes user input like "win + shift + n" into "Shift+Super+N" order
/// Ctrl, Alt, Shift, Super, Key, and checks that it parses.
pub fn normalize(input: &str) -> AppResult<String> {
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut sup = false;
    let mut key: Option<String> = None;

    for raw in input.split('+').map(str::trim).filter(|s| !s.is_empty()) {
        match raw.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            "win" | "windows" | "super" | "meta" | "cmd" | "command" => sup = true,
            _ => {
                if key.is_some() {
                    return Err(AppError::Validation("A shortcut can contain only one non-modifier key.".into()));
                }
                let k = if raw.chars().count() == 1 { raw.to_ascii_uppercase() } else { raw.to_string() };
                key = Some(k);
            }
        }
    }

    let key = key.ok_or_else(|| AppError::Validation("A shortcut needs a key, e.g. Ctrl+Shift+Q.".into()))?;
    if !(ctrl || alt || shift || sup) {
        return Err(AppError::Validation("A shortcut needs at least one modifier (Ctrl, Alt, Shift or Win).".into()));
    }

    let mut parts: Vec<&str> = Vec::new();
    if ctrl { parts.push("Ctrl"); }
    if alt { parts.push("Alt"); }
    if shift { parts.push("Shift"); }
    if sup { parts.push("Super"); }
    parts.push(&key);
    let normalized = parts.join("+");

    Shortcut::from_str(&normalized)
        .map_err(|e| AppError::Validation(format!("\"{}\" is not a supported shortcut: {e}", display(&normalized))))?;
    Ok(normalized)
}

fn register(app: &AppHandle, accel: &str) -> Result<(), String> {
    let shortcut = Shortcut::from_str(accel).map_err(|e| format!("Invalid shortcut {}: {e}", display(accel)))?;
    app.global_shortcut()
        .register(shortcut)
        .map_err(|e| format!("Windows refused to register {} ({e}). It is probably reserved by Windows or another app.", display(accel)))
}

fn unregister(app: &AppHandle, accel: &str) {
    if let Ok(shortcut) = Shortcut::from_str(accel) {
        if let Err(e) = app.global_shortcut().unregister(shortcut) {
            log::warn!("Failed to unregister {accel}: {e}");
        }
    }
}

/// Registers the configured shortcut, falling back to Ctrl+Shift+Q.
pub fn init(app: &AppHandle, configured: &str) -> ShortcutStatus {
    match register(app, configured) {
        Ok(()) => {
            log::info!("Registered global shortcut {configured}");
            ShortcutStatus { active: Some(configured.to_string()), error: None, using_fallback: false }
        }
        Err(err) => {
            log::warn!("{err}");
            if configured == FALLBACK_SHORTCUT {
                return ShortcutStatus { active: None, error: Some(err), using_fallback: false };
            }
            match register(app, FALLBACK_SHORTCUT) {
                Ok(()) => {
                    log::info!("Registered fallback shortcut {FALLBACK_SHORTCUT}");
                    ShortcutStatus { active: Some(FALLBACK_SHORTCUT.to_string()), error: Some(err), using_fallback: true }
                }
                Err(err2) => {
                    log::error!("{err2}");
                    ShortcutStatus { active: None, error: Some(format!("{err} {err2}")), using_fallback: false }
                }
            }
        }
    }
}

/// Switches to `new` only if it registers; the previous shortcut stays active otherwise.
pub fn change(app: &AppHandle, previous: Option<&str>, new: &str) -> AppResult<()> {
    if previous == Some(new) {
        return Ok(());
    }
    register(app, new).map_err(AppError::Validation)?;
    if let Some(prev) = previous {
        unregister(app, prev);
    }
    log::info!("Global shortcut changed to {new}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_shortcuts() {
        assert_eq!(normalize("win+q").unwrap(), "Super+Q");
        // The defaults must already be in normalised form (they're stored and compared as-is).
        assert_eq!(normalize(DEFAULT_SHORTCUT).unwrap(), DEFAULT_SHORTCUT);
        assert_eq!(normalize(FALLBACK_SHORTCUT).unwrap(), FALLBACK_SHORTCUT);
        assert_eq!(normalize("Shift + ctrl + q").unwrap(), "Ctrl+Shift+Q");
        assert_eq!(normalize("Ctrl+Alt+Space").unwrap(), "Ctrl+Alt+Space");
        assert!(normalize("Q").is_err());
        assert!(normalize("Ctrl+Shift").is_err());
        assert!(normalize("Ctrl+A+B").is_err());
    }
}
