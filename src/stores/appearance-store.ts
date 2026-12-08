import { create } from "zustand";
import { DEFAULT_FONT_ID, type AppFontId } from "@/features/appearance/fonts";
import {
  applyFontToDocument,
  persistFontId,
  readStoredFontId,
} from "@/features/appearance/font-preferences";

interface AppearanceState {
  fontId: AppFontId;
  setFontId: (fontId: AppFontId) => void;
  resetFont: () => void;
}

export const useAppearanceStore = create<AppearanceState>((set) => ({
  fontId: readStoredFontId(),
  setFontId: (fontId) => {
    persistFontId(fontId);
    applyFontToDocument(fontId);
    set({ fontId });
  },
  resetFont: () => {
    persistFontId(DEFAULT_FONT_ID);
    applyFontToDocument(DEFAULT_FONT_ID);
    set({ fontId: DEFAULT_FONT_ID });
  },
}));
