import { Fragment, useCallback, useEffect, useState } from "react";
import { AlertIcon, CheckIcon, XIcon } from "../components/Icons";
import { ConfirmDialog } from "../components/Modal";
import { useSettings } from "../hooks/useSettings";
import { useRefreshOnShow } from "../hooks/useRefreshOnShow";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { APP_SHORTCUTS, FORMAT, TABLE } from "../lib/editor/commands";
import { displayShortcut, formatBytes, formatDate, shortcutFromEvent } from "../lib/format";
import { PALETTES, buttonColours, getPalette } from "../lib/palettes";
import { errorMessage, settingsService } from "../services/settingsService";
import { spellService, type SpellStatus } from "../services/spellService";
import type { BackupInfo, CaptureBehavior, Settings, Switch, Theme } from "../types";

const PRESETS = ["Alt+X", "Ctrl+Shift+Q", "Ctrl+Alt+N", "Ctrl+Shift+Space", "Super+Q"];

export function SettingsPage() {
  const { settings, setSettings, error: loadError } = useSettings();
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const run = useCallback(
    async (action: () => Promise<Settings>, success?: string) => {
      try {
        setSettings(await action());
        setMessage(success ? { kind: "ok", text: success } : null);
      } catch (e) {
        setMessage({ kind: "error", text: errorMessage(e) });
      }
    },
    [setSettings],
  );

  const setSwitch = (name: Switch, on: boolean) => void run(() => settingsService.setSwitch(name, on));

  if (!settings) {
    return <div className="p-6 text-sm text-ink-500">{loadError ?? "Loading settings…"}</div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-8 py-7">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        {message && (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={`mt-3 rounded-md px-3 py-2 text-sm ${
              message.kind === "error"
                ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            }`}
          >
            {message.text}
          </p>
        )}
      </div>

      <ShortcutSection settings={settings} onApply={(s) => run(() => settingsService.setShortcut(s), `Shortcut set to ${displayShortcut(s)}.`)} />

      <section className="card space-y-4">
        <h2 className="text-sm font-semibold">General</h2>
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm">Start with Windows</span>
            <span className="block text-xs text-ink-500">Jotr launches quietly into the system tray when you sign in.</span>
          </span>
          <input
            type="checkbox"
            className="toggle"
            checked={settings.autostart}
            onChange={(e) => void run(() => settingsService.setAutostart(e.target.checked))}
          />
        </label>

        <Toggle
          label="Save automatically"
          hint="Changes to a note are saved a moment after you stop typing. A new note is saved when you close the popup or start another note."
          checked={settings.autosave}
          onChange={(on) => setSwitch("autosave", on)}
        />

        <fieldset>
          <legend className="mb-2 text-sm">Colour profile</legend>
          <ColourProfilePicker value={settings.palette} onChange={(id) => void run(() => settingsService.setPalette(id))} />
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm">Theme</legend>
          <div className="flex gap-2">
            {(["system", "light", "dark"] as Theme[]).map((t) => (
              <label key={t} className={`segmented ${settings.theme === t ? "segmented-on" : ""}`}>
                <input type="radio" name="theme" className="sr-only" checked={settings.theme === t} onChange={() => void run(() => settingsService.setTheme(t))} />
                {t[0].toUpperCase() + t.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm">After saving a note</legend>
          <div className="flex gap-2">
            {([
              ["close", "Close the popup"],
              ["clear", "Keep it open for another note"],
            ] as [CaptureBehavior, string][]).map(([value, label]) => (
              <label key={value} className={`segmented ${settings.captureBehavior === value ? "segmented-on" : ""}`}>
                <input
                  type="radio"
                  name="capture"
                  className="sr-only"
                  checked={settings.captureBehavior === value}
                  onChange={() => void run(() => settingsService.setCaptureBehavior(value))}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <SpellingSection
        settings={settings}
        onSwitch={setSwitch}
        onLanguage={(language) => void run(() => settingsService.setSpellLanguage(language))}
      />

      <ShortcutList />

      <BackupSection dataDir={settings.dataDir} />

      <section className="card flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">App tour</h2>
          <p className="mt-1 text-xs text-ink-500">A one-minute walkthrough of shortcuts, formatting and browsing notes.</p>
        </div>
        <button type="button" className="btn-secondary shrink-0" onClick={() => void run(() => settingsService.setOnboarded(false))}>
          Replay tour
        </button>
      </section>
    </div>
  );
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`flex items-center justify-between gap-4 ${disabled ? "opacity-50" : ""}`}>
      <span>
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-ink-500">{hint}</span>
      </span>
      <input type="checkbox" className="toggle" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const languageNames = new Intl.DisplayNames(undefined, { type: "language" });
function languageName(tag: string): string {
  try {
    return languageNames.of(tag) ?? tag;
  } catch {
    return tag; // not a standard language tag
  }
}

function SpellingSection({ settings, onSwitch, onLanguage }: { settings: Settings; onSwitch: (name: Switch, on: boolean) => void; onLanguage: (language: string) => void }) {
  const [status, setStatus] = useState<SpellStatus | null>(null);
  const [words, setWords] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    spellService.status().then(setStatus, (e) => setError(errorMessage(e)));
  }, [settings.spellLanguage]);

  const loadWords = useCallback(() => {
    spellService.ignored(null).then(
      (w) => setWords(w.all),
      (e) => setError(errorMessage(e)),
    );
  }, []);
  useEffect(loadWords, [loadWords]);
  useTauriEvent("ignored-words-changed", loadWords);
  useRefreshOnShow(loadWords);

  const { spellLanguage } = settings;
  const known = status?.languages ?? [];
  return (
    <section className="card space-y-4">
      <h2 className="text-sm font-semibold">Spelling</h2>
      <Toggle
        label="Check spelling"
        hint="Underlines misspelled words. Right-click one for suggestions. Works offline, using Windows."
        checked={settings.spellcheck}
        onChange={(on) => onSwitch("spellcheck", on)}
      />
      <Toggle
        label="Auto-correct"
        hint="Fixes a short list of common English typos, such as “teh”, as you type. Press Ctrl+Z to undo a correction."
        checked={settings.autocorrect}
        disabled={!settings.spellcheck}
        onChange={(on) => onSwitch("autocorrect", on)}
      />
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm">Language</span>
          <span className="block text-xs text-ink-500">Add more in Windows Settings › Time & language › Language & region.</span>
        </span>
        <select className="input max-w-64 py-1.5 text-sm" value={spellLanguage} disabled={!settings.spellcheck || !known.length} onChange={(e) => onLanguage(e.target.value)}>
          <option value="auto">Automatic{spellLanguage === "auto" && status?.language ? ` (${languageName(status.language)})` : ""}</option>
          {spellLanguage !== "auto" && !known.includes(spellLanguage) && <option value={spellLanguage}>{languageName(spellLanguage)} (not installed)</option>}
          {known.map((tag) => (
            <option key={tag} value={tag}>
              {languageName(tag)}
            </option>
          ))}
        </select>
      </label>
      {status && !status.language && (
        <p role="status" className="text-xs text-red-600 dark:text-red-400">
          Windows can't check this language on this computer, so basic checking is used instead, without auto-correct or ignored words.
        </p>
      )}
      <div>
        <p className="text-sm">Words ignored in all notes</p>
        {words.length === 0 ? (
          <p className="text-xs text-ink-500">None yet. To add one, right-click an underlined word.</p>
        ) : (
          <ul className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {words.map((word) => (
              <li key={word} className="inline-flex items-center gap-1 rounded-full border border-ink-200 py-0.5 pr-1 pl-2.5 text-xs dark:border-ink-700">
                {word}
                <button
                  type="button"
                  className="focus-ring rounded-full p-0.5 text-ink-500 hover:text-red-600"
                  aria-label={`Stop ignoring ${word}`}
                  title="Stop ignoring"
                  onClick={() => void spellService.stopIgnoring(word, null).catch((e) => setError(errorMessage(e)))}
                >
                  <XIcon width={11} height={11} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

function ShortcutList() {
  const groups: [string, { label: string; keys: string }[]][] = [
    ["Notes", APP_SHORTCUTS],
    ["Formatting", Object.values(FORMAT)],
    ["Tables (with the cursor in a table)", Object.values(TABLE)],
  ];
  return (
    <section className="card space-y-4">
      <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
      {groups.map(([title, items]) => (
        <div key={title}>
          <h3 className="mb-1.5 text-xs font-medium text-ink-500">{title}</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            {items.map((item) => (
              <Fragment key={item.label}>
                <dt>{item.label}</dt>
                <dd>
                  <kbd className="kbd">{item.keys}</kbd>
                </dd>
              </Fragment>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}

/** Profile tiles: a miniature window in each profile's own colours, plus its 60/30/10 split. */
function ColourProfilePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Colour profile" className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
      {PALETTES.map((p) => {
        const on = getPalette(value).id === p.id;
        const btn = buttonColours(p);
        return (
          <label
            key={p.id}
            className={`group relative cursor-pointer rounded-xl border p-2 transition duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500 ${
              on
                ? "border-accent-400 bg-accent-500/8 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent-500)_15%,transparent)]"
                : "border-ink-200 hover:border-ink-300 hover:bg-ink-100/50 dark:border-ink-700 dark:hover:bg-ink-800/50"
            }`}
          >
            <input type="radio" name="palette" className="sr-only" checked={on} onChange={() => onChange(p.id)} />
            {/* Miniature window */}
            <div className="flex h-16 overflow-hidden rounded-lg border border-black/5 shadow-sm transition-transform duration-200 group-hover:scale-[1.02]" style={{ background: p.main }} aria-hidden>
              <div className="flex w-[30%] flex-col gap-1 p-1.5" style={{ background: p.second }}>
                <span className="h-1.5 w-3 rounded-sm" style={{ background: p.accent }} />
                <span className="mt-1 h-1 w-full rounded-full opacity-60" style={{ background: p.main }} />
                <span className="h-1 w-4/5 rounded-full opacity-35" style={{ background: p.main }} />
                <span className="h-1 w-3/5 rounded-full opacity-35" style={{ background: p.main }} />
              </div>
              <div className="flex flex-1 flex-col gap-1 p-1.5">
                <span className="h-1.5 w-3/4 rounded-full opacity-70" style={{ background: p.second }} />
                <span className="h-1 w-full rounded-full opacity-25" style={{ background: p.second }} />
                <span className="h-1 w-5/6 rounded-full opacity-25" style={{ background: p.second }} />
                <span
                  className="mt-auto ml-auto rounded px-1.5 py-px text-[7px] leading-tight font-bold"
                  style={{ background: btn["--color-accent-btn"], color: btn["--color-on-accent"] }}
                >
                  Save
                </span>
              </div>
            </div>
            {/* 60 / 30 / 10 */}
            <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full" aria-hidden>
              <span style={{ width: "60%", background: p.main }} className="border-y border-l border-black/5" />
              <span style={{ width: "30%", background: p.second }} />
              <span style={{ width: "10%", background: p.accent }} />
            </div>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold">{p.name}</span>
                <span className="block truncate text-[10px] text-ink-500">{p.mood}</span>
              </span>
              {on && (
                <span className="anim-pop flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-(--color-accent-btn) text-(--color-on-accent)">
                  <CheckIcon width={10} height={10} strokeWidth={3} />
                </span>
              )}
            </div>
          </label>
        );
      })}
    </div>
  );
}

function ShortcutSection({ settings, onApply }: { settings: Settings; onApply: (s: string) => Promise<void> }) {
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState<string | null>(null);

  return (
    <section className="card space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Capture shortcut</h2>
          <p className="mt-1 text-xs text-ink-500">Opens the quick note popup from any application.</p>
        </div>
        <div className="text-right">
          <div className="text-xs text-ink-500">Active</div>
          <kbd className="kbd text-sm">{displayShortcut(settings.activeShortcut)}</kbd>
        </div>
      </div>

      {settings.shortcutError && (
        <div className="flex gap-2 rounded-md border border-ink-300 bg-ink-100 p-3 text-xs text-ink-800 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100">
          <AlertIcon className="mt-px shrink-0" width={14} height={14} />
          <div>
            <p className="font-medium">
              {displayShortcut(settings.shortcut)} isn't available
              {settings.usingFallback ? `, so ${displayShortcut(settings.activeShortcut)} is being used instead.` : "."}
            </p>
            <p className="mt-1 opacity-80">{settings.shortcutError}</p>
            <p className="mt-1 opacity-80">Windows or another app is already using it. Pick another shortcut below.</p>
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-xs text-ink-500">Presets</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void onApply(p)}
              className={`segmented ${settings.activeShortcut === p ? "segmented-on" : ""}`}
            >
              {settings.activeShortcut === p && <CheckIcon width={12} height={12} />}
              {displayShortcut(p)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs text-ink-500">Custom</p>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={recording ? (recorded ? displayShortcut(recorded) : "Press a key combination…") : recorded ? displayShortcut(recorded) : ""}
            placeholder="Click and press keys"
            aria-label="Record custom shortcut"
            onFocus={() => setRecording(true)}
            onBlur={() => setRecording(false)}
            onKeyDown={(e) => {
              if (e.key === "Tab") return;
              e.preventDefault();
              if (e.key === "Escape") return (e.currentTarget as HTMLInputElement).blur();
              const s = shortcutFromEvent(e);
              if (s) setRecorded(s);
            }}
            className="input w-64"
          />
          <button type="button" className="btn-primary" disabled={!recorded} onClick={() => recorded && void onApply(recorded)}>
            Apply
          </button>
        </div>
        <p className="mt-1 text-xs text-ink-500">Use at least one modifier: Ctrl, Alt, Shift or Win.</p>
      </div>
    </section>
  );
}

function BackupSection({ dataDir }: { dataDir: string }) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [restoring, setRestoring] = useState<BackupInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBackups(await settingsService.listBackups());
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshOnShow(() => void load());

  const backupNow = async () => {
    setBusy(true);
    try {
      const b = await settingsService.createBackup();
      setMessage({ kind: "ok", text: `Backup created: ${b.name}` });
      await load();
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!restoring) return;
    setBusy(true);
    try {
      const safety = await settingsService.restoreBackup(restoring.name);
      setMessage({ kind: "ok", text: `Restored ${restoring.name}. Your previous data was saved as ${safety.name}.` });
      await load();
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    } finally {
      setRestoring(null);
      setBusy(false);
    }
  };

  return (
    <section className="card space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Data & backups</h2>
          <p className="mt-1 text-xs text-ink-500">
            Notes are stored only on this computer in <code className="rounded bg-ink-100 px-1 dark:bg-ink-800">{dataDir}</code>
          </p>
        </div>
        <button type="button" className="btn-secondary shrink-0" onClick={() => void backupNow()} disabled={busy}>
          Back up now
        </button>
      </div>

      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
          {message.text}
        </p>
      )}

      {backups.length === 0 ? (
        <p className="text-xs text-ink-500">No backups yet.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-ink-100 overflow-y-auto rounded-md border border-ink-200 dark:divide-ink-800 dark:border-ink-700">
          {backups.map((b) => (
            <li key={b.name} className="flex items-center gap-3 px-3 py-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono" title={b.name}>
                {b.name}
              </span>
              <span className="text-ink-500">{formatDate(b.createdAt)}</span>
              <span className="w-16 text-right text-ink-500">{formatBytes(b.sizeBytes)}</span>
              <button type="button" className="btn-ghost py-1!" onClick={() => setRestoring(b)} disabled={busy}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={restoring !== null}
        title="Restore this backup?"
        message={
          <>
            All current notes and tags will be replaced with the contents of <b className="break-all">{restoring?.name}</b>. A backup of your
            current data is made first, so this can be undone.
          </>
        }
        confirmLabel="Restore"
        busy={busy}
        onConfirm={() => void restore()}
        onCancel={() => setRestoring(null)}
      />
    </section>
  );
}
