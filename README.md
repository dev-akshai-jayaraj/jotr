# Jotr

> Your thoughts, one keystroke away.

A lightweight Windows tray utility for capturing notes instantly with a global shortcut.
Built per [app.md](app.md): Tauri 2 + React/TypeScript + Tailwind, with all SQLite access in Rust.

Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Prerequisites

- Node.js 20+
- Rust (stable, MSVC toolchain) — `winget install Rustlang.Rustup`
- Visual Studio C++ Build Tools and WebView2 (preinstalled on Windows 11)

## Commands

```powershell
npm install
npm run tauri dev       # run in development (opens the dashboard; the tray icon appears)
npm run tauri build     # release build + NSIS installer in src-tauri/target/release/bundle/nsis/
npm test                # frontend tests (saving/reopening notes, formatting, auto-save, spelling, export)
cd src-tauri; cargo test  # backend unit tests
npm run build:msix      # Microsoft Store package (.msix); see store/GUIDE.md
```

## How it works

| Piece | Where |
| --- | --- |
| Tray, single instance, close-to-tray, startup | [src-tauri/src/lib.rs](src-tauri/src/lib.rs), [tray.rs](src-tauri/src/tray.rs) |
| Global shortcut (default Alt+X, fallback Ctrl+Shift+Q) | [src-tauri/src/shortcuts/mod.rs](src-tauri/src/shortcuts/mod.rs) |
| SQLite, versioned migrations (`PRAGMA user_version`) | [src-tauri/src/database/](src-tauri/src/database/), [src-tauri/migrations/](src-tauri/migrations/) |
| Note / tag / settings / backup / spelling services | [src-tauri/src/services/](src-tauri/src/services/) |
| Saving before quitting from the tray | [src-tauri/src/exit.rs](src-tauri/src/exit.rs) |
| IPC commands | [src-tauri/src/commands/](src-tauri/src/commands/) |
| Capture popup | [src/pages/QuickCapture.tsx](src/pages/QuickCapture.tsx) |
| Dashboard, tags, Trash, settings | [src/pages/](src/pages/) |
| Markdown: reading | [src/lib/export/model.ts](src/lib/export/model.ts), [richtext.ts](src/lib/richtext.ts) |
| Markdown: saving | [src/lib/serialize.ts](src/lib/serialize.ts) |
| Formatting and table commands with their shortcuts | [src/lib/editor/commands.ts](src/lib/editor/commands.ts) |
| Auto-save | [src/lib/noteSession.ts](src/lib/noteSession.ts) |
| Spelling underlines and auto-correct | [src/lib/editor/spelling.ts](src/lib/editor/spelling.ts) |

Both windows load the same bundle; the window label (`capture` / `dashboard`) selects the UI.

Notes are stored as Markdown. Whatever the editor can contain must survive being saved and
reopened: when you change the editor's schema, the serializer or the parser, change them together
and extend `serialize.test.ts`. Where Markdown has no equivalent, notes use inline HTML
(`<br>`, `<em>`, `<strong>`, `<s>`).

### Auto-save

On by default (Settings > General). Changes to a note are saved one second after you stop typing.
A new note stays a draft until you close the popup or start another note. Each save names the
version it changes, so if a note was also changed in the other window, Jotr asks which version to
keep. Quitting from the tray saves first. With auto-save off, Jotr asks before closing a note with
unsaved changes.

### Trash

Deleted notes go to Trash and stay there until you restore them or delete them for good.
Image files aren't deleted with their notes.

### Spelling

Uses the spell checker built into Windows, so it works offline with the languages installed in
Windows. Ignored words (for one note or all notes) are stored in Jotr's database, not in the
Windows dictionary, which other apps share. Auto-correct is off by default. It only fixes typos
that Windows flags, using either an automatic correction from Windows or, for English, the short
list in [typos.ts](src/lib/editor/typos.ts).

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

Settings has the full list, including formatting and tables. The main ones:

| Shortcut | Action |
| --- | --- |
| Alt + X (default; configurable) | Open / close the capture popup |
| Ctrl + N | New note |
| Ctrl + Enter | Save now |
| Esc | Save and close (asks first if auto-save is off) |
| Ctrl + Shift + D | Move the note to Trash |
| Ctrl + 1 / 2 / 3 / 0 | Heading 1 / 2 / 3 / normal text |
| Ctrl + Shift + 7 / 8 / 9 / . | Numbered list / bulleted list / checklist / quote |
| Ctrl + Alt + arrow | In a table: add a row or column in that direction |
| Shift + F10 or right-click | Spelling suggestions, image options |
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
