pub mod migrations;

use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

use crate::error::AppResult;
use crate::services::backup;

/// Opens the database, enables foreign keys, takes a safety backup if an
/// upgrade is pending, and applies any outstanding migrations.
pub fn open(db_path: &Path, backups_dir: &Path) -> AppResult<Connection> {
    let mut conn = Connection::open(db_path)?;
    configure(&conn)?;

    let current = migrations::current_version(&conn)?;
    if current > 0 && current < migrations::LATEST_VERSION {
        let info = backup::create(&conn, backups_dir, Some(&format!("pre-migration-v{current}")))?;
        log::info!("Backed up database before migration: {}", info.name);
    }

    migrations::run(&mut conn)?;
    Ok(conn)
}

/// Per-connection settings. Must be applied to every connection.
pub fn configure(conn: &Connection) -> AppResult<()> {
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.busy_timeout(Duration::from_secs(5))?;
    Ok(())
}
