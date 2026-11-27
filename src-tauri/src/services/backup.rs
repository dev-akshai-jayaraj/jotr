use std::fs;
use std::path::Path;

use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{backup::Progress, Connection, DatabaseName, OpenFlags};
use serde::Serialize;

use crate::database::{self, migrations};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub size_bytes: u64,
    pub created_at: String,
}

fn info(path: &Path) -> AppResult<BackupInfo> {
    let meta = fs::metadata(path)?;
    let modified: DateTime<Utc> = meta.modified()?.into();
    Ok(BackupInfo {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        size_bytes: meta.len(),
        created_at: modified.to_rfc3339_opts(SecondsFormat::Millis, true),
    })
}

/// Writes a consistent snapshot of the live database using SQLite's backup API.
pub fn create(conn: &Connection, dir: &Path, suffix: Option<&str>) -> AppResult<BackupInfo> {
    fs::create_dir_all(dir)?;
    let stamp = Utc::now().format("%Y%m%d-%H%M%S-%3f");
    let name = match suffix {
        Some(s) => format!("jotr-{stamp}-{s}.db"),
        None => format!("jotr-{stamp}.db"),
    };
    let path = dir.join(name);
    conn.backup(DatabaseName::Main, &path, None)?;
    info(&path)
}

pub fn list(dir: &Path) -> AppResult<Vec<BackupInfo>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_file() && path.extension().is_some_and(|e| e == "db") {
            items.push(info(&path)?);
        }
    }
    items.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(items)
}

fn verify(path: &Path) -> AppResult<()> {
    let src = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let integrity: String = src.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if integrity != "ok" {
        return Err(AppError::Validation("This backup file is damaged and cannot be restored.".into()));
    }
    let tables: i64 = src.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('notes', 'tags', 'note_tags')",
        [],
        |r| r.get(0),
    )?;
    if tables != 3 {
        return Err(AppError::Validation("This file is not a Jotr backup.".into()));
    }
    if migrations::current_version(&src)? > migrations::LATEST_VERSION {
        return Err(AppError::Validation(
            "This backup was created by a newer version of Jotr.".into(),
        ));
    }
    Ok(())
}

/// A plain `<name>.db` file name inside the backups folder. Besides `/`, `\` and
/// `..`, this rejects `:` so Windows drive-relative paths (`C:x.db`, which
/// `Path::join` resolves outside the folder) and alternate data streams can't be used.
fn is_backup_name(name: &str) -> bool {
    name.ends_with(".db")
        && name.len() > 3
        && !name.contains("..")
        && !name.chars().any(|c| matches!(c, '/' | '\\' | ':') || c.is_control())
}

/// Restores a named backup over the live database. A safety backup of the
/// current state is written first and its info returned.
pub fn restore(conn: &mut Connection, dir: &Path, name: &str) -> AppResult<BackupInfo> {
    if !is_backup_name(name) {
        return Err(AppError::Validation("Invalid backup name.".into()));
    }
    let path = dir.join(name);
    if !path.is_file() {
        return Err(AppError::NotFound("The backup".into()));
    }
    verify(&path)?;

    let safety = create(conn, dir, Some("pre-restore"))?;
    conn.restore(DatabaseName::Main, &path, None::<fn(Progress)>)?;
    database::configure(conn)?;
    migrations::run(conn)?;
    Ok(safety)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::notes;

    #[test]
    fn backup_and_restore_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let backups = dir.path().join("backups");
        let mut conn = database::open(&dir.path().join("q.db"), &backups).unwrap();
        notes::create(&mut conn, "", "keep me", &[]).unwrap();
        let b = create(&conn, &backups, None).unwrap();
        notes::create(&mut conn, "", "added later", &[]).unwrap();
        assert_eq!(notes::list(&conn, &Default::default()).unwrap().len(), 2);

        restore(&mut conn, &backups, &b.name).unwrap();
        let after = notes::list(&conn, &Default::default()).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].content, "keep me");
        assert_eq!(list(&backups).unwrap().len(), 2); // original + pre-restore
        assert!(restore(&mut conn, &backups, "../evil.db").is_err());
        assert!(restore(&mut conn, &backups, "C:evil.db").is_err());
        assert!(restore(&mut conn, &backups, "x.db:stream.db").is_err());
        assert!(!is_backup_name(".db"));
        assert!(is_backup_name(&b.name));
    }
}
