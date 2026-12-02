-- Migration 4: Trash, and words the spell checker ignores.
-- deleted_at is set while a note is in Trash.
ALTER TABLE notes ADD COLUMN deleted_at TEXT;

-- Words are stored in lower case. note_id NULL = ignored in every note.
CREATE TABLE ignored_words (
    word TEXT NOT NULL,
    note_id TEXT,

    FOREIGN KEY (note_id)
        REFERENCES notes(id) ON DELETE CASCADE
);

-- Two indexes because SQLite treats NULLs as different from each other.
CREATE UNIQUE INDEX idx_ignored_words_all
    ON ignored_words(word) WHERE note_id IS NULL;

CREATE UNIQUE INDEX idx_ignored_words_note
    ON ignored_words(note_id, word) WHERE note_id IS NOT NULL;
