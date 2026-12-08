import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { FONT_STORAGE_KEY } from "@/features/appearance/font-preferences";
import {
  THEME_ID_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
} from "@/features/appearance/theme-preferences";
import { useToastStore } from "@/stores/toast-store";
import "@testing-library/jest-dom/vitest";

afterEach(() => {
  cleanup();
  useToastStore.setState({ toasts: [] });
  window.localStorage.removeItem(FONT_STORAGE_KEY);
  window.localStorage.removeItem(THEME_ID_STORAGE_KEY);
  window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
  document.documentElement.removeAttribute("data-app-font");
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.classList.remove("dark");
});
