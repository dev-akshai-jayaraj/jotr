# Quick Notes -- Windows Desktop Application

**Product specification and implementation plan**\
**Version:** 1.0\
**Target platform:** Windows 10 / Windows 11\
**Architecture:** Local-first desktop application

------------------------------------------------------------------------

## 1. Product overview

Quick Notes is a lightweight Windows desktop utility for capturing
thoughts, tasks, reminders, and ideas instantly using a global keyboard
shortcut.

The application runs in the background after Windows startup. Pressing
**Win + Q** opens a small floating note-taking popup over the currently
active application.

Users can:

-   Write and save notes instantly.
-   Assign one or more predefined tags.
-   Create custom tags with their own names and colors.
-   Browse, search, edit, pin, and organize notes through a separate
    dashboard.
-   Keep all information locally on their computer using SQLite.

### Confirmed product decisions

  Requirement             Decision
  ----------------------- ----------------------------------------------
  Application type        Windows desktop utility
  Shortcut                Win + Q, subject to OS shortcut availability
  Shortcut action         Floating popup
  Dashboard               Separate window
  Windows startup         Enabled
  Background execution    Yes
  Storage                 Local SQLite
  Cloud synchronization   Not included in MVP
  Authentication          Not required

## 2. User experience and application flow

1.  The application starts with Windows and remains in the system tray.
2.  The user presses **Win + Q**.
3.  The floating capture popup appears and receives keyboard focus.
4.  The user enters note content.
5.  The user selects one or more tags.
6.  The user saves using **Ctrl + Enter** or the Save button.
7.  The note and its tag relationships are persisted in SQLite.
8.  The popup clears or closes according to the configured capture
    behavior.

The separate dashboard is opened from the system tray and is used to
browse and manage saved notes.

## 3. Functional requirements

### 3.1 Quick Note Popup

The popup is the primary interface and must be optimized for speed.

**Requirements**

-   Open from the registered global keyboard shortcut.
-   Appear as a compact floating window.
-   Automatically focus the note editor.
-   Support multiline text.
-   Allow selection of one or more tags.
-   Provide a Save action.
-   Provide a close/cancel action.
-   Clear the editor after a successful save.
-   Handle unsaved content safely.
-   Support keyboard navigation.

**Keyboard controls**

  Shortcut           Action
  ------------------ -----------------------------------------
  Win + Q            Open popup, if successfully registered
  Ctrl + Enter       Save note
  Esc                Close popup
  Ctrl + Backspace   Clear current draft, after confirmation

**Unsaved content behavior**

Closing a popup with unsaved content must never silently discard the
note. The application should offer Save, Discard, and Cancel actions, or
preserve the draft for the next capture session.

A successful save should be confirmed only after the database
transaction completes.

### 3.2 Tag Management

Users can create, edit, and delete tags.

Each tag contains:

-   Unique ID
-   Tag name
-   Hex color code
-   Creation timestamp

**Requirements**

-   Add a tag with a custom name and color.
-   Edit an existing tag's name and color.
-   Delete a tag without deleting associated notes.
-   Prevent duplicate tag names, ignoring letter case.
-   Support multiple tags on one note.
-   Display tags consistently in the popup and dashboard.
-   Validate color values before saving.

**Suggested default tags**

  Name        Color
  ----------- -----------
  Work        `#3B82F6`
  Personal    `#22C55E`
  Important   `#F59E0B`
  Ideas       `#A855F7`
  Urgent      `#EF4444`

Default tags should be inserted only during first-time database
initialization. Users may subsequently edit or delete them.

### 3.3 Notes Dashboard

The dashboard is a separate window accessible from the system tray.

**Requirements**

-   View all saved notes.
-   Search note content.
-   Filter by one or more tags.
-   Sort by newest, oldest, and recently updated.
-   Pin and unpin notes.
-   Edit notes and their tags.
-   Delete notes with confirmation.
-   Display creation and modification timestamps.
-   Open tag management.
-   Provide an empty state when no notes exist.

### 3.4 Windows Background Behavior

The application must:

-   Start automatically when Windows starts, by default.
-   Run in the system tray without automatically opening the dashboard.
-   Register the configured global shortcut.
-   Open and focus the capture popup when the shortcut is triggered.
-   Provide tray options: **New Note**, **Open Dashboard**, **Manage
    Tags**, **Settings**, and **Exit**.
-   Prevent multiple application instances.
-   Shut down cleanly when the user chooses Exit.

This should be implemented as a background desktop process, not as a
Windows service.

## 4. Technical architecture

### Recommended technology stack

  -----------------------------------------------------------------------
  Component               Technology              Responsibility
  ----------------------- ----------------------- -----------------------
  Desktop framework       Tauri 2                 Windows desktop runtime
                                                  and native integration

  Frontend                React + TypeScript      Popup and dashboard UI

  Styling                 Tailwind CSS            UI styling

  Native/backend layer    Rust                    Application logic and
                                                  Windows integration

  Database                SQLite                  Local persistent
                                                  storage

  Global shortcut         Tauri global-shortcut   Register and handle
                          plugin                  keyboard shortcuts

  Database access         Tauri SQLite plugin or  Database operations
                          Rust SQLite layer       
  -----------------------------------------------------------------------

Tauri is recommended because it offers a comparatively lightweight
desktop runtime and native integration. Keep database access and
sensitive application operations in the Rust layer rather than allowing
unrestricted frontend access to the database.

### Architecture overview

``` text
Windows Operating System
  ├── Startup registration
  ├── Global keyboard shortcut
  └── System tray
          |
          v
Tauri Application Runtime
  ├── Single-instance management
  ├── Window management
  └── Event handling
          |
          +---------------------+
          |                     |
          v                     v
   Quick Capture Window    Dashboard Window
          |                     |
          +----------+----------+
                     |
                     v
             Rust Application Layer
              ├── Note service
              ├── Tag service
              ├── Settings service
              └── Database/repository layer
                     |
                     v
                 SQLite
```

### Important: Win + Q compatibility

Windows may reserve or intercept **Win + Q** for Windows Search. The
application must not assume that this shortcut can always be registered.

Implementation requirements:

1.  Attempt to register Win + Q during application initialization.
2.  Detect and handle registration failure.
3.  Inform the user if the shortcut is unavailable.
4.  Allow the user to configure an alternative shortcut.
5.  Use **Ctrl + Shift + Q** as the suggested fallback.
6.  Display the currently active shortcut in Settings.

Test this behavior on the target Windows versions and machines early in
development. Do not silently report the shortcut as active when
registration failed.

## 5. Database design

A simple relational schema is sufficient for the MVP.

### 5.1 Entity relationship model

``` text
+-------------------+       +-------------------+       +-------------------+
|       notes       |       |     note_tags     |       |       tags        |
+-------------------+       +-------------------+       +-------------------+
| PK id             | 1   *  | PK, FK note_id    | *   1 | PK id             |
| content           |-------| PK, FK tag_id     |-------| name              |
| is_pinned         |       +-------------------+       | color             |
| created_at        |                                   | created_at        |
| updated_at        |                                   +-------------------+
+-------------------+
```

A note can have multiple tags, and a tag can be associated with multiple
notes. The `note_tags` table implements this many-to-many relationship.

### 5.2 SQL schema

``` sql
PRAGMA foreign_keys = ON;

CREATE TABLE notes (
    id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE note_tags (
    note_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,

    PRIMARY KEY (note_id, tag_id),

    FOREIGN KEY (note_id)
        REFERENCES notes(id) ON DELETE CASCADE,

    FOREIGN KEY (tag_id)
        REFERENCES tags(id) ON DELETE CASCADE
);

CREATE INDEX idx_notes_created
    ON notes(created_at DESC);

CREATE INDEX idx_note_tags_tag
    ON note_tags(tag_id);
```

**Database implementation rules**

-   Use UUIDs for primary keys.
-   Store timestamps in ISO 8601 UTC format.
-   Enable SQLite foreign key enforcement on every database connection.
-   Use transactions when saving a note and its tag relationships.
-   Validate note content and tag color values before persistence.
-   Use parameterized SQL queries.
-   Keep schema changes in versioned migrations.
-   Deleting a tag must not delete its notes; the join rows may be
    deleted through the foreign key cascade.

### 5.3 Initial tag seed data

  Name        Color
  ----------- -----------
  Work        `#3B82F6`
  Personal    `#22C55E`
  Important   `#F59E0B`
  Ideas       `#A855F7`
  Urgent      `#EF4444`

### 5.4 Database location

Store user data in the current Windows user's application data
directory:

``` text
%APPDATA%\\QuickNotes\\
    quicknotes.db
    backups\\
    logs\\
```

Use the appropriate Windows application-data path API rather than
hardcoding a user profile path. Keep the database separate from the
application installation directory so upgrades and reinstalls do not
overwrite user notes.

## 6. Application project structure

Suggested repository structure:

``` text
quick-notes/
|
+-- src/
|   +-- components/
|   |   +-- NoteEditor.tsx
|   |   +-- TagSelector.tsx
|   |   +-- TagBadge.tsx
|   |   +-- SearchBar.tsx
|   |   +-- NoteCard.tsx
|   |
|   +-- pages/
|   |   +-- QuickCapture.tsx
|   |   +-- Dashboard.tsx
|   |   +-- TagManager.tsx
|   |   +-- Settings.tsx
|   |
|   +-- services/
|   |   +-- noteService.ts
|   |   +-- tagService.ts
|   |   +-- settingsService.ts
|   |
|   +-- hooks/
|   +-- types/
|   +-- App.tsx
|
+-- src-tauri/
|   +-- src/
|   |   +-- main.rs
|   |   +-- commands/
|   |   +-- services/
|   |   +-- database/
|   |   +-- shortcuts/
|   |
|   +-- capabilities/
|   +-- migrations/
|   +-- tauri.conf.json
|
+-- package.json
```

The exact file layout may be adjusted to match the selected Tauri
plugins and application architecture.

## 7. Development implementation plan

Implement the application in six milestones. Validate Windows-specific
functionality before investing heavily in the UI.

### Milestone 1 -- Desktop foundation

-   Initialize Tauri 2, React, and TypeScript.
-   Configure the application windows.
-   Implement the system tray.
-   Implement single-instance behavior.
-   Register and test the global shortcut.
-   Configure Windows startup.
-   Verify background operation after closing the dashboard.

**Exit criteria:** The app starts in the background, appears in the
system tray, and opens a focused test popup when the configured shortcut
is pressed.

### Milestone 2 -- Quick capture

-   Build the floating popup.
-   Implement the text editor.
-   Implement the tag selector.
-   Add save and cancel actions.
-   Implement keyboard navigation.
-   Handle unsaved drafts.
-   Validate empty notes and duplicate tag selections.

**Exit criteria:** A user can enter a note, select tags, and complete
the capture flow without opening the dashboard.

### Milestone 3 -- Database and tags

-   Configure SQLite.
-   Create versioned database migrations.
-   Implement note create, read, update, and delete operations.
-   Implement tag create, read, update, and delete operations.
-   Implement note-tag relationships.
-   Seed default tags on first launch.
-   Add transaction handling and database error reporting.

**Exit criteria:** Notes and tags persist correctly across application
restarts.

### Milestone 4 -- Notes dashboard

-   Build the dashboard UI.
-   Implement note listing.
-   Add search and tag filtering.
-   Add pin and unpin actions.
-   Add editing and deletion.
-   Add sorting.
-   Add empty and error states.

**Exit criteria:** Users can manage all saved notes from the dashboard.

### Milestone 5 -- Settings and reliability

-   Add configurable shortcuts.
-   Add startup preference.
-   Add theme preference.
-   Implement database backup and restore.
-   Add application logging.
-   Test behavior after restart.
-   Test database migration and recovery scenarios.

**Exit criteria:** Settings persist, failures are handled gracefully,
and user data survives normal application upgrades.

### Milestone 6 -- Packaging

-   Generate the Windows installer.
-   Configure application name and icon.
-   Test clean installation.
-   Test upgrade and uninstall behavior.
-   Verify database persistence after application updates.
-   Verify startup registration and shortcut behavior after
    installation.

**Exit criteria:** A user can install, launch, use, upgrade, and
uninstall the application without unexpected loss of notes.

## 8. Non-functional requirements

  -----------------------------------------------------------------------
  Area                                Requirement
  ----------------------------------- -----------------------------------
  Performance                         Target popup appearance within 300
                                      ms on a typical PC; measure on
                                      target hardware

  Memory                              Keep background resource
                                      consumption low

  Reliability                         Never silently lose unsaved notes

  Storage                             SQLite with transactional writes

  Security                            Notes stored locally; no network
                                      dependency

  Availability                        Core note-taking works offline

  Startup                             Launch automatically with Windows
                                      by default

  Compatibility                       Windows 10 and 11, subject to
                                      shortcut testing

  Updates                             Preserve the database during
                                      application upgrades

  Accessibility                       Keyboard navigation and readable
                                      contrast

  Maintainability                     Versioned migrations and modular
                                      services
  -----------------------------------------------------------------------

## 9. MVP acceptance criteria

  -----------------------------------------------------------------------
  Test case                           Expected result
  ----------------------------------- -----------------------------------
  Launch Windows                      Quick Notes starts in the
                                      background

  Press Win + Q                       Capture popup opens if the shortcut
                                      was successfully registered

  Shortcut conflict                   User receives an explanation and
                                      fallback option

  Enter note and save                 Note is persisted in SQLite

  Select multiple tags                All selected tags are associated
                                      with the note

  Create custom tag                   Tag appears in the tag selector

  Change tag color                    Existing notes display the updated
                                      tag color

  Delete tag                          Notes remain intact and tag
                                      associations are removed

  Search notes                        Matching notes appear

  Restart application                 Existing notes are retained

  Open dashboard                      Dashboard opens independently

  Exit from tray                      Application closes completely

  Close popup with unsaved text       User is offered a safe
                                      save/discard/cancel choice

  Database write failure              User receives an error and the
                                      draft is not silently cleared
  -----------------------------------------------------------------------

## 10. Features outside the initial MVP

Consider these for a future version:

-   Markdown support.
-   Checklist and task notes.
-   Note reminders and notifications.
-   Global note search.
-   Export to Markdown, CSV, and JSON.
-   Scheduled database backups.
-   Drag-and-drop note organization.
-   Optional cloud synchronization.
-   Clipboard capture.
-   AI-powered note summarization.

Avoid introducing AI functionality in the first release. The primary
objective is extremely fast and reliable note capture.

## 11. Estimated development effort

Planning estimate for one developer familiar with React and TypeScript:

  Milestone                         Estimated effort
  ------------------------- ------------------------
  Desktop foundation                       1--2 days
  Quick capture                            1--2 days
  SQLite and tags                          1--2 days
  Dashboard                                2--3 days
  Settings and testing                     1--2 days
  Installer and packaging                      1 day
  **Total**                   **7--12 working days**

These are estimates and may change depending on Windows shortcut
restrictions, packaging, and testing findings.

## 12. Recommended development approach

Use a test-driven, milestone-based implementation.

Prioritize these technical validations:

1.  Verify whether `Win + Q` can be registered on the target Windows
    machine.
2.  Verify Tauri can remain running in the system tray without
    displaying a window.
3.  Verify the popup can be displayed and focused from the global
    shortcut.
4.  Implement and test SQLite persistence.
5.  Build the UI around these working foundations.

This avoids spending time building the frontend before validating the
most important Windows-specific functionality.

## 13. First release scope -- Quick Notes 1.0

The first release should include:

-   Floating quick-note popup.
-   Global keyboard shortcut, with configurable fallback.
-   Custom colored tags.
-   Local SQLite database.
-   Notes dashboard.
-   System tray integration.
-   Automatic Windows startup.
-   Basic settings.
-   Windows installer.

**Product objective:** Capture in seconds. A small, distraction-free
Windows utility that is always ready when the user needs to remember
something.