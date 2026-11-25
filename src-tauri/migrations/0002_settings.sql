-- Migration 2: key/value settings store and update-time index
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX idx_notes_updated
    ON notes(updated_at DESC);
