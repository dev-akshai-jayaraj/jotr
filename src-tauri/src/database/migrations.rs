use rusqlite::Connection;

use crate::error::{AppError, AppResult};
use crate::services::tags;

/// Versioned migrations. The database's `PRAGMA user_version` records the
/// last applied version. Never edit a shipped migration; add a new one.
const MIGRATIONS: &[(i32, &str)] = &[
    (1, include_str!("../../migrations/0001_initial.sql")),
    (2, include_str!("../../migrations/0002_settings.sql")),
    (3, include_str!("../../migrations/0003_note_title.sql")),
];

pub const LATEST_VERSION: i32 = 3;

pub fn current_version(conn: &Connection) -> AppResult<i32> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

pub fn run(conn: &mut Connection) -> AppResult<()> {
    let current = current_version(conn)?;
    if current > LATEST_VERSION {
        return Err(AppError::Other(format!(
            "The notes database (version {current}) was created by a newer version of Jotr. Please update the app."
        )));
    }

    for (version, sql) in MIGRATIONS.iter().filter(|(v, _)| *v > current) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        if *version == 1 {
            // Default tags are inserted only on first-time initialization.
            tags::seed_defaults(&tx)?;
        }
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
        log::info!("Applied database migration v{version}");
    }
    Ok(())
}
