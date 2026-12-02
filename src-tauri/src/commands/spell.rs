use tauri::{AppHandle, Emitter, State};

use crate::error::{AppError, AppResult};
use crate::services::ignored_words::{self, IgnoredWords};
use crate::services::settings::{self as store, KEY_SPELL_LANGUAGE};
use crate::services::spell::{self, Issue, SpellStatus};
use crate::state::AppState;

fn language(state: &AppState) -> AppResult<String> {
    store::get_or(&*state.db()?, KEY_SPELL_LANGUAGE, "auto")
}

/// Runs on a worker thread: the first check loads a dictionary, which takes a moment.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| AppError::Other(format!("Spell checking stopped unexpectedly: {e}")))
}

#[tauri::command]
pub async fn spell_status(state: State<'_, AppState>) -> AppResult<SpellStatus> {
    let language = language(&state)?;
    blocking(move || spell::status(language)).await
}

#[tauri::command]
pub async fn spell_check(state: State<'_, AppState>, texts: Vec<String>) -> AppResult<Vec<Vec<Issue>>> {
    let language = language(&state)?;
    blocking(move || spell::check(language, texts)).await?
}

#[tauri::command]
pub async fn spell_suggest(state: State<'_, AppState>, word: String) -> AppResult<Vec<String>> {
    let language = language(&state)?;
    blocking(move || spell::suggest(language, word)).await?
}

#[tauri::command]
pub fn list_ignored_words(state: State<'_, AppState>, note_id: Option<String>) -> AppResult<IgnoredWords> {
    ignored_words::list(&*state.db()?, note_id.as_deref())
}

/// `note_id`: ignore the word in that note only; None: in every note.
#[tauri::command]
pub fn add_ignored_word(app: AppHandle, state: State<'_, AppState>, word: String, note_id: Option<String>) -> AppResult<()> {
    ignored_words::add(&*state.db()?, &word, note_id.as_deref())?;
    let _ = app.emit("ignored-words-changed", ());
    Ok(())
}

#[tauri::command]
pub fn remove_ignored_word(app: AppHandle, state: State<'_, AppState>, word: String, note_id: Option<String>) -> AppResult<()> {
    ignored_words::remove(&*state.db()?, &word, note_id.as_deref())?;
    let _ = app.emit("ignored-words-changed", ());
    Ok(())
}
