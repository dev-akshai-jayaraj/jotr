mod commands;
mod database;
mod error;
mod services;
mod shortcuts;
mod state;
mod tray;
mod windows;

use std::sync::Mutex;

use tauri::{App, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_global_shortcut::ShortcutState;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use services::settings::{self as store, KEY_AUTOSTART_INITIALIZED, KEY_ONBOARDED, KEY_SHORTCUT, KEY_SHORTCUT_NOTICE};
use shortcuts::{display, DEFAULT_SHORTCUT};
use state::{AppPaths, AppState};

/// Passed by the Windows startup entry so we know to stay in the tray.
const BACKGROUND_ARG: &str = "--background";

pub fn run() {
    let app = tauri::Builder::default()
        // Must be first: a second launch focuses the running instance instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::show_dashboard(app, None);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        windows::toggle_capture(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![BACKGROUND_ARG])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Serves note images to the webview: qnimg://<file> -> http://qnimg.localhost/<file>
        .register_uri_scheme_protocol("qnimg", |ctx, request| services::images::serve(ctx.app_handle(), &request))
        .setup(|app| {
            setup(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing a window hides it; the app keeps running in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == windows::CAPTURE {
                    windows::request_capture_close(window.app_handle());
                } else {
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::notes::list_notes,
            commands::notes::create_note,
            commands::notes::update_note,
            commands::notes::set_note_pinned,
            commands::notes::delete_note,
            commands::tags::list_tags,
            commands::tags::create_tag,
            commands::tags::update_tag,
            commands::tags::delete_tag,
            commands::settings::get_settings,
            commands::settings::set_shortcut,
            commands::settings::set_autostart,
            commands::settings::set_theme,
            commands::settings::set_capture_behavior,
            commands::settings::create_backup,
            commands::settings::list_backups,
            commands::settings::restore_backup,
            commands::settings::set_onboarded,
            commands::settings::set_palette,
            commands::export::save_export,
            commands::export::open_export,
            commands::export::save_markdown,
            commands::media::save_image,
            commands::media::open_link,
            commands::media::read_system_font,
            commands::window::hide_capture,
            commands::window::open_capture,
            commands::window::open_dashboard,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Jotr");

    app.run(|_app, event| match event {
        // Only an explicit Exit (which carries an exit code) quits the app.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        RunEvent::Exit => log::info!("Jotr exited"),
        _ => {}
    });
}

fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    let paths = AppPaths::resolve(&handle)?;
    let data_notice = paths.fallback_notice.clone();

    handle.plugin(
        tauri_plugin_log::Builder::new()
            .targets([
                Target::new(TargetKind::Folder { path: paths.logs.clone(), file_name: Some("jotr".into()) }),
                Target::new(TargetKind::Stdout),
            ])
            .level(log::LevelFilter::Info)
            .max_file_size(1_000_000)
            .rotation_strategy(RotationStrategy::KeepOne)
            .build(),
    )?;
    log::info!("Jotr {} starting; data folder {}", app.package_info().version, paths.root.display());

    let conn = database::open(&paths.db, &paths.backups).inspect_err(|e| log::error!("Database startup failed: {e}"))?;

    let configured = store::get_or(&conn, KEY_SHORTCUT, DEFAULT_SHORTCUT)?;
    let status = shortcuts::init(&handle, &configured);

    // Launch with Windows by default (release builds only, so dev builds
    // don't register themselves). Respect the user's choice afterwards.
    if !cfg!(debug_assertions) && store::get(&conn, KEY_AUTOSTART_INITIALIZED)?.is_none() {
        match handle.autolaunch().enable() {
            Ok(()) => log::info!("Enabled launch at Windows startup"),
            Err(e) => log::warn!("Could not enable launch at startup: {e}"),
        }
        store::set(&conn, KEY_AUTOSTART_INITIALIZED, "1")?;
    }

    // Tell the user once (per configured shortcut) if it could not be registered.
    let notice = if status.active.as_deref() != Some(configured.as_str())
        && store::get(&conn, KEY_SHORTCUT_NOTICE)?.as_deref() != Some(configured.as_str())
    {
        store::set(&conn, KEY_SHORTCUT_NOTICE, &configured)?;
        Some(match &status.active {
            Some(active) => format!(
                "{} could not be registered (Windows may reserve it for Search).\n\nJotr is using {} instead. You can choose a different shortcut in Settings.",
                display(&configured),
                display(active)
            ),
            None => format!(
                "{} could not be registered and the fallback is unavailable too.\n\nUse the tray icon to create notes, or choose another shortcut in Settings.",
                display(&configured)
            ),
        })
    } else {
        None
    };

    let onboarded = store::get(&conn, KEY_ONBOARDED)?.is_some();

    app.manage(AppState {
        db: Mutex::new(conn),
        paths,
        shortcut: Mutex::new(status.clone()),
        exports: Mutex::new(Vec::new()),
    });
    tray::create(&handle, &status)?;

    if let Some(message) = notice {
        handle
            .dialog()
            .message(message)
            .title("Jotr - shortcut unavailable")
            .kind(MessageDialogKind::Warning)
            .show(|_| {});
    }

    if let Some(message) = data_notice {
        log::warn!("Data folder fallback: {message}");
        handle
            .dialog()
            .message(message)
            .title("Jotr - notes folder not available")
            .kind(MessageDialogKind::Warning)
            .show(|_| {});
    }

    // Started by the user (not by Windows startup), or the first-run tour
    // hasn't been seen yet: show the dashboard (which hosts the tour).
    if !onboarded || !std::env::args().any(|a| a == BACKGROUND_ARG) {
        windows::show_dashboard(&handle, None);
    }

    Ok(())
}
