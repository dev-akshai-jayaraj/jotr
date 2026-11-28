# Publishing Jotr on the Microsoft Store (MSIX)

Jotr goes to the Store as an **MSIX package**. You upload the `.msix` file to Partner Center, and Microsoft signs it during certification and hosts the download. You don't need a code-signing certificate or download hosting.

Part C has every Partner Center form filled in, ready to copy. Anything marked **(check)** couldn't be confirmed against Microsoft's docs when this was written (27 Nov 2026), so confirm it in Partner Center.

---

## What is already done in the repo

| Piece                                                                                                 | Where                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| MSIX manifest: full-trust desktop app, Windows 10 1809+ and Windows 11, x64                           | [`msix/AppxManifest.xml`](msix/AppxManifest.xml)                                                |
| Tile, Start and taskbar icons at every size and scale                                                 | [`msix/Assets/`](msix/Assets/)                                                                  |
| One-command build: release app, `resources.pri`, `.msix`                                              | [`msix/build-msix.ps1`](msix/build-msix.ps1), run with `npm run build:msix`                     |
| "Start with Windows" works inside MSIX, through the package's StartupTask, off until the user opts in | [`src-tauri/src/autostart.rs`](../src-tauri/src/autostart.rs)                                   |
| Asks before turning on startup, as Store policy 10.2.8 requires                                       | The last step of the first-run tour, plus the toggle in Settings                                |
| Store logos: 1:1 box art and 2:3 poster art                                                           | [`box-art-2160.png`](box-art-2160.png), [`poster-art-1440x2160.png`](poster-art-1440x2160.png)  |
| Privacy policy page                                                                                   | `website/privacy/` on the `feature/website` branch, served at `https://jotr.pflabs.in/privacy/` |

## What you need

- A Windows PC with the [Windows SDK](https://developer.microsoft.com/windows/downloads/windows-sdk/), Node.js and Rust. This dev machine already has all three.
- A Partner Center developer account.
- 4–6 screenshots of the app (C6).
- The privacy page live. Merge the website branch before submitting.

---

## Part A: Account and app reservation (once)

1. **Create the account.** Go to <https://partner.microsoft.com/dashboard> and enrol in **Apps and games**.
   - Choose a **Company** account so the Store shows "Probably Fine Labs" as the developer.
   - Company accounts need business verification, which can take a few days.
   - **(check)** the registration fee on the sign-up page.
2. **Reserve the name.** Go to **Apps and games**, then **New product**, then **MSIX or PWA app**. Enter `Jotr` and click **Check availability**, then **Reserve product name**.
   - If "Jotr" is taken, try `Jotr Notes`, then `Jotr – Quick Notes`.
   - The reservation lapses if nothing is published within 3 months.
3. **Copy the package identity.** In the new product, open **Product management**, then **Product identity**. Copy these three values into [`msix/identity.json`](msix/identity.json):

   | Partner Center label                    | `identity.json` key    | Looks like                   |
   | --------------------------------------- | ---------------------- | ---------------------------- |
   | Package/Identity/Name                   | `IdentityName`         | `12345ProbablyFineLabs.Jotr` |
   | Package/Identity/Publisher              | `Publisher`            | `CN=1A2B3C4D-…`              |
   | Package/Properties/PublisherDisplayName | `PublisherDisplayName` | `Probably Fine Labs`         |

   They must match exactly, or Partner Center rejects the upload. These values are not secret, so commit them.

---

## Part B: Build the package (every release)

1. **Set the version.** Bump `"version"` in `src-tauri/tauri.conf.json` and `package.json`, for example to `1.1.0`. The script turns it into the MSIX version `1.1.0.0`. Each upload must be a higher version than the last.

2. **Build.**

   ```powershell
   npm ci
   npm run build:msix
   ```

   The output is `src-tauri\target\msix\Jotr_<version>_x64.msix`. It is unsigned on purpose, because Microsoft signs it.

3. **Optional: try the packaged app first.**

   ```powershell
   npm run build:msix:test
   ```

   This builds a self-signed copy, `..._x64_test.msix`. The script prints two commands:
   - One trusts the test certificate. Run it once, in an **admin** PowerShell.
   - The other installs the package. Double-clicking the `.msix` works too.

   Things to check:
   - **First run:** the tour asks "Start Jotr when Windows starts". Leave it ticked.
   - **Shortcut:** Alt + X opens the capture popup.
   - **Startup:** in Windows Settings, under **Apps**, then **Startup**, Jotr is listed and switched on. Sign out and back in: Jotr starts in the tray without opening the dashboard.
   - **Settings toggle:** turning "Start with Windows" off and on in Jotr's Settings changes that switch.
   - **Clean up:** uninstall the test copy from **Start**, right-click Jotr, **Uninstall**. **Never upload the test package.**

---

## Part C: Partner Center forms, filled in

Open the product, then **Start your submission**.

### C1. Pricing and availability

| Field           | Enter                                                               |
| --------------- | ------------------------------------------------------------------- |
| Markets         | All possible markets (default)                                      |
| Discoverability | Make this product available and discoverable in the Microsoft Store |
| Pricing         | Free                                                                |
| Free trial      | No free trial                                                       |
| Schedule        | As soon as possible after certification                             |

Tip: for a first, private run you can choose "available through direct link only", then switch to discoverable once it passes.

### C2. Properties

| Field                                                                | Enter                                                                                                                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Category                                                             | Productivity                                                                                                                                           |
| Subcategory                                                          | _(leave empty)_                                                                                                                                        |
| Does this product access, collect, or transmit personal information? | Yes. Notes are personal content, stored only on the user's PC. Desktop apps need a privacy policy either way.                                          |
| Privacy policy URL                                                   | `https://jotr.pflabs.in/privacy/`                                                                                                                      |
| Website                                                              | `https://jotr.pflabs.in`                                                                                                                               |
| Support contact info                                                 | `hello@pflabs.in`                                                                                                                                      |
| Product declarations                                                 | Leave all unticked. Only tick "accessible" if you've actually tested with assistive technology. Jotr has no generative AI, so leave that unticked too. |
| System requirements, Keyboard                                        | Minimum hardware (the global shortcut needs one)                                                                                                       |
| Everything else                                                      | Leave empty                                                                                                                                            |

### C3. Age ratings (IARC questionnaire)

1. For the category, choose the option for **utility / productivity apps**. The exact wording comes from IARC.
2. Answer **No** to all content questions (violence, sexual content, gambling, drugs, language, fear).
3. Users can interact or share content: **No**. Notes stay on the PC.
4. Shares location: **No**.
5. Digital purchases: **No**.
6. Unrestricted internet or web browser: **No**. Links open in the user's own browser.
7. Click **Save and generate**. Expect the lowest rating.

### C4. Packages

1. Drag `Jotr_<version>_x64.msix` onto the upload box. Partner Center checks the identity and version straight away.
2. **Device family availability:** keep **Windows 10/11 Desktop** ticked and untick the rest.

### C5. Submission options

The package declares the `runFullTrust` capability. Every classic desktop app packaged as MSIX needs it. Partner Center asks why. Paste this:

```
Jotr is a desktop (Win32) app packaged with MSIX. It needs runFullTrust to run as a normal desktop process so it can register a system-wide keyboard shortcut (Alt+X), show a system tray icon, and store notes in its local app data folder. It does not install services or drivers, and it does not access other apps' data.
```

**Notes for certification:**

```
Jotr is a quick-notes app that lives in the system tray. No account, sign-in or internet connection is needed; notes are stored locally.

How to test:
1. On first launch Jotr opens its dashboard with a short tour. The last step asks whether to start Jotr with Windows (only enabled if left ticked; it uses the package's StartupTask).
2. Press Alt+X anywhere to open the capture popup. If Alt+X is already taken on the test machine, Jotr uses Ctrl+Shift+Q and shows a notice; the active shortcut is shown in Settings.
3. Type a note, pick tags (Alt+1-9), press Ctrl+Enter to save. Esc closes the popup.
4. The dashboard (tray icon > Open dashboard) lists, searches and tags notes. Settings has backups and export to PDF, Word and Markdown.

Closing a window hides it to the tray; use tray icon > Quit to exit.
```

### C6. Store listing (English)

**Product name:** Jotr

**Short description** (limit 1,000, and some views show only the first 270):

```
Press Alt + X anywhere in Windows, jot down the thought, and get back to work. Jotr is a tiny tray notepad with tags, search and checklists. Free, offline and private: no account, and your notes never leave your PC.
```

**Description** (limit 10,000):

```
Catch it before it's gone.

Jotr is a lightweight notes app for Windows that is always one keystroke away. Press Alt + X in any app and a small capture window pops up. Type your thought, tag it, press Ctrl + Enter, and you're back to what you were doing in seconds.

ONE SHORTCUT, ANYWHERE
Jotr waits quietly in the system tray. Press Alt + X (or a shortcut you choose) from any app to open the capture popup, and press it again or Esc to close it. Unsaved text is never lost.

ORGANIZE WITHOUT EFFORT
Give notes colored tags like Work, Personal, Important, Ideas and Urgent, or create your own. Toggle tags from the keyboard with Alt + 1-9. Pin what matters, search everything instantly, and filter by one or more tags in the dashboard.

FORMAT AS YOU TYPE
Bold, italics, headings, bulleted and numbered lists, checklists, links, tables and images. Paste from web pages, chat apps or Word and the structure comes with it.

PRIVATE BY DESIGN
No account, no sign-in, no cloud. Your notes are stored on your own PC and Jotr works fully offline. Make a backup with one click and restore it any time.

EXPORT WHEN YOU NEED TO
Export notes to PDF, Word (.docx) or Markdown, with images included.

LIGHT AND FAST
Jotr is built to stay out of the way: it starts in a moment, uses little memory, and only opens when you call it. You decide whether it starts with Windows.

Made by Probably Fine Labs.
```

**What's new:** leave empty for the first submission.

**Product features** (one per box):

```
Open a quick note from any app with one global shortcut (Alt + X by default)
Save in seconds with Ctrl + Enter and get straight back to work
Colored tags with keyboard toggles (Alt + 1-9) and your own custom tags
Instant search and tag filters across all your notes
Pin important notes to the top
Rich formatting: headings, lists, checklists, links, tables and images
Paste from web pages, chat apps and Word without losing structure
Export to PDF, Word or Markdown
One-click backups and restore
Works offline with no account; notes stay on your PC
Light and dark themes
```

**Screenshots** (1 required, 4 or more recommended, 10 maximum). Use PNG at 1366×768 or larger **(check)** the size in the upload dialog. Take them from the test build with tidy sample notes and no personal data:

1. The capture popup open over another app, with a note being typed and tags shown.
2. The dashboard with tagged notes and a pinned note.
3. Search or tag filtering.
4. A formatted note: a checklist, bold text and an image.
5. The Tags manager.
6. Settings: backups and export.

**Store logos**

| Asset          | File                                                              |
| -------------- | ----------------------------------------------------------------- |
| 1:1 box art    | [`box-art-2160.png`](box-art-2160.png), 2160×2160                 |
| 2:3 poster art | [`poster-art-1440x2160.png`](poster-art-1440x2160.png), 1440×2160 |

**Keywords** (7 terms, each under 40 characters, 9 unique words in total):

```
notes
quick notes
notepad
sticky notes
to-do list
checklist
tray app
```

**Copyright and trademark info:** `© 2026 Probably Fine Labs`

**Developed by:** `Probably Fine Labs`

**Additional license terms:** leave empty to use Microsoft's Standard Application License Terms, or paste your own reviewed terms. **(check)** whether the field is optional for your account.

### C7. Submit

Click **Submit to the Store**. Certification usually takes a few business days. Partner Center emails you the result, and lists policy numbers if anything fails.

---

## Part D: Updates and things to know

**Releasing an update**

1. Bump the version.
2. Run `npm run build:msix`.
3. In Partner Center, open the product, then **Update**, then **Packages**.
4. Remove the old package and upload the new one.
5. Fill in **What's new**.
6. Submit.

Users get the update automatically through the Store.

**Where Store users' notes live.** Inside MSIX, Windows redirects Jotr's `%APPDATA%\Jotr` folder to the app's private storage under `%LOCALAPPDATA%\Packages\<package>\LocalCache\Roaming\Jotr`.

- When a Store user uninstalls Jotr, **Windows deletes that storage, including notes and backups**.
- This is standard for Store apps, but it differs from the GitHub installer, which never deletes notes.
- Users who want to keep notes should export them first. Jotr's privacy page says this.

**If certification fails**

| Cause                                   | Fix                                                                   |
| --------------------------------------- | --------------------------------------------------------------------- |
| Package identity doesn't match          | Re-copy the three values in A3, then rebuild.                         |
| Version not higher than the last upload | Bump the version, then rebuild.                                       |
| `runFullTrust` justification rejected   | Expand the C5 text. The tray and global shortcut are the key reasons. |
| Privacy policy unreachable              | Check that `https://jotr.pflabs.in/privacy/` loads.                   |
| Value unclear on first run (10.1.1)     | Strengthen the certification notes in C5.                             |
