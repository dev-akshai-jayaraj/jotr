# Contributing to Jotr

Thanks for helping. Jotr is a small Windows notes app (Tauri 2, React, TypeScript and Rust), and first-time
contributors are welcome, including people who code with AI tools.

## Find something to work on

Open issues are on the [project board](https://github.com/users/dev-akshai-jayaraj/projects/2). The labels tell you
where to start:

| Label | Meaning |
| --- | --- |
| `good first issue` | Small and clear. Start here. |
| `vibe-coding friendly` | Well described and self-contained, so it suits AI-assisted coding. |
| `help wanted` | Ready for anyone to pick up. |
| `difficulty: easy` / `medium` / `hard` | How big the job is. |
| `needs discussion` | The approach isn't decided yet. Share ideas in the issue, but don't start coding. |

Before you start, comment on the issue to say you're taking it, so two people don't do the same work. If you have
an idea that isn't an issue yet, open one first.

## Set up

You need Windows 10 or 11 with:

- [Node.js](https://nodejs.org) 20 or later
- Rust, stable with the MSVC toolchain: `winget install Rustlang.Rustup`
- Visual Studio C++ Build Tools (the "Desktop development with C++" workload)
- WebView2, which Windows 11 already has

Then, in the project folder:

```powershell
npm install
```

## Run the app without touching your own notes

If Jotr is installed on your PC, **quit it from the tray first** (right-click its icon, then Exit). Otherwise the
development build just brings the installed app forward and closes.

The development build also uses your real notes folder unless you give it another one. It may upgrade those notes
to a format your installed Jotr can't open. So always run it with a test folder:

```powershell
$env:JOTR_DATA_DIR = "$env:TEMP\JotrDev"
npm run tauri dev
```

You'll know it's the development build: the dashboard shows "Development build", the popup shows a **DEV** badge,
and the window title is "Jotr (development)". The capture shortcut is Alt+X, or Ctrl+Shift+Q if Alt+X is taken.

## Test your change

```powershell
npm test                          # frontend tests
cd src-tauri; cargo test; cd ..   # backend tests
npm run build                     # type check and build the frontend
```

All three must pass. Then try your change in the running app, the way someone using Jotr would.

## Rules that protect people's notes

Notes are saved as Markdown and saved automatically, so a bug can lose text without anyone noticing.

- **The editor, the saver and the reader change together.** If you change what a note can contain, update
  [`src/lib/editor/schema.ts`](src/lib/editor/schema.ts), [`src/lib/serialize.ts`](src/lib/serialize.ts) and
  [`src/lib/export/model.ts`](src/lib/export/model.ts) together, and add a case to
  [`src/lib/serialize.test.ts`](src/lib/serialize.test.ts) that saves and reopens it.
- **Never edit a database migration that has been released.** Add a new file in
  [`src-tauri/migrations/`](src-tauri/migrations/) and list it in
  [`migrations.rs`](src-tauri/src/database/migrations.rs).
- **Jotr works offline and sends nothing anywhere.** A change that uploads data or contacts a server needs an issue
  labelled `needs discussion` first, and the privacy policy (`website/privacy/`) must be updated with it.

[README.md](README.md) explains how the pieces fit together.

## Using AI tools

AI-assisted contributions are welcome. You're still the author, so:

- Read and understand every line before you open a pull request. You should be able to explain any change.
- Run the tests and try the change in the app yourself. Don't rely on the AI saying it works.
- Keep the change to what the issue asks for. Unrelated rewrites make a pull request hard to review.
- Say in the pull request that you used AI. That's fine; it just helps the review.

## Open a pull request

1. Fork the repository, or create a branch if you have access: `feature/short-name` or `fix/short-name`.
2. Make your change with clear commits.
3. Open a pull request against `main`. Write "Fixes #13" (with your issue number) in the description, so the issue
   closes when it's merged, and say how you tested it.
4. Screenshots help for anything visible.

A reviewer will reply, maybe with suggestions. Once it's approved, it's merged and goes into the next release.
