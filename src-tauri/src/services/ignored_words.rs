//! Words the spell checker ignores, in one note or in every note.

use rusqlite::{params, Connection};
use serde::Serialize;

use crate::error::{AppError, AppResult};

const MAX_WORD_LEN: usize = 100;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct IgnoredWords {
    /// Ignored in every note.
    pub all: Vec<String>,
    /// Ignored in the requested note only.
    pub note: Vec<String>,
}

/// Lower case in any alphabet, so "Jotr" and "jotr" are the same word.
/// The frontend's `wordKey` does the same before looking words up.
fn normalize(word: &str) -> AppResult<String> {
    let word = word.trim().replace('\u{2019}', "'").to_lowercase();
    if word.is_empty() || word.chars().count() > MAX_WORD_LEN || word.contains(char::is_whitespace) {
        return Err(AppError::Validation("Only single words can be ignored.".into()));
    }
    Ok(word)
}

pub fn list(conn: &Connection, note_id: Option<&str>) -> AppResult<IgnoredWords> {
    let words = |sql: &str, id: Option<&str>| -> AppResult<Vec<String>> {
        let mut stmt = conn.prepare(sql)?;
        let rows = match id {
            Some(id) => stmt.query_map(params![id], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?,
            None => stmt.query_map([], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?,
        };
        Ok(rows)
    };
    Ok(IgnoredWords {
        all: words("SELECT word FROM ignored_words WHERE note_id IS NULL ORDER BY word", None)?,
        note: match note_id {
            Some(id) => words("SELECT word FROM ignored_words WHERE note_id = ?1 ORDER BY word", Some(id))?,
            None => Vec::new(),
        },
    })
}

/// Adding a word twice is fine.
pub fn add(conn: &Connection, word: &str, note_id: Option<&str>) -> AppResult<()> {
    conn.execute("INSERT OR IGNORE INTO ignored_words (word, note_id) VALUES (?1, ?2)", params![normalize(word)?, note_id])?;
    Ok(())
}

pub fn remove(conn: &Connection, word: &str, note_id: Option<&str>) -> AppResult<()> {
    conn.execute("DELETE FROM ignored_words WHERE word = ?1 AND note_id IS ?2", params![normalize(word)?, note_id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::notes;

    #[test]
    fn keeps_note_and_app_wide_words_apart() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::database::configure(&conn).unwrap();
        crate::database::migrations::run(&mut conn).unwrap();
        let a = notes::create(&mut conn, "", "a", &[], &["Zyx".into(), "zyx".into()]).unwrap().id;
        let b = notes::create(&mut conn, "", "b", &[], &[]).unwrap().id;

        add(&conn, "Jotr", None).unwrap();
        add(&conn, "JOTR", None).unwrap();
        add(&conn, "ÉTÉ", Some(&b)).unwrap();
        add(&conn, "don\u{2019}tt", Some(&b)).unwrap();

        assert_eq!(list(&conn, Some(&a)).unwrap(), IgnoredWords { all: vec!["jotr".into()], note: vec!["zyx".into()] });
        assert_eq!(list(&conn, Some(&b)).unwrap().note, ["don'tt", "été"]);
        assert!(list(&conn, None).unwrap().note.is_empty());

        remove(&conn, "Zyx", None).unwrap(); // only the app-wide list
        assert_eq!(list(&conn, Some(&a)).unwrap().note, ["zyx"]);
        remove(&conn, "jotr", None).unwrap();
        assert!(list(&conn, None).unwrap().all.is_empty());

        assert!(add(&conn, "two words", None).is_err());
        assert!(add(&conn, " ", None).is_err());

        // They go with the note, but only when it is deleted for good.
        notes::trash(&conn, &a).unwrap();
        assert_eq!(list(&conn, Some(&a)).unwrap().note, ["zyx"]);
        notes::delete_forever(&conn, &a).unwrap();
        assert!(list(&conn, Some(&a)).unwrap().note.is_empty());
    }
}
