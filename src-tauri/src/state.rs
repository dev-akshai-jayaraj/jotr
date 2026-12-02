use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::shortcuts::ShortcutStatus;

/// Locations of user data. Kept separate from the install directory so upgrades
/// and reinstalls never touch notes.
///
/// The folder is chosen in the installer (saved at HKCU\Software\Jotr\DataDir);
/// otherwise it is %APPDATA%\Jotr. `JOTR_DATA_DIR` overrides both (for testing).
///
/// The app used to be called "Quick Notes": data from %APPDATA%\QuickNotes, the
/// `quicknotes.db` file and the old registry setting are migrated automatically.
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub db: PathBuf,
    pub backups: PathBuf,
    pub logs: PathBuf,
    /// Images embedded in notes.
    pub images: PathBuf,
    /// Set when the chosen folder couldn't be used and the default was used instead.
    pub fallback_notice: Option<String>,
}

pub const APP_FOLDER: &str = "Jotr";
pub const DB_FILE: &str = "jotr.db";
/// Registry location written by the installer's "Choose where to keep your notes" page.
pub const DATA_DIR_REG_KEY: &str = r"Software\Jotr";
pub const DATA_DIR_REG_VALUE: &str = "DataDir";

const LEGACY_APP_FOLDER: &str = "QuickNotes";
const LEGACY_DB_FILE: &str = "quicknotes.db";
#[cfg(windows)]
const LEGACY_REG_KEY: &str = r"Software\QuickNotes";

#[cfg(windows)]
fn read_reg_dir(key: &str) -> Option<PathBuf> {
    use winreg::enums::HKEY_CURRENT_USER;
    let value: String = winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(key)
        .and_then(|k| k.get_value(DATA_DIR_REG_VALUE))
        .ok()?;
    let value = value.trim();
    (!value.is_empty()).then(|| PathBuf::from(value))
}

/// The data folder chosen at install time (or via the environment override), if any.
fn configured_data_dir() -> Option<PathBuf> {
    for var in ["JOTR_DATA_DIR", "QUICKNOTES_DATA_DIR"] {
        if let Some(dir) = std::env::var_os(var).filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(dir));
        }
    }
    #[cfg(windows)]
    {
        if let Some(dir) = read_reg_dir(DATA_DIR_REG_KEY) {
            return Some(dir);
        }
        // Chosen in the old "Quick Notes" installer: carry the setting over to the new key.
        if let Some(dir) = read_reg_dir(LEGACY_REG_KEY) {
            use winreg::enums::HKEY_CURRENT_USER;
            if let Ok((key, _)) = winreg::RegKey::predef(HKEY_CURRENT_USER).create_subkey(DATA_DIR_REG_KEY) {
                let _ = key.set_value(DATA_DIR_REG_VALUE, &dir.to_string_lossy().to_string());
            }
            return Some(dir);
        }
    }
    None
}

/// Default data folder under `base` (%APPDATA%). Moves the old "QuickNotes" folder to
/// "Jotr" the first time. If the move isn't possible (e.g. the old app is still running),
/// keeps using the old folder so no notes are ever left behind.
pub fn migrate_default_root(base: &Path) -> PathBuf {
    let root = base.join(APP_FOLDER);
    let legacy = base.join(LEGACY_APP_FOLDER);
    // The installer's folder check can leave an empty "Jotr" folder behind; that
    // shouldn't stop the old data from moving in.
    let is_empty_dir = |p: &Path| std::fs::read_dir(p).map(|mut d| d.next().is_none()).unwrap_or(false);
    if root.is_dir() && legacy.is_dir() && is_empty_dir(&root) {
        let _ = std::fs::remove_dir(&root);
    }
    if !root.exists() && legacy.is_dir() {
        match std::fs::rename(&legacy, &root) {
            Ok(()) => log::info!("Moved data folder {} -> {}", legacy.display(), root.display()),
            Err(e) => {
                log::warn!("Could not move {} to {}: {e}; using the old folder", legacy.display(), root.display());
                return legacy;
            }
        }
    }
    root
}

/// Renames the old database file inside a data folder (only if the new one doesn't exist yet).
pub fn migrate_db_file(root: &Path) {
    let db = root.join(DB_FILE);
    let legacy = root.join(LEGACY_DB_FILE);
    if !db.exists() && legacy.is_file() {
        match std::fs::rename(&legacy, &db) {
            Ok(()) => log::info!("Renamed {} -> {}", legacy.display(), db.display()),
            Err(e) => log::warn!("Could not rename {}: {e}", legacy.display()),
        }
    }
}

impl AppPaths {
    fn at(root: PathBuf) -> Self {
        migrate_db_file(&root);
        // If the rename above failed, keep using the old file rather than starting empty.
        let db = if !root.join(DB_FILE).exists() && root.join(LEGACY_DB_FILE).is_file() {
            root.join(LEGACY_DB_FILE)
        } else {
            root.join(DB_FILE)
        };
        Self {
            db,
            backups: root.join("backups"),
            logs: root.join("logs"),
            images: root.join("images"),
            root,
            fallback_notice: None,
        }
    }

    fn create_dirs(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.images)?;
        std::fs::create_dir_all(&self.backups)?;
        std::fs::create_dir_all(&self.logs)
    }

    pub fn resolve(app: &AppHandle) -> AppResult<Self> {
        // data_dir() resolves FOLDERID_RoamingAppData (%APPDATA%) via the OS API.
        let base = app
            .path()
            .data_dir()
            .map_err(|e| AppError::Other(format!("Could not locate the AppData folder: {e}")))?;
        let default_root = migrate_default_root(&base);

        let is_default =
            |p: &PathBuf| *p == default_root || *p == base.join(APP_FOLDER) || *p == base.join(LEGACY_APP_FOLDER);
        if let Some(chosen) = configured_data_dir().filter(|p| p.is_absolute() && !is_default(p)) {
            let paths = Self::at(chosen.clone());
            match paths.create_dirs() {
                Ok(()) => return Ok(paths),
                Err(e) => {
                    // e.g. an external drive that isn't connected. Don't fail to start, and
                    // don't hide it: use the default folder for this session and say so.
                    let mut fallback = Self::at(default_root);
                    fallback.create_dirs()?;
                    fallback.fallback_notice = Some(format!(
                        "Your notes folder isn't available:\n{}\n({e})\n\nIf it's on a drive that isn't connected, connect it and restart Jotr. \
                         Until then Jotr is using the default folder:\n{}\n\nNotes you add now are saved there.",
                        chosen.display(),
                        fallback.root.display()
                    ));
                    return Ok(fallback);
                }
            }
        }

        let paths = Self::at(default_root);
        paths.create_dirs()?;
        Ok(paths)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_legacy_folder_and_database() {
        let base = tempfile::tempdir().unwrap();
        let legacy = base.path().join(LEGACY_APP_FOLDER);
        std::fs::create_dir_all(legacy.join("images")).unwrap();
        std::fs::write(legacy.join(LEGACY_DB_FILE), b"db").unwrap();
        std::fs::write(legacy.join("images").join("a.png"), b"img").unwrap();

        let root = migrate_default_root(base.path());
        assert_eq!(root, base.path().join(APP_FOLDER));
        assert!(!legacy.exists());
        let paths = AppPaths::at(root.clone());
        assert_eq!(paths.db, root.join(DB_FILE));
        assert_eq!(std::fs::read(&paths.db).unwrap(), b"db");
        assert!(root.join("images").join("a.png").exists());
    }

    #[test]
    fn never_overwrites_existing_new_data() {
        let base = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(base.path().join(APP_FOLDER)).unwrap();
        std::fs::write(base.path().join(APP_FOLDER).join(DB_FILE), b"new").unwrap();
        std::fs::create_dir_all(base.path().join(LEGACY_APP_FOLDER)).unwrap();
        std::fs::write(base.path().join(LEGACY_APP_FOLDER).join(LEGACY_DB_FILE), b"old").unwrap();

        let root = migrate_default_root(base.path());
        assert_eq!(std::fs::read(root.join(DB_FILE)).unwrap(), b"new");
        assert!(base.path().join(LEGACY_APP_FOLDER).exists(), "old folder left untouched");
    }

    #[test]
    fn empty_new_folder_from_installer_does_not_block_migration() {
        let base = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(base.path().join(APP_FOLDER)).unwrap(); // left by the installer
        std::fs::create_dir_all(base.path().join(LEGACY_APP_FOLDER)).unwrap();
        std::fs::write(base.path().join(LEGACY_APP_FOLDER).join(LEGACY_DB_FILE), b"old notes").unwrap();

        let root = migrate_default_root(base.path());
        let paths = AppPaths::at(root.clone());
        assert_eq!(std::fs::read(&paths.db).unwrap(), b"old notes");
        assert!(!base.path().join(LEGACY_APP_FOLDER).exists());
    }

    #[test]
    fn fresh_install_uses_new_names() {
        let base = tempfile::tempdir().unwrap();
        let root = migrate_default_root(base.path());
        assert_eq!(root, base.path().join(APP_FOLDER));
        assert_eq!(AppPaths::at(root.clone()).db, root.join(DB_FILE));
    }
}

pub struct AppState {
    pub db: Mutex<Connection>,
    pub paths: AppPaths,
    pub shortcut: Mutex<ShortcutStatus>,
    /// Files exported this session; only these may be opened via `open_export`.
    pub exports: Mutex<Vec<PathBuf>>,
}

/// A build made from the source code, or one pointed at another notes folder. It looks like
/// the installed Jotr but may use different notes, so it labels itself everywhere.
pub fn is_development() -> bool {
    cfg!(debug_assertions) || ["JOTR_DATA_DIR", "QUICKNOTES_DATA_DIR"].iter().any(|v| std::env::var_os(v).is_some_and(|v| !v.is_empty()))
}

impl AppState {
    pub fn db(&self) -> AppResult<MutexGuard<'_, Connection>> {
        self.db.lock().map_err(|_| AppError::Other("The database is unavailable. Please restart Jotr.".into()))
    }

    pub fn shortcut_status(&self) -> ShortcutStatus {
        self.shortcut.lock().map(|s| s.clone()).unwrap_or_default()
    }
}
