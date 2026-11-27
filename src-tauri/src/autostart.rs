//! "Start with Windows".
//!
//! Installed normally (NSIS), this uses the autostart plugin, which writes a Run
//! registry key with `--background`. Inside an MSIX package (Microsoft Store) that
//! key is virtualised and Windows ignores it, so the package's StartupTask
//! (declared in store/msix/AppxManifest.xml, disabled until the user opts in) is
//! used instead.

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::error::{AppError, AppResult};

/// Passed by the Run-key startup entry so the app knows to stay in the tray.
pub const BACKGROUND_ARG: &str = "--background";

pub fn is_enabled(app: &AppHandle) -> bool {
    #[cfg(windows)]
    if packaged::is_packaged() {
        return packaged::is_enabled().unwrap_or(false);
    }
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set(app: &AppHandle, enabled: bool) -> AppResult<()> {
    #[cfg(windows)]
    if packaged::is_packaged() {
        return packaged::set(enabled).map_err(AppError::Other);
    }
    let launcher = app.autolaunch();
    let result = if enabled { launcher.enable() } else { launcher.disable() };
    result.map_err(|e| AppError::Other(format!("Could not update the Windows startup setting: {e}")))
}

/// True when Windows started the app at sign-in (rather than the user opening it).
pub fn launched_at_startup() -> bool {
    if std::env::args().any(|a| a == BACKGROUND_ARG) {
        return true;
    }
    #[cfg(windows)]
    if packaged::is_packaged() {
        return packaged::launched_by_startup_task();
    }
    false
}

#[cfg(windows)]
mod packaged {
    use windows::core::HSTRING;
    use windows::ApplicationModel::Activation::ActivationKind;
    use windows::ApplicationModel::{AppInstance, StartupTask, StartupTaskState};
    use windows::Win32::Foundation::APPMODEL_ERROR_NO_PACKAGE;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;

    /// Must match `TaskId` in store/msix/AppxManifest.xml.
    const TASK_ID: &str = "JotrStartup";

    pub fn is_packaged() -> bool {
        let mut len = 0u32;
        // Unpackaged processes get APPMODEL_ERROR_NO_PACKAGE; packaged ones ask for a bigger buffer.
        unsafe { GetCurrentPackageFullName(&mut len, None) != APPMODEL_ERROR_NO_PACKAGE }
    }

    fn task() -> windows::core::Result<StartupTask> {
        StartupTask::GetAsync(&HSTRING::from(TASK_ID))?.join()
    }

    pub fn is_enabled() -> windows::core::Result<bool> {
        let state = task()?.State()?;
        Ok(state == StartupTaskState::Enabled || state == StartupTaskState::EnabledByPolicy)
    }

    pub fn set(enabled: bool) -> Result<(), String> {
        let fail = |e: windows::core::Error| format!("Could not update the Windows startup setting: {e}");
        let task = task().map_err(fail)?;
        if !enabled {
            return task.Disable().map_err(fail);
        }
        match task.RequestEnableAsync().and_then(|op| op.join()).map_err(fail)? {
            StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy => Ok(()),
            StartupTaskState::DisabledByUser => Err(
                "Startup for Jotr was turned off in Windows. Turn it back on in Windows Settings > Apps > Startup.".into(),
            ),
            _ => Err("Windows didn't allow Jotr to start automatically (it may be blocked by policy).".into()),
        }
    }

    pub fn launched_by_startup_task() -> bool {
        AppInstance::GetActivatedEventArgs()
            .and_then(|args| args.Kind())
            .map(|kind| kind == ActivationKind::StartupTask)
            .unwrap_or(false)
    }
}
