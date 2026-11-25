use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::services::images;
use crate::state::AppState;

/// Stores a pasted/dropped/picked image and returns its `qnimg://` reference.
/// The image bytes arrive as the raw IPC body (no JSON encoding overhead).
#[tauri::command]
pub fn save_image(state: State<'_, AppState>, request: Request<'_>) -> AppResult<String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(AppError::Validation("Expected image data.".into()));
    };
    let name = images::save(&state.paths.images, data)?;
    log::info!("Saved image {name} ({} bytes)", data.len());
    Ok(format!("qnimg://{name}"))
}

/// Windows fonts the PDF exporter may embed (wider script/symbol coverage than its built-in font).
const PDF_FONTS: &[&str] = &[
    "segoeui.ttf",
    "segoeuib.ttf",
    "segoeuii.ttf",
    "segoeuiz.ttf",
    "seguisym.ttf",
    "Nirmala.ttc",
    "consola.ttf",
    "consolab.ttf",
];

/// Returns the bytes of one allow-listed Windows font, for embedding in PDFs.
#[tauri::command]
pub fn read_system_font(name: String) -> AppResult<Response> {
    if !PDF_FONTS.contains(&name.as_str()) {
        return Err(AppError::Validation("That font is not available for export.".into()));
    }
    let windir = std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into());
    let path = std::path::Path::new(&windir).join("Fonts").join(&name);
    let bytes = std::fs::read(&path).map_err(|_| AppError::NotFound(format!("The font {name}")))?;
    Ok(Response::new(bytes))
}

/// Opens a link from a note in the default browser / mail app.
/// Only web and mail links are allowed — never local files or other schemes.
#[tauri::command]
pub fn open_link(app: AppHandle, url: String) -> AppResult<()> {
    let lower = url.trim().to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
        return Err(AppError::Validation("Only web (http/https) and email links can be opened.".into()));
    }
    app.opener()
        .open_url(url.trim(), None::<&str>)
        .map_err(|e| AppError::Other(format!("Could not open the link: {e}")))
}
