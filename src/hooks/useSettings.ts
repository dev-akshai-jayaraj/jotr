import { useCallback, useEffect, useState } from "react";
import { errorMessage, settingsService } from "../services/settingsService";
import { applyPalette, cachedPaletteId } from "../lib/palettes";
import type { Settings, Theme } from "../types";
import { useRefreshOnShow } from "./useRefreshOnShow";
import { useTauriEvent } from "./useTauriEvent";

const THEME_CACHE_KEY = "qn-theme";

let paletteId: string | null = cachedPaletteId();

export function applyTheme(theme: Theme) {
  const dark =
    theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  localStorage.setItem(THEME_CACHE_KEY, theme);
  // Profiles have light and dark shade variants.
  applyPalette(paletteId, dark);
}

/** Switches the colour profile (keeps the current light/dark mode). */
export function setPaletteId(id: string) {
  paletteId = id;
  applyPalette(id, document.documentElement.classList.contains("dark"));
}

/** Applies the last known theme immediately to avoid a flash on startup. */
export function applyCachedTheme() {
  const cached = localStorage.getItem(THEME_CACHE_KEY) as Theme | null;
  applyTheme(cached ?? "system");
}

/** Loads settings, keeps them in sync across windows, and applies the theme. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setSettings(await settingsService.get());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);
  useTauriEvent<Settings>("settings-changed", setSettings);
  useRefreshOnShow(() => void reload());

  const theme = settings?.theme;
  useEffect(() => {
    if (!theme) return;
    applyTheme(theme);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(theme);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const palette = settings?.palette;
  useEffect(() => {
    if (palette) setPaletteId(palette);
  }, [palette]);

  return { settings, setSettings, error, reload };
}
