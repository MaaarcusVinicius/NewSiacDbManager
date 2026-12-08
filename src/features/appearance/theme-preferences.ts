import {
  DEFAULT_THEME_ID,
  getAppTheme,
  isAppThemeId,
  type AppThemeId,
} from "./themes";

export const THEME_ID_STORAGE_KEY = "new-siac-db-manager.theme";
export const THEME_MODE_STORAGE_KEY = "new-siac-db-manager.theme-mode";

export type ThemeMode = "light" | "dark";

export const DEFAULT_THEME_MODE: ThemeMode = "light";

export function readStoredThemeId(): AppThemeId {
  if (typeof window === "undefined") {
    return DEFAULT_THEME_ID;
  }

  try {
    const stored = window.localStorage.getItem(THEME_ID_STORAGE_KEY);
    return isAppThemeId(stored) ? stored : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") {
    return DEFAULT_THEME_MODE;
  }

  try {
    return window.localStorage.getItem(THEME_MODE_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return DEFAULT_THEME_MODE;
  }
}

export function applyTheme(themeId: AppThemeId, mode: ThemeMode) {
  if (typeof document === "undefined") {
    return;
  }

  const theme = getAppTheme(themeId);
  const root = document.documentElement;

  root.dataset.theme = themeId;
  root.classList.toggle("dark", mode === "dark");

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute(
      "content",
      mode === "dark" ? theme.darkBackground : theme.lightBackground,
    );
  }
}

export function persistThemeId(themeId: AppThemeId) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(THEME_ID_STORAGE_KEY, themeId);
  } catch {
    // A preferência continua válida durante a sessão mesmo sem armazenamento.
  }
}

export function persistThemeMode(mode: ThemeMode) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // A preferência continua válida durante a sessão mesmo sem armazenamento.
  }
}

export function initializeThemePreference() {
  applyTheme(readStoredThemeId(), readStoredThemeMode());
}

export { DEFAULT_THEME_ID };

