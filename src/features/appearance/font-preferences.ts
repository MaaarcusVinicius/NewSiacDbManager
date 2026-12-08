import { DEFAULT_FONT_ID, isAppFontId, type AppFontId } from "./fonts";

export const FONT_STORAGE_KEY = "new-siac-db-manager.app-font";

export function readStoredFontId(): AppFontId {
  if (typeof window === "undefined") {
    return DEFAULT_FONT_ID;
  }

  try {
    const stored = window.localStorage.getItem(FONT_STORAGE_KEY);
    return isAppFontId(stored) ? stored : DEFAULT_FONT_ID;
  } catch {
    return DEFAULT_FONT_ID;
  }
}

export function persistFontId(fontId: AppFontId) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(FONT_STORAGE_KEY, fontId);
  } catch {
    // A preferência continua válida durante a sessão mesmo sem armazenamento.
  }
}

export function applyFontToDocument(fontId: AppFontId) {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.dataset.appFont = fontId;
}

export function initializeFontPreference() {
  applyFontToDocument(readStoredFontId());
}
