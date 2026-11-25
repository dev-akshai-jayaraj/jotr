//! Images embedded in notes. Stored as files in the data folder's images\ subfolder
//! and referenced from note text as `qnimg://<uuid>.<ext>`. The webview loads
//! them through the `qnimg` URI scheme served by [`serve`].

use std::borrow::Cow;
use std::fs;
use std::path::Path;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::state::AppState;

pub const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const EXTENSIONS: &[&str] = &["png", "jpg", "gif", "webp"];

/// Identifies the format from the file's magic bytes (never trusts a name or MIME type).
pub fn detect_ext(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if data.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        Some("gif")
    } else if data.len() > 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// `<uuid>.<ext>` only, so names can never escape the images folder.
pub fn is_valid_name(name: &str) -> bool {
    let Some((stem, ext)) = name.split_once('.') else { return false };
    EXTENSIONS.contains(&ext) && Uuid::parse_str(stem).is_ok() && stem.len() == 36
}

pub fn content_type(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

pub fn save(dir: &Path, data: &[u8]) -> AppResult<String> {
    if data.is_empty() || data.len() > MAX_IMAGE_BYTES {
        return Err(AppError::Validation("Images must be smaller than 20 MB.".into()));
    }
    let ext = detect_ext(data)
        .ok_or_else(|| AppError::Validation("Only PNG, JPEG, GIF and WebP images are supported.".into()))?;
    fs::create_dir_all(dir)?;
    let name = format!("{}.{ext}", Uuid::new_v4());
    fs::write(dir.join(&name), data)?;
    Ok(name)
}

fn respond(status: StatusCode, content_type: &str, body: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        // Lets the export code draw images onto a canvas without tainting it.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
        .body(Cow::<'static, [u8]>::Owned(body))
        .unwrap_or_else(|_| Response::new(Cow::Borrowed(&[][..])))
}

/// Handler for the `qnimg` URI scheme.
pub fn serve(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let name = request.uri().path().trim_start_matches('/');
    if !is_valid_name(name) {
        return respond(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec());
    }
    let Some(state) = app.try_state::<AppState>() else {
        return respond(StatusCode::SERVICE_UNAVAILABLE, "text/plain", Vec::new());
    };
    match fs::read(state.paths.images.join(name)) {
        Ok(bytes) => respond(StatusCode::OK, content_type(name), bytes),
        Err(_) => respond(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_names_and_detects_types() {
        assert!(is_valid_name("0f8fad5b-d9cb-469f-a165-70867728950e.png"));
        assert!(!is_valid_name("../secret.png"));
        assert!(!is_valid_name("0f8fad5b-d9cb-469f-a165-70867728950e.exe"));
        assert!(!is_valid_name("abc.png"));
        assert_eq!(detect_ext(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0]), Some("png"));
        assert_eq!(detect_ext(b"MZ\x90\x00"), None);
    }

    #[test]
    fn saves_with_detected_extension() {
        let dir = tempfile::tempdir().unwrap();
        let name = save(dir.path(), b"GIF89a\x01\x00").unwrap();
        assert!(name.ends_with(".gif") && is_valid_name(&name));
        assert!(save(dir.path(), b"not an image").is_err());
    }
}
