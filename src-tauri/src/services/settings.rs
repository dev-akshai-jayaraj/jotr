use rusqlite::{params, Connection, OptionalExtension};

use crate::error::AppResult;

pub const KEY_SHORTCUT: &str = "shortcut";
pub const KEY_THEME: &str = "theme";
pub const KEY_CAPTURE_BEHAVIOR: &str = "capture_behavior";
pub const KEY_SHORTCUT_NOTICE: &str = "shortcut_notice_shown_for";
/// Present once the first-run app tour has been finished or skipped.
pub const KEY_ONBOARDED: &str = "onboarded";
pub const KEY_PALETTE: &str = "palette";
/// "auto" or a language tag such as "en-GB".
pub const KEY_SPELL_LANGUAGE: &str = "spell_language";

/// On/off settings and whether they start on.
pub const SWITCHES: &[(&str, bool)] = &[("autosave", true), ("spellcheck", true), ("autocorrect", false)];

pub fn is_on(conn: &Connection, switch: &str) -> AppResult<bool> {
    let default = SWITCHES.iter().any(|(name, on)| *name == switch && *on);
    Ok(get(conn, switch)?.map_or(default, |v| v == "1"))
}

/// Colour profiles (definitions live in the frontend, src/lib/palettes.ts).
pub const PALETTES: &[&str] = &["plum", "pine", "ocean", "nordic", "rose"];

pub fn remove(conn: &Connection, key: &str) -> AppResult<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
    Ok(())
}

pub const THEMES: &[&str] = &["system", "light", "dark"];
pub const CAPTURE_BEHAVIORS: &[&str] = &["close", "clear"];

pub fn get(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0))
        .optional()?)
}

pub fn get_or(conn: &Connection, key: &str, default: &str) -> AppResult<String> {
    Ok(get(conn, key)?.unwrap_or_else(|| default.to_string()))
}

pub fn set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}
