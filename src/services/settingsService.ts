import { invoke } from "@tauri-apps/api/core";
import type { BackupInfo, CaptureBehavior, DashboardView, Settings, Switch, Theme } from "../types";

export const settingsService = {
  get: () => invoke<Settings>("get_settings"),
  setShortcut: (shortcut: string) => invoke<Settings>("set_shortcut", { shortcut }),
  setAutostart: (enabled: boolean) => invoke<Settings>("set_autostart", { enabled }),
  setTheme: (theme: Theme) => invoke<Settings>("set_theme", { theme }),
  setCaptureBehavior: (behavior: CaptureBehavior) => invoke<Settings>("set_capture_behavior", { behavior }),
  setPalette: (palette: string) => invoke<Settings>("set_palette", { palette }),
  setSwitch: (name: Switch, on: boolean) => invoke<Settings>("set_switch", { name, on }),
  setSpellLanguage: (language: string) => invoke<Settings>("set_spell_language", { language }),
  setOnboarded: (done: boolean) => invoke<Settings>("set_onboarded", { done }),
  createBackup: () => invoke<BackupInfo>("create_backup"),
  listBackups: () => invoke<BackupInfo[]>("list_backups"),
  restoreBackup: (name: string) => invoke<BackupInfo>("restore_backup", { name }),
};

export const windowService = {
  hideCapture: () => invoke<void>("hide_capture"),
  openCapture: () => invoke<void>("open_capture"),
  openDashboard: (view?: DashboardView) => invoke<void>("open_dashboard", { view }),
  /** Answers "app:exit-requested". */
  exitReady: (saved: boolean) => invoke<void>("exit_ready", { saved }),
};

/** Errors from Rust commands arrive as strings. */
export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
