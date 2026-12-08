import { create } from "zustand";
import {
  DEFAULT_THEME_ID,
  type AppThemeId,
} from "@/features/appearance/themes";
import {
  applyTheme,
  persistThemeId,
  persistThemeMode,
  readStoredThemeId,
  readStoredThemeMode,
  type ThemeMode,
} from "@/features/appearance/theme-preferences";

interface ThemeState {
  themeId: AppThemeId;
  mode: ThemeMode;
  setThemeId: (themeId: AppThemeId) => void;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  resetTheme: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  themeId: readStoredThemeId(),
  mode: readStoredThemeMode(),
  setThemeId: (themeId) => {
    persistThemeId(themeId);
    applyTheme(themeId, get().mode);
    set({ themeId });
  },
  setMode: (mode) => {
    persistThemeMode(mode);
    applyTheme(get().themeId, mode);
    set({ mode });
  },
  toggleMode: () => {
    const nextMode = get().mode === "dark" ? "light" : "dark";
    persistThemeMode(nextMode);
    applyTheme(get().themeId, nextMode);
    set({ mode: nextMode });
  },
  resetTheme: () => {
    persistThemeId(DEFAULT_THEME_ID);
    applyTheme(DEFAULT_THEME_ID, get().mode);
    set({ themeId: DEFAULT_THEME_ID });
  },
}));

export { DEFAULT_THEME_ID };
