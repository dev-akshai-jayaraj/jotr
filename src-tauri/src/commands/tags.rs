use tauri::{AppHandle, Emitter, State};

use crate::error::AppResult;
use crate::services::tags::{self, Tag, TagWithCount};
use crate::state::AppState;

/// Tag edits change how notes render too, so both views refresh.
fn changed(app: &AppHandle) {
    let _ = app.emit("tags-changed", ());
    let _ = app.emit("notes-changed", ());
}

#[tauri::command]
pub fn list_tags(state: State<'_, AppState>) -> AppResult<Vec<TagWithCount>> {
    tags::list(&*state.db()?)
}

#[tauri::command]
pub fn create_tag(app: AppHandle, state: State<'_, AppState>, name: String, color: String) -> AppResult<Tag> {
    let tag = tags::create(&*state.db()?, &name, &color)?;
    log::info!("Created tag {}", tag.id);
    changed(&app);
    Ok(tag)
}

#[tauri::command]
pub fn update_tag(app: AppHandle, state: State<'_, AppState>, id: String, name: String, color: String) -> AppResult<Tag> {
    let tag = tags::update(&*state.db()?, &id, &name, &color)?;
    changed(&app);
    Ok(tag)
}

#[tauri::command]
pub fn delete_tag(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    tags::delete(&*state.db()?, &id)?;
    log::info!("Deleted tag {id}");
    changed(&app);
    Ok(())
}
