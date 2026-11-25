use tauri::{AppHandle, Emitter, State};

use crate::error::AppResult;
use crate::services::notes::{self, Note, NoteFilter};
use crate::state::AppState;

fn changed(app: &AppHandle) {
    let _ = app.emit("notes-changed", ());
}

#[tauri::command]
pub fn list_notes(state: State<'_, AppState>, filter: Option<NoteFilter>) -> AppResult<Vec<Note>> {
    notes::list(&*state.db()?, &filter.unwrap_or_default())
}

#[tauri::command]
pub fn create_note(app: AppHandle, state: State<'_, AppState>, title: Option<String>, content: String, tag_ids: Vec<String>) -> AppResult<Note> {
    let result = notes::create(&mut *state.db()?, title.as_deref().unwrap_or(""), &content, &tag_ids);
    match &result {
        Ok(note) => {
            log::info!("Created note {} with {} tag(s)", note.id, note.tags.len());
            changed(&app);
        }
        Err(e) => log::error!("Failed to create note: {e}"),
    }
    result
}

#[tauri::command]
pub fn update_note(app: AppHandle, state: State<'_, AppState>, id: String, title: Option<String>, content: String, tag_ids: Vec<String>) -> AppResult<Note> {
    let result = notes::update(&mut *state.db()?, &id, title.as_deref().unwrap_or(""), &content, &tag_ids);
    match &result {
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
pub fn delete_note(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    notes::delete(&*state.db()?, &id)?;
    log::info!("Deleted note {id}");
    changed(&app);
    Ok(())
}
