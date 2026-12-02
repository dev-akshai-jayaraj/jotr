use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::services::now_iso;

pub const MAX_TAG_NAME_LEN: usize = 32;

pub const DEFAULT_TAGS: &[(&str, &str)] = &[
    ("Work", "#3B82F6"),
    ("Personal", "#22C55E"),
    ("Important", "#F59E0B"),
    ("Ideas", "#A855F7"),
    ("Urgent", "#EF4444"),
];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagWithCount {
    #[serde(flatten)]
    pub tag: Tag,
    pub note_count: i64,
}

pub fn seed_defaults(conn: &Connection) -> AppResult<()> {
    let base = Utc::now();
    for (i, (name, color)) in DEFAULT_TAGS.iter().enumerate() {
        // Offset by a millisecond each so the default order is stable.
        let ts = (base + Duration::milliseconds(i as i64)).to_rfc3339_opts(SecondsFormat::Millis, true);
        conn.execute(
            "INSERT OR IGNORE INTO tags (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![Uuid::new_v4().to_string(), name, color, ts],
        )?;
    }
    Ok(())
}

pub fn validate_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::Validation("Tag name cannot be empty.".into()));
    }
    if name.chars().count() > MAX_TAG_NAME_LEN {
        return Err(AppError::Validation(format!(
            "Tag names are limited to {MAX_TAG_NAME_LEN} characters."
        )));
    }
    Ok(name.to_string())
}

/// Accepts `#RRGGBB` (any case) and returns it upper-cased.
pub fn validate_color(color: &str) -> AppResult<String> {
    let color = color.trim();
    let valid = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return Err(AppError::Validation(format!(
            "\"{color}\" is not a valid color. Use a hex value like #3B82F6."
        )));
    }
    Ok(color.to_ascii_uppercase())
}

fn ensure_name_available(conn: &Connection, name: &str, exclude_id: Option<&str>) -> AppResult<()> {
    let taken: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM tags WHERE name = ?1 COLLATE NOCASE AND (?2 IS NULL OR id <> ?2))",
        params![name, exclude_id],
        |r| r.get(0),
    )?;
    if taken {
        return Err(AppError::Validation(format!("A tag named \"{name}\" already exists.")));
    }
    Ok(())
}

fn get(conn: &Connection, id: &str) -> AppResult<Tag> {
    conn.query_row(
        "SELECT id, name, color, created_at FROM tags WHERE id = ?1",
        params![id],
        |r| Ok(Tag { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, created_at: r.get(3)? }),
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound("The tag".into()))
}

pub fn list(conn: &Connection) -> AppResult<Vec<TagWithCount>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name, t.color, t.created_at,
                (SELECT COUNT(*) FROM note_tags nt JOIN notes n ON n.id = nt.note_id
                 WHERE nt.tag_id = t.id AND n.deleted_at IS NULL)
         FROM tags t
         ORDER BY t.created_at ASC, t.rowid ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(TagWithCount {
            tag: Tag { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, created_at: r.get(3)? },
            note_count: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn create(conn: &Connection, name: &str, color: &str) -> AppResult<Tag> {
    let name = validate_name(name)?;
    let color = validate_color(color)?;
    ensure_name_available(conn, &name, None)?;
    let tag = Tag { id: Uuid::new_v4().to_string(), name, color, created_at: now_iso() };
    conn.execute(
        "INSERT INTO tags (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![tag.id, tag.name, tag.color, tag.created_at],
    )?;
    Ok(tag)
}

pub fn update(conn: &Connection, id: &str, name: &str, color: &str) -> AppResult<Tag> {
    let name = validate_name(name)?;
    let color = validate_color(color)?;
    ensure_name_available(conn, &name, Some(id))?;
    let changed = conn.execute(
        "UPDATE tags SET name = ?1, color = ?2 WHERE id = ?3",
        params![name, color, id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("The tag".into()));
    }
    get(conn, id)
}

/// Deletes the tag. Notes are kept; only the note_tags rows cascade away.
pub fn delete(conn: &Connection, id: &str) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM tags WHERE id = ?1", params![id])?;
    if changed == 0 {
        return Err(AppError::NotFound("The tag".into()));
    }
    Ok(())
}
