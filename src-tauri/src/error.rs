use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("{0}")]
    Validation(String),
    #[error("{0} was not found. It may have been deleted.")]
    NotFound(String),
    /// The frontend recognises this exact text (CONFLICT in noteService.ts).
    #[error("This note was changed in another window.")]
    Conflict,
    #[error("File error: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Other(String),
}

/// Errors cross the IPC boundary as plain, user-readable strings.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
