-- Migration 3: optional user-editable note name. Empty = derive from content.
ALTER TABLE notes ADD COLUMN title TEXT NOT NULL DEFAULT '';
