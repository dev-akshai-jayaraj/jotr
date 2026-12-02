use rusqlite::Connection;

use crate::error::{AppError, AppResult};
use crate::services::tags;

/// Versioned migrations. The database's `PRAGMA user_version` records the
/// last applied version. Never edit a shipped migration; add a new one.
const MIGRATIONS: &[(i32, &str)] = &[
    (1, include_str!("../../migrations/0001_initial.sql")),
    (2, include_str!("../../migrations/0002_settings.sql")),
    (3, include_str!("../../migrations/0003_note_title.sql")),
    (4, include_str!("../../migrations/0004_trash_and_ignored_words.sql")),
];

pub const LATEST_VERSION: i32 = 4;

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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::notes;

    #[test]
    fn upgrades_a_version_3_database_without_touching_notes() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::database::configure(&conn).unwrap();
        for (version, sql) in MIGRATIONS.iter().filter(|(v, _)| *v <= 3) {
            conn.execute_batch(sql).unwrap();
            conn.pragma_update(None, "user_version", version).unwrap();
        }
        conn.execute_batch(
            "INSERT INTO notes (id, title, content, is_pinned, created_at, updated_at) VALUES ('n', 'T', 'text', 1, 'c', 'u');
             INSERT INTO tags (id, name, color, created_at) VALUES ('t', 'Tag', '#000000', 'c');
             INSERT INTO note_tags VALUES ('n', 't');",
        )
        .unwrap();

        run(&mut conn).unwrap();
        assert_eq!(current_version(&conn).unwrap(), LATEST_VERSION);
        let all = notes::list(&conn, &Default::default()).unwrap();
        assert_eq!(all.len(), 1);
        let n = &all[0];
        assert_eq!((n.title.as_str(), n.content.as_str(), n.is_pinned, n.updated_at.as_str()), ("T", "text", true, "u"));
        assert_eq!((n.tags.len(), &n.deleted_at), (1, &None));
    }
}
