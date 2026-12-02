pub mod backup;
pub mod ignored_words;
pub mod images;
pub mod notes;
pub mod settings;
pub mod spell;
pub mod tags;

use chrono::{SecondsFormat, Utc};

/// Current time as an ISO 8601 UTC timestamp, e.g. `2026-11-24T10:15:00.123Z`.
pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
