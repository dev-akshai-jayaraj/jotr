use std::collections::{HashMap, HashSet};

use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row, Transaction};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::services::{ignored_words, now_iso, tags::Tag};

pub const MAX_NOTE_LEN: usize = 100_000;
pub const MAX_TITLE_LEN: usize = 120;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    /// User-given name; empty means "derive from the first line".
    pub title: String,
    pub content: String,
    pub is_pinned: bool,
    pub created_at: String,
    /// Changes with every edit, so it also identifies a version of the note (see [`update`]).
    pub updated_at: String,
    /// When the note was moved to Trash, or None if it wasn't.
    pub deleted_at: Option<String>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NoteFilter {
    pub query: Option<String>,
    pub tag_ids: Vec<String>,
    /// true: note must have every selected tag; false: any of them.
    pub match_all: bool,
    /// "newest" (default), "oldest", or "updated".
    pub sort: Option<String>,
}

fn validate_content(content: &str) -> AppResult<String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("A note cannot be empty.".into()));
    }
    if trimmed.chars().count() > MAX_NOTE_LEN {
        return Err(AppError::Validation(format!(
            "Notes are limited to {MAX_NOTE_LEN} characters."
        )));
    }
    Ok(trimmed.to_string())
}

fn validate_title(title: &str) -> AppResult<String> {
    let title = title.trim();
    if title.chars().count() > MAX_TITLE_LEN {
        return Err(AppError::Validation(format!("Note names are limited to {MAX_TITLE_LEN} characters.")));
    }
    Ok(title.to_string())
}

fn dedupe(ids: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    ids.iter().filter(|id| seen.insert(id.as_str())).cloned().collect()
}

fn escape_like(s: &str) -> String {
    s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

fn row_to_note(r: &Row) -> rusqlite::Result<Note> {
    Ok(Note {
        id: r.get(0)?,
        content: r.get(1)?,
        is_pinned: r.get(2)?,
        created_at: r.get(3)?,
        updated_at: r.get(4)?,
        title: r.get(5)?,
        deleted_at: r.get(6)?,
        tags: Vec::new(),
    })
}

fn set_note_tags(tx: &Transaction, note_id: &str, tag_ids: &[String]) -> AppResult<()> {
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", params![note_id])?;
    for tag_id in tag_ids {
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1)",
            params![tag_id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(AppError::Validation(
                "One of the selected tags no longer exists. Please review the tag selection.".into(),
            ));
        }
        tx.execute(
            "INSERT INTO note_tags (note_id, tag_id) VALUES (?1, ?2)",
            params![note_id, tag_id],
        )?;
    }
    Ok(())
}

fn tags_by_note(conn: &Connection, note_id: Option<&str>) -> AppResult<HashMap<String, Vec<Tag>>> {
    let mut stmt = conn.prepare(
        "SELECT nt.note_id, t.id, t.name, t.color, t.created_at
         FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
         WHERE (?1 IS NULL OR nt.note_id = ?1)
         ORDER BY t.created_at ASC, t.rowid ASC",
    )?;
    let rows = stmt.query_map(params![note_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            Tag { id: r.get(1)?, name: r.get(2)?, color: r.get(3)?, created_at: r.get(4)? },
        ))
    })?;
    let mut map: HashMap<String, Vec<Tag>> = HashMap::new();
    for row in rows {
        let (nid, tag) = row?;
        map.entry(nid).or_default().push(tag);
    }
    Ok(map)
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Note> {
    let mut note = conn
        .query_row(
            "SELECT id, content, is_pinned, created_at, updated_at, title, deleted_at FROM notes WHERE id = ?1",
            params![id],
            row_to_note,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound("The note".into()))?;
    note.tags = tags_by_note(conn, Some(id))?.remove(id).unwrap_or_default();
    Ok(note)
}

pub fn list(conn: &Connection, filter: &NoteFilter) -> AppResult<Vec<Note>> {
    let mut sql = String::from(
        "SELECT n.id, n.content, n.is_pinned, n.created_at, n.updated_at, n.title, n.deleted_at
         FROM notes n WHERE n.deleted_at IS NULL",
    );
    let mut args: Vec<String> = Vec::new();

    if let Some(q) = filter.query.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
        args.push(format!("%{}%", escape_like(q)));
        let i = args.len();
        sql.push_str(&format!(" AND (n.content LIKE ?{i} ESCAPE '\\' OR n.title LIKE ?{i} ESCAPE '\\')"));
    }

    let tag_ids = dedupe(&filter.tag_ids);
    if !tag_ids.is_empty() {
        let start = args.len();
        let placeholders: Vec<String> =
            (0..tag_ids.len()).map(|i| format!("?{}", start + i + 1)).collect();
        args.extend(tag_ids.iter().cloned());
        let required = if filter.match_all { tag_ids.len() } else { 1 };
        sql.push_str(&format!(
            " AND n.id IN (SELECT note_id FROM note_tags WHERE tag_id IN ({}) \
             GROUP BY note_id HAVING COUNT(DISTINCT tag_id) >= {required})",
            placeholders.join(", ")
        ));
    }

    let order = match filter.sort.as_deref() {
        Some("oldest") => "n.created_at ASC",
        Some("updated") => "n.updated_at DESC",
        _ => "n.created_at DESC",
    };
    sql.push_str(&format!(" ORDER BY n.is_pinned DESC, {order}"));

    let mut stmt = conn.prepare(&sql)?;
    let mut notes = stmt
        .query_map(params_from_iter(args.iter()), row_to_note)?
        .collect::<Result<Vec<_>, _>>()?;
    add_tags(conn, &mut notes)?;
    Ok(notes)
}

fn add_tags(conn: &Connection, notes: &mut [Note]) -> AppResult<()> {
    let mut tag_map = tags_by_note(conn, None)?;
    for note in notes.iter_mut() {
        note.tags = tag_map.remove(&note.id).unwrap_or_default();
    }
    Ok(())
}

/// Notes in Trash, most recently deleted first.
pub fn list_trash(conn: &Connection) -> AppResult<Vec<Note>> {
    let mut stmt = conn.prepare(
        "SELECT id, content, is_pinned, created_at, updated_at, title, deleted_at
         FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC",
    )?;
    let mut notes = stmt.query_map([], row_to_note)?.collect::<Result<Vec<_>, _>>()?;
    add_tags(conn, &mut notes)?;
    Ok(notes)
}

/// Inserts the note, its tag links and its ignored words in one transaction.
pub fn create(conn: &mut Connection, title: &str, content: &str, tag_ids: &[String], ignored: &[String]) -> AppResult<Note> {
    let title = validate_title(title)?;
    let content = validate_content(content)?;
    let tag_ids = dedupe(tag_ids);
    let id = Uuid::new_v4().to_string();
    let ts = now_iso();

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO notes (id, title, content, is_pinned, created_at, updated_at) VALUES (?1, ?2, ?3, 0, ?4, ?4)",
        params![id, title, content, ts],
    )?;
    set_note_tags(&tx, &id, &tag_ids)?;
    for word in ignored {
        ignored_words::add(&tx, word, Some(&id))?;
    }
    tx.commit()?;

    get(conn, &id)
}

/// `expected` is the `updated_at` of the version the changes were made to. If the note
/// has changed since (in the other window), nothing is written and `Conflict` is returned.
pub fn update(
    conn: &mut Connection,
    id: &str,
    title: &str,
    content: &str,
    tag_ids: &[String],
    expected: Option<&str>,
) -> AppResult<Note> {
    let title = validate_title(title)?;
    let content = validate_content(content)?;
    let tag_ids = dedupe(tag_ids);

    let tx = conn.transaction()?;
    let version: String = tx
        .query_row("SELECT updated_at FROM notes WHERE id = ?1 AND deleted_at IS NULL", params![id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::NotFound("The note".into()))?;
    if expected.is_some_and(|e| e != version) {
        return Err(AppError::Conflict);
    }
    // Two saves within a millisecond must still be different versions.
    let mut now = now_iso();
    while now == version {
        std::thread::sleep(std::time::Duration::from_millis(1));
        now = now_iso();
    }
    tx.execute(
        "UPDATE notes SET title = ?1, content = ?2, updated_at = ?3 WHERE id = ?4",
        params![title, content, now, id],
    )?;
    set_note_tags(&tx, id, &tag_ids)?;
    tx.commit()?;

    get(conn, id)
}

pub fn set_pinned(conn: &Connection, id: &str, pinned: bool) -> AppResult<()> {
    let changed = conn.execute("UPDATE notes SET is_pinned = ?1 WHERE id = ?2", params![pinned, id])?;
    if changed == 0 {
        return Err(AppError::NotFound("The note".into()));
    }
    Ok(())
}

fn expect_one(changed: usize) -> AppResult<()> {
    if changed == 0 {
        return Err(AppError::NotFound("The note".into()));
    }
    Ok(())
}

pub fn trash(conn: &Connection, id: &str) -> AppResult<()> {
    expect_one(conn.execute("UPDATE notes SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL", params![now_iso(), id])?)
}

pub fn restore(conn: &Connection, id: &str) -> AppResult<()> {
    expect_one(conn.execute("UPDATE notes SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL", params![id])?)
}

/// Permanently deletes a note. It must already be in Trash.
pub fn delete_forever(conn: &Connection, id: &str) -> AppResult<()> {
    expect_one(conn.execute("DELETE FROM notes WHERE id = ?1 AND deleted_at IS NOT NULL", params![id])?)
}

/// Permanently deletes everything in Trash and returns how many notes that was.
pub fn empty_trash(conn: &Connection) -> AppResult<usize> {
    Ok(conn.execute("DELETE FROM notes WHERE deleted_at IS NOT NULL", [])?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::tags as tag_svc;

    fn db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::database::configure(&conn).unwrap();
        crate::database::migrations::run(&mut conn).unwrap();
        conn
    }

    #[test]
    fn seeds_default_tags_once() {
        let mut conn = db();
        assert_eq!(tag_svc::list(&conn).unwrap().len(), 5);
        crate::database::migrations::run(&mut conn).unwrap();
        assert_eq!(tag_svc::list(&conn).unwrap().len(), 5);
    }

    #[test]
    fn create_with_multiple_tags_and_search() {
        let mut conn = db();
        let tags = tag_svc::list(&conn).unwrap();
        let ids = vec![tags[0].tag.id.clone(), tags[1].tag.id.clone(), tags[0].tag.id.clone()];
        let note = create(&mut conn, "", "  Buy milk 100% fresh  ", &ids, &[]).unwrap();
        assert_eq!(note.content, "Buy milk 100% fresh");
        assert_eq!(note.tags.len(), 2);

        let found = list(&conn, &NoteFilter { query: Some("100%".into()), ..Default::default() }).unwrap();
        assert_eq!(found.len(), 1);
        let none = list(&conn, &NoteFilter { query: Some("x_y".into()), ..Default::default() }).unwrap();
        assert!(none.is_empty());
    }

    #[test]
    fn tag_filter_any_and_all() {
        let mut conn = db();
        let tags = tag_svc::list(&conn).unwrap();
        let (a, b) = (tags[0].tag.id.clone(), tags[1].tag.id.clone());
        create(&mut conn, "", "only a", &[a.clone()], &[]).unwrap();
        create(&mut conn, "", "a and b", &[a.clone(), b.clone()], &[]).unwrap();
        let any = NoteFilter { tag_ids: vec![a.clone(), b.clone()], ..Default::default() };
        assert_eq!(list(&conn, &any).unwrap().len(), 2);
        let all = NoteFilter { tag_ids: vec![a, b], match_all: true, ..Default::default() };
        assert_eq!(list(&conn, &all).unwrap().len(), 1);
    }

    #[test]
    fn rejects_empty_note_and_rolls_back_bad_tag() {
        let mut conn = db();
        assert!(create(&mut conn, "", "   ", &[], &[]).is_err());
        assert!(create(&mut conn, "", "hello", &["missing".into()], &[]).is_err());
        assert!(list(&conn, &NoteFilter::default()).unwrap().is_empty());
    }

    #[test]
    fn deleting_tag_keeps_notes_and_color_change_propagates() {
        let mut conn = db();
        let tag = tag_svc::create(&conn, "Errands", "#123abc").unwrap();
        assert_eq!(tag.color, "#123ABC");
        let note = create(&mut conn, "", "post office", &[tag.id.clone()], &[]).unwrap();
        tag_svc::update(&conn, &tag.id, "Errands", "#00FF00").unwrap();
        assert_eq!(get(&conn, &note.id).unwrap().tags[0].color, "#00FF00");
        tag_svc::delete(&conn, &tag.id).unwrap();
        let after = get(&conn, &note.id).unwrap();
        assert!(after.tags.is_empty());
        assert_eq!(after.content, "post office");
    }

    #[test]
    fn duplicate_tag_names_ignore_case_and_colors_validated() {
        let conn = db();
        assert!(tag_svc::create(&conn, "work", "#000000").is_err());
        assert!(tag_svc::create(&conn, "New", "blue").is_err());
        assert!(tag_svc::create(&conn, "New", "#12345").is_err());
        assert!(tag_svc::create(&conn, "New", "#ABCDEF").is_ok());
    }

    #[test]
    fn titles_are_saved_searched_and_validated() {
        let mut conn = db();
        let note = create(&mut conn, "  Groceries  ", "milk", &[], &[]).unwrap();
        assert_eq!(note.title, "Groceries");
        let found = list(&conn, &NoteFilter { query: Some("grocer".into()), ..Default::default() }).unwrap();
        assert_eq!(found.len(), 1);
        let renamed = update(&mut conn, &note.id, "Shopping", "milk", &[], None).unwrap();
        assert_eq!(renamed.title, "Shopping");
        assert!(create(&mut conn, &"x".repeat(MAX_TITLE_LEN + 1), "body", &[], &[]).is_err());
    }

    #[test]
    fn pinned_notes_sort_first() {
        let mut conn = db();
        let first = create(&mut conn, "", "first", &[], &[]).unwrap();
        create(&mut conn, "", "second", &[], &[]).unwrap();
        set_pinned(&conn, &first.id, true).unwrap();
        let notes = list(&conn, &NoteFilter::default()).unwrap();
        assert_eq!(notes[0].id, first.id);
        assert!(notes[0].is_pinned);
    }

    #[test]
    fn update_detects_changes_from_another_window() {
        let mut conn = db();
        let v1 = create(&mut conn, "", "one", &[], &[]).unwrap();
        let v2 = update(&mut conn, &v1.id, "", "two", &[], Some(&v1.updated_at)).unwrap();
        assert_ne!(v1.updated_at, v2.updated_at);

        let stale = update(&mut conn, &v1.id, "", "lost?", &[], Some(&v1.updated_at));
        assert!(matches!(stale, Err(AppError::Conflict)));
        assert_eq!(get(&conn, &v1.id).unwrap().content, "two");

        let v3 = update(&mut conn, &v1.id, "", "three", &[], Some(&v2.updated_at)).unwrap();
        set_pinned(&conn, &v1.id, true).unwrap(); // pinning isn't an edit
        assert!(update(&mut conn, &v1.id, "", "four", &[], Some(&v3.updated_at)).is_ok());
    }

    #[test]
    fn trash_hides_restores_and_deletes() {
        let mut conn = db();
        let tag = tag_svc::list(&conn).unwrap()[0].tag.id.clone();
        let count = |conn: &Connection| tag_svc::list(conn).unwrap()[0].note_count;
        let a = create(&mut conn, "", "a", &[tag.clone()], &[]).unwrap().id;
        let b = create(&mut conn, "", "b", &[], &[]).unwrap().id;
        assert!(delete_forever(&conn, &a).is_err(), "only notes in Trash can be deleted for good");

        trash(&conn, &a).unwrap();
        assert!(trash(&conn, &a).is_err());
        assert_eq!(list(&conn, &NoteFilter::default()).unwrap().len(), 1);
        assert_eq!(count(&conn), 0);
        let trashed = list_trash(&conn).unwrap();
        assert_eq!((trashed.len(), trashed[0].tags.len()), (1, 1));
        assert!(trashed[0].deleted_at.is_some());
        assert!(matches!(update(&mut conn, &a, "", "x", &[], None), Err(AppError::NotFound(_))), "a late save can't change it");

        restore(&conn, &a).unwrap();
        assert!(restore(&conn, &a).is_err());
        assert_eq!(count(&conn), 1);
        assert_eq!(get(&conn, &a).unwrap().content, "a");

        trash(&conn, &a).unwrap();
        delete_forever(&conn, &a).unwrap();
        assert!(get(&conn, &a).is_err());
        trash(&conn, &b).unwrap();
        assert_eq!(empty_trash(&conn).unwrap(), 1);
        assert!(list_trash(&conn).unwrap().is_empty());
    }
}
