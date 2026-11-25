use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::services::images as images_svc;
use crate::state::AppState;

const MAX_EXPORT_BYTES: usize = 200 * 1024 * 1024;

/// Decodes the `encodeURIComponent` output used for the file-name header.
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok());
            if let Some(b) = hex {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() { "Jotr".to_string() } else { cleaned }
}

/// Shows a Save dialog (modal to the calling window) and writes the exported
/// document. Returns the saved path, or None if the user cancelled.
/// The document bytes are the raw IPC body; `x-qn-file-name` (URI-encoded) and
/// `x-qn-kind` headers carry the suggested name and format.
#[tauri::command]
pub async fn save_export(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> AppResult<Option<String>> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(AppError::Validation("Expected document data.".into()));
    };
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let kind = header("x-qn-kind");
    let file_name = percent_decode(&header("x-qn-file-name"));
    let (label, ext) = match kind.as_str() {
        "pdf" => ("PDF document", "pdf"),
        "docx" => ("Word document", "docx"),
        _ => return Err(AppError::Validation(format!("Unsupported export format \"{kind}\"."))),
    };
    if data.is_empty() || data.len() > MAX_EXPORT_BYTES {
        return Err(AppError::Validation("The exported document is empty or too large.".into()));
    }

    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export notes")
        .add_filter(label, &[ext])
        .set_file_name(format!("{}.{ext}", sanitize_file_name(&file_name)));
    if let Ok(docs) = app.path().document_dir() {
        dialog = dialog.set_directory(docs);
    }

    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let mut path: PathBuf = chosen
        .into_path()
        .map_err(|e| AppError::Other(format!("Could not use that location: {e}")))?;
    if path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case(ext)) != Some(true) {
        path.set_extension(ext);
    }

    std::fs::write(&path, data)
        .map_err(|e| AppError::Other(format!("Could not save {}: {e}", path.display())))?;
    log::info!("Exported {} bytes as {ext}", data.len());

    if let Ok(mut recent) = state.exports.lock() {
        recent.push(path.clone());
    }
    Ok(Some(path.display().to_string()))
}

/// Placeholder the frontend uses for the images folder; replaced once the
/// user has chosen where the Markdown file goes.
const IMAGES_DIR_TOKEN: &str = "{{QN_IMAGES_DIR}}";

/// Saves a Markdown export. Referenced note images are copied into a
/// `<name>_images` folder next to the .md file so the links keep working.
#[tauri::command]
pub async fn save_markdown(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_name: String,
    text: String,
    images: Vec<String>,
) -> AppResult<Option<String>> {
    if text.len() > MAX_EXPORT_BYTES {
        return Err(AppError::Validation("The exported document is too large.".into()));
    }
    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export notes")
        .add_filter("Markdown", &["md"])
        .set_file_name(format!("{}.md", sanitize_file_name(&file_name)));
    if let Ok(docs) = app.path().document_dir() {
        dialog = dialog.set_directory(docs);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let mut path: PathBuf = chosen
        .into_path()
        .map_err(|e| AppError::Other(format!("Could not use that location: {e}")))?;
    if path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("md")) != Some(true) {
        path.set_extension("md");
    }

    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "notes".into());
    let dir_name = format!("{stem}_images");
    let mut body = text;
    let wanted: Vec<&String> = images.iter().filter(|n| images_svc::is_valid_name(n)).collect();
    if !wanted.is_empty() {
        let target = path.with_file_name(&dir_name);
        std::fs::create_dir_all(&target)?;
        for name in wanted {
            let src = state.paths.images.join(name);
            if src.is_file() {
                std::fs::copy(&src, target.join(name))?;
            }
        }
    }
    // Spaces would break plain Markdown image paths.
    body = body.replace(IMAGES_DIR_TOKEN, &dir_name.replace(' ', "%20"));

    std::fs::write(&path, body.as_bytes())
        .map_err(|e| AppError::Other(format!("Could not save {}: {e}", path.display())))?;
    log::info!("Exported markdown ({} images)", images.len());
    if let Ok(mut recent) = state.exports.lock() {
        recent.push(path.clone());
    }
    Ok(Some(path.display().to_string()))
}

/// Opens (or reveals in Explorer) a file this session exported. Other paths are refused.
#[tauri::command]
pub fn open_export(app: AppHandle, state: State<'_, AppState>, path: String, reveal: bool) -> AppResult<()> {
    let path = PathBuf::from(path);
    let known = state.exports.lock().map(|r| r.contains(&path)).unwrap_or(false);
    if !known {
        return Err(AppError::Validation("Only files exported by Jotr can be opened here.".into()));
    }
    let result = if reveal {
        app.opener().reveal_item_in_dir(&path)
    } else {
        app.opener().open_path(path.to_string_lossy(), None::<&str>)
    };
    result.map_err(|e| AppError::Other(format!("Could not open the file: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_and_sanitizes_file_names() {
        assert_eq!(percent_decode("Caf%C3%A9%20plan"), "Café plan");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(sanitize_file_name("a/b:c*?.."), "abc");
        assert_eq!(sanitize_file_name("  "), "Jotr");
    }
}
