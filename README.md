# Jotr

> Your thoughts, one keystroke away.

A lightweight Windows tray utility for capturing notes instantly with a global shortcut.
Built per [app.md](app.md): Tauri 2 + React/TypeScript + Tailwind, with all SQLite access in Rust.

## Prerequisites

- Node.js 20+
- Rust (stable, MSVC toolchain) — `winget install Rustlang.Rustup`
- Visual Studio C++ Build Tools and WebView2 (preinstalled on Windows 11)

## Commands

```powershell
npm install
npm run tauri dev       # run in development (opens the dashboard; the tray icon appears)
npm run tauri build     # release build + NSIS installer in src-tauri/target/release/bundle/nsis/
cd src-tauri; cargo test  # backend unit tests
npm run build:store     # Microsoft Store installer (bundles WebView2 offline); see store/GUIDE.md
```

## How it works

| Piece | Where |
| --- | --- |
| Tray, single instance, close-to-tray, startup | [src-tauri/src/lib.rs](src-tauri/src/lib.rs), [tray.rs](src-tauri/src/tray.rs) |
| Global shortcut (default Alt+X, fallback Ctrl+Shift+Q) | [src-tauri/src/shortcuts/mod.rs](src-tauri/src/shortcuts/mod.rs) |
| SQLite, versioned migrations (`PRAGMA user_version`) | [src-tauri/src/database/](src-tauri/src/database/), [src-tauri/migrations/](src-tauri/migrations/) |
| Note / tag / settings / backup services | [src-tauri/src/services/](src-tauri/src/services/) |
| IPC commands | [src-tauri/src/commands/](src-tauri/src/commands/) |
| Capture popup | [src/pages/QuickCapture.tsx](src/pages/QuickCapture.tsx) |
| Dashboard, tags, settings | [src/pages/](src/pages/) |

Both windows load the same bundle; the window label (`capture` / `dashboard`) selects the UI.

### Data location

```
%APPDATA%\Jotr\        (default; the installer lets you choose any folder/drive)
    jotr.db
    images\       pasted / inserted images
    backups\      manual backups, plus automatic pre-migration and pre-restore copies
    logs\         jotr.log
```

The installer never deletes this folder, so upgrades and reinstalls keep your notes.
Data from the app's former name ("Quick Notes", `%APPDATA%\QuickNotes\quicknotes.db`) is
moved here automatically on first launch.

### Keyboard

| Shortcut | Action |
| --- | --- |
| Alt + X (default; configurable) | Open / close the capture popup |
| Ctrl + Enter | Save note |
| Esc | Close (asks Save / Discard / Keep draft / Cancel if there is text) |
| Ctrl + Backspace | Clear draft, after confirmation |
| Alt + 1–9 | Toggle the first nine tags |
| Ctrl + F or / | Focus dashboard search |

### Capture shortcut

The default is **Alt + X**. If Windows or another app already owns the configured shortcut, Jotr
registers **Ctrl + Shift + Q** instead, shows a one-time notice, and shows the warning in Settings,
where you can choose another shortcut. A shortcut is shown as active only if Windows accepted it.

### Startup

"Start with Windows" is only turned on with the user's consent: the last step of the first-run
tour has a checkbox for it (pre-ticked in release builds), and Settings has a toggle. When enabled,
Windows starts Jotr with `--background`, so it stays in the tray. Microsoft Store policy 10.2.8
requires this consent.
