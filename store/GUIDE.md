# Publishing Jotr on the Microsoft Store

This guide takes Jotr from source to a live Microsoft Store listing. Jotr is submitted as an **EXE app**: the Store lists Jotr and installs it by downloading our signed installer from a URL we host. Part C has every Partner Center form filled in, ready to copy.

Requirements were checked against Microsoft's MSI/EXE submission docs, Store Policies v7.20 and Tauri's Microsoft Store guide on 27 Nov 2026. Anything marked **(check)** wasn't stated on those pages, so confirm it in Partner Center.

---

## What is already done in the repo

| Store requirement | Where it's handled |
| --- | --- |
| Standalone installer, no downloads during setup | [`src-tauri/tauri.microsoftstore.conf.json`](../src-tauri/tauri.microsoftstore.conf.json) bundles the WebView2 offline installer. Build with `npm run build:store`. |
| Publisher name must differ from product name | `bundle.publisher` is now **Probably Fine Labs**. |
| Silent install | The NSIS installer installs silently with `/S`. The data-folder page is skipped and `%APPDATA%\Jotr` is used. |
| Consent before changing Windows settings (policy 10.2.8) | "Start with Windows" is no longer switched on automatically. The first-run tour asks, and Settings has a toggle. |
| Clean uninstall (policy 10.2.7) | The uninstaller removes the app. Ticking "Delete app data" also clears its registry keys. Notes are never deleted. |
| Signed uninstaller | The installer template signs `uninstall.exe` when signing is configured (Part A2). |
| Store logos | [`box-art-2160.png`](box-art-2160.png) (1:1) and [`poster-art-1440x2160.png`](poster-art-1440x2160.png) (2:3) in this folder. |

## What only you can do

1. Create the Partner Center account (A1).
2. Buy or set up a code-signing certificate (A2).
3. Publish the privacy policy at `https://jotr.pflabs.in/privacy`. A page is ready on the `feature/website` branch.
4. Take the screenshots (C4).
5. Decide where the installer is hosted (A4).

---

## Part A: One-time setup

### A1. Partner Center account

1. Go to <https://partner.microsoft.com/dashboard> and sign up for the **Windows & Xbox** (apps and games) program.
2. Choose a **Company** account so the Store shows "Probably Fine Labs" as the developer. Company accounts go through business verification, which can take several days, so start this first. **(check)** the current registration fee on the sign-up page.
3. Use a shared company mailbox for the account, not a personal address. Microsoft shares the publisher display name and email with IARC for the age rating.

### A2. Code-signing certificate

Microsoft requires that the installer **and every executable inside it** (`Jotr.exe`, `uninstall.exe`) are signed with a certificate that chains to the Microsoft Trusted Root Program. An unsigned build fails certification.

Pick one:

- **Azure Artifact Signing** (formerly Trusted Signing). This is a cloud signing service, usually the cheapest and simplest option. **(check)** whether Probably Fine Labs is eligible: availability depends on the country and the age of the business. Tauri signs through it with a `signCommand`, as in Tauri's [Windows code signing](https://v2.tauri.app/distribute/sign/windows/) guide.
- **OV certificate from a CA** (DigiCert, Sectigo, SSL.com and others). These now come on a hardware token or cloud HSM. Install the certificate, then add to `src-tauri/tauri.microsoftstore.conf.json`:

  ```json
  {
    "bundle": {
      "windows": {
        "webviewInstallMode": { "type": "offlineInstaller" },
        "certificateThumbprint": "<SHA-1 thumbprint of your cert>",
        "digestAlgorithm": "sha256",
        "timestampUrl": "http://timestamp.digicert.com"
      }
    }
  }
  ```

  Use the timestamp URL from your CA. For token or HSM vendors that ship their own signing tool, use `"signCommand"` instead of `certificateThumbprint`.

Never commit private keys or passwords. A thumbprint is not secret.

The same certificate should also sign the GitHub download, so Windows SmartScreen stops warning users there.

### A3. Privacy policy

Store policy 10.5.1 says Win32 apps **must always** have a privacy policy. Merge the website branch so that `https://jotr.pflabs.in/privacy` is live before you submit.

### A4. Where the installer lives

The Store needs a **versioned HTTPS link** straight to the `.exe`. The file at that link must **never change** after submission. Each new version gets a new link.

- **GitHub Releases** is the recommended host, but only if the repository is public. The link looks like this:
  `https://github.com/dev-akshai-jayaraj/jotr/releases/download/v1.1.0/Jotr_1.1.0_x64-setup.exe`
  It contains the version, and GitHub serves files up to 2 GB.
- **Your own server or CDN**, if the repository stays private. Use a path such as `https://jotr.pflabs.in/download/1.1.0/Jotr_1.1.0_x64-setup.exe`.
  - The offline WebView2 installer makes the Store build roughly 130 MB larger, so check your host's file-size limit.
  - Cloudflare Pages, for example, caps files at 25 MiB **(check)**, which is too small.

Don't use an unversioned link like `/latest/`.

---

## Part B: Build, check, upload (every release)

### B1. Set the version

The Store build changes behaviour (consented autostart, new publisher), so release it as a new version, for example **1.1.0**. Set the same version in:

- `package.json`: `"version"`
- `src-tauri/tauri.conf.json`: `"version"`

The Store does not track version numbers for EXE apps. The installer's own version is what counts.

### B2. Build

```powershell
npm ci
npm run build:store
```

The installer is written to `src-tauri\target\release\bundle\nsis\Jotr_<version>_x64-setup.exe`.

### B3. Check it before uploading

Run these in PowerShell from the `nsis` folder, on a test PC or VM without Jotr installed.

```powershell
# 1. Installer is signed
Get-AuthenticodeSignature .\Jotr_1.1.0_x64-setup.exe | Format-List Status, SignerCertificate

# 2. Silent install: no windows should appear, exit code must be 0
(Start-Process .\Jotr_1.1.0_x64-setup.exe -ArgumentList '/S' -Wait -PassThru).ExitCode

# 3. Every installed executable is signed (Status must be Valid for each)
Get-ChildItem "$env:LOCALAPPDATA\Jotr" -Recurse -Include *.exe, *.dll |
  Get-AuthenticodeSignature | Format-Table Status, Path

# 4. Test with Wi-Fi off: install must still succeed (proves it is standalone)

# 5. Launch Jotr: the tour must ask about "Start Jotr when Windows starts"

# 6. Silent uninstall works
(Start-Process "$env:LOCALAPPDATA\Jotr\uninstall.exe" -ArgumentList '/S' -Wait -PassThru).ExitCode
```

### B4. Upload

Upload the installer to the versioned link from A4. Open the link in a private browser window to confirm it downloads directly without a login.

---

## Part C: Partner Center forms, filled in

Open Partner Center, then **Apps and games**, then **New product**, then **EXE or MSI app**.

### C1. Reserve the name

| Field | Enter |
| --- | --- |
| Product name | `Jotr` |

If "Jotr" is taken, try `Jotr Notes`, then `Jotr – Quick Notes`. Emojis and version numbers aren't allowed. A reserved name expires if it isn't used within 3 months.

### C2. Pricing and availability

| Field | Enter |
| --- | --- |
| Markets | All possible markets (default) |
| Discoverability | Make this product available and discoverable in the Microsoft Store |
| Pricing | Free |
| Free trial | Not applicable (Free) |

Tip: for a first, private test you can choose "available through direct link only", then switch to discoverable once it passes.

### C3. Properties

**Category and support info**

| Field | Enter |
| --- | --- |
| Category | Productivity |
| Subcategory | *(leave empty)* |
| Secondary category | *(leave empty)* or Utilities & tools |
| Does this product access, collect, or transmit personal information? | Yes. Notes are personal content, stored only on the user's PC. Win32 apps need a privacy policy regardless. |
| Privacy policy URL | `https://jotr.pflabs.in/privacy` |
| Website | `https://jotr.pflabs.in` |
| Support contact info | `hello@pflabs.in` |
| Contact details (company) | Company address and phone, for regulators only and not shown publicly |

**Product declarations**

| Checkbox | Enter |
| --- | --- |
| Uses non-Microsoft drivers or NT services | Unticked |
| Accessibility (engineered and tested for accessibility) | Unticked, unless you have actually tested it with assistive technology |
| Pen and ink input | Unticked |
| Incorporates generative AI features | Unticked |

**Notes for certification** (limit 2,000 characters; this text is about 900):

```
Jotr is a quick-notes app for Windows that lives in the system tray. No account, sign-in or internet connection is needed; all notes are stored locally on the PC.

How to test:
1. After install, Jotr opens its dashboard with a short first-run tour. The last step asks whether to start Jotr with Windows (it is only enabled if the tester leaves it ticked).
2. Press Alt+X anywhere to open the capture popup. If Alt+X is taken on the test machine, Jotr uses Ctrl+Shift+Q and shows a notice; the active shortcut is shown in Settings.
3. Type a note, pick tags (Alt+1-9), press Ctrl+Enter to save. Esc closes the popup.
4. The dashboard (tray icon > Open dashboard) lists, searches and tags notes; Settings has backups and export to PDF, Word and Markdown.

Closing a window hides it to the tray; use tray icon > Quit to exit. The installer runs silently with /S and needs no network access (WebView2 is bundled).
```

**System requirements** (optional)

| Field | Enter |
| --- | --- |
| Keyboard | Minimum hardware (the global shortcut needs one) |
| Everything else | Leave empty |

### C4. Age ratings (IARC questionnaire)

1. For the category question, pick the option for **utility / productivity apps**. The exact wording comes from IARC.
2. Answer **No** to every content question (violence, sexual content, gambling, drugs, language, fear).
3. Users can't interact or share content with other people: **No**.
4. Shares the user's location: **No**.
5. In-app or digital purchases: **No**.
6. Unrestricted internet access: **No**. Jotr only opens links in the user's own browser.
7. Click **Save and generate**. Expect the lowest rating, such as 3+ or Everyone.

### C5. Packages

| Field | Enter |
| --- | --- |
| Package URL | The versioned link from A4, e.g. `https://github.com/dev-akshai-jayaraj/jotr/releases/download/v1.1.0/Jotr_1.1.0_x64-setup.exe` |
| Architecture | x64 |
| Language | English (`en-us`) |
| App type | EXE |
| Installer parameters (silent switch) | `/S` (capital S) |

**Installer handling / return codes** (optional but recommended). NSIS uses these exit codes:

| Scenario | Code |
| --- | --- |
| Installation successful | `0` |
| Installation cancelled by user | `1` |
| Package rejected during installation | `2` (NSIS's "aborted by installer" code; covers a blocked downgrade in silent mode) |
| Others (already exists, in progress, disk full, reboot, network) | Leave empty. Jotr upgrades over an existing install, never needs a reboot, and needs no network. |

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
No account, no sign-in, no cloud. Notes are stored on your own PC in a folder you choose, and Jotr works fully offline. Make a backup with one click and restore it any time.

EXPORT WHEN YOU NEED TO
Export notes to PDF, Word (.docx) or Markdown, with images included.

LIGHT AND FAST
Jotr is built to stay out of the way: it starts in a moment, uses little memory, and only opens when you call it. You decide whether it starts with Windows.

Made by Probably Fine Labs.
```

**What's new:** leave empty for the first submission.

**Product features** (up to 20, 200 characters each; enter one per box):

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

**Screenshots** (1 required, 4 or more recommended, 10 maximum). PNG at 1366×768 or larger is the usual guidance for desktop **(check)** the upload dialog. Take them from a release build with tidy sample notes and no personal data:

1. The capture popup open over a real-looking app, with a note being typed and tags shown.
2. The dashboard with a grid of tagged notes and a pinned note.
3. Search or tag filtering in action.
4. A note with formatting: a checklist, bold text and an image.
5. The Tags manager.
6. Settings, showing backups and export.
7. Optional: dark theme.

**Store logos**

| Asset | File |
| --- | --- |
| 1:1 box art (required) | [`store/box-art-2160.png`](box-art-2160.png), 2160×2160 |
| 2:3 poster art (recommended) | [`store/poster-art-1440x2160.png`](poster-art-1440x2160.png), 1440×2160 |

**Additional system requirements** (optional):

```
Windows 10 or Windows 11 (64-bit)
```

**Keywords** (up to 7 terms, 40 characters each, 21 unique words in total; this set uses 9):

```
notes
quick notes
notepad
sticky notes
to-do list
checklist
tray app
```

**Copyright and trademark info:**

```
© 2026 Probably Fine Labs. Jotr is a trademark of Probably Fine Labs.
```

Only keep the trademark sentence if you're comfortable claiming it.

**Developed by:** `Probably Fine Labs`

**Applicable license terms** (required). This is a short draft. **Have someone with legal knowledge review it before submitting.**

```
Jotr is provided free of charge by Probably Fine Labs. You may install and use it on any number of devices for personal or business use. You may not sell, sublicense or redistribute Jotr, or reverse engineer it except where the law allows.

Jotr stores your notes only on your device; you are responsible for your own data and backups. Jotr is provided "as is", without warranty of any kind, and to the extent permitted by law Probably Fine Labs is not liable for any loss of data or other damages arising from its use.

Privacy policy: https://jotr.pflabs.in/privacy
Contact: hello@pflabs.in
```

### C7. Submit

Click **Submit to the Store**. Certification usually takes a few business days. If it fails, Partner Center lists the policy number. The most likely causes and their fixes are in Part D.

---

## Part D: Updates and common failures

**Releasing an update**

1. Bump the version (B1).
2. Build (B2) and check (B3).
3. Upload to a **new** versioned link.
4. In Partner Center, choose **Update** on the product.
5. On **Packages**, replace the URL.
6. Add **What's new**.
7. Submit.

The old link must keep working until the update is live.

**If certification fails**

| Policy cited | Likely cause | Fix |
| --- | --- | --- |
| 10.2.9 (signing) | An unsigned file in the installer | Run B3 step 3. Every `.exe` and `.dll` must show `Valid`. |
| 10.2.9.2 (silent install) | Wrong silent switch | Must be `/S`, capital S. |
| 10.2.9 (standalone) | Built with plain `npm run tauri build` | Use `npm run build:store`. |
| 10.5.1 (privacy) | Privacy page unreachable | Check `https://jotr.pflabs.in/privacy` loads. |
| 10.1.1 (value on first run) | Tester didn't understand the tray app | Strengthen the certification notes (C3). |
