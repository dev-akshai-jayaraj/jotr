use tauri::{AppHandle, Emitter, State};

use crate::error::AppResult;
use crate::services::notes::{self, Note, NoteFilter};
use crate::state::AppState;

fn changed(app: &AppHandle) {
    let _ = app.emit("notes-changed", ());
}

/// A note was added or removed, so the number of notes shown for each tag changed too.
fn count_changed(app: &AppHandle) {
    changed(app);
    let _ = app.emit("tags-changed", ());
}

#[tauri::command]
pub fn list_notes(state: State<'_, AppState>, filter: Option<NoteFilter>) -> AppResult<Vec<Note>> {
    notes::list(&*state.db()?, &filter.unwrap_or_default())
}

#[tauri::command]
pub fn get_note(state: State<'_, AppState>, id: String) -> AppResult<Note> {
    notes::get(&*state.db()?, &id)
}

#[tauri::command]
pub fn create_note(
    app: AppHandle,
    state: State<'_, AppState>,
    title: Option<String>,
    content: String,
    tag_ids: Vec<String>,
    ignored_words: Vec<String>,
) -> AppResult<Note> {
    let result = notes::create(&mut *state.db()?, title.as_deref().unwrap_or(""), &content, &tag_ids, &ignored_words);
    match &result {
        Ok(note) => {
            log::info!("Created note {} with {} tag(s)", note.id, note.tags.len());
            count_changed(&app);
        }
        Err(e) => log::error!("Failed to create note: {e}"),
    }
    result
}

#[tauri::command]
pub fn update_note(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: Option<String>,
    content: String,
    tag_ids: Vec<String>,
    expected: Option<String>,
) -> AppResult<Note> {
    let mut conn = state.db()?;
    let tags_before = notes::get(&conn, &id).map(|n| n.tags);
    let result = notes::update(&mut conn, &id, title.as_deref().unwrap_or(""), &content, &tag_ids, expected.as_deref());
    drop(conn);
    match &result {
        // The tag list shows how many notes have each tag.
        Ok(note) if tags_before.is_ok_and(|before| before != note.tags) => count_changed(&app),
        Ok(_) => changed(&app),
        Err(e) => log::error!("Failed to update note {id}: {e}"),
    }
    result
}

#[tauri::command]
pub fn set_note_pinned(app: AppHandle, state: State<'_, AppState>, id: String, pinned: bool) -> AppResult<()> {
    notes::set_pinned(&*state.db()?, &id, pinned)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn list_trash(state: State<'_, AppState>) -> AppResult<Vec<Note>> {
    notes::list_trash(&*state.db()?)
}

#[tauri::command]
pub fn trash_note(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    notes::trash(&*state.db()?, &id)?;
    log::info!("Moved note {id} to Trash");
    count_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn restore_note(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    notes::restore(&*state.db()?, &id)?;
    log::info!("Restored note {id} from Trash");
    count_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn delete_note_forever(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    notes::delete_forever(&*state.db()?, &id)?;
    log::info!("Permanently deleted note {id}");
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn empty_trash(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let count = notes::empty_trash(&*state.db()?)?;
    log::info!("Emptied Trash ({count} note(s))");
    changed(&app);
    Ok(())
}
