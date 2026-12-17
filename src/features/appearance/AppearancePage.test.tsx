import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { FONT_STORAGE_KEY } from "./font-preferences";
import { DEFAULT_FONT_ID } from "./fonts";
import {
  DEFAULT_THEME_ID,
  THEME_ID_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
} from "./theme-preferences";
import { AppearancePage } from "./AppearancePage";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useThemeStore } from "@/stores/theme-store";

describe("AppearancePage", () => {
  beforeEach(() => {
    window.localStorage.removeItem(FONT_STORAGE_KEY);
    window.localStorage.removeItem(THEME_ID_STORAGE_KEY);
    window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
    document.documentElement.removeAttribute("data-app-font");
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.classList.remove("dark");
    useAppearanceStore.setState({ fontId: DEFAULT_FONT_ID });
    useThemeStore.setState({ themeId: DEFAULT_THEME_ID, mode: "light" });
  });

  it("offers the reference fonts and marks the current default", () => {
    render(<AppearancePage />);

    expect(
      screen.getByRole("heading", { name: "Aparência" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Segoe UI/i }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /DM Sans/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /DM Mono/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Georgia/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Verdana/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Fonte do tema/i }),
    ).toBeInTheDocument();
  });

  it("applies and persists the selected font", async () => {
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(screen.getByRole("button", { name: /DM Sans/i }));

    expect(useAppearanceStore.getState().fontId).toBe("dm-sans");
    expect(document.documentElement).toHaveAttribute(
      "data-app-font",
      "dm-sans",
    );
    expect(window.localStorage.getItem(FONT_STORAGE_KEY)).toBe("dm-sans");
    expect(
      screen.getByRole("button", { name: /DM Sans/i }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("restores the default font", async () => {
    useAppearanceStore.getState().setFontId("georgia");
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(
      screen.getByRole("button", { name: /Restaurar padrão/i }),
    );

    expect(useAppearanceStore.getState().fontId).toBe(DEFAULT_FONT_ID);
    expect(document.documentElement).toHaveAttribute(
      "data-app-font",
      DEFAULT_FONT_ID,
    );
    expect(window.localStorage.getItem(FONT_STORAGE_KEY)).toBe(DEFAULT_FONT_ID);
  });

  it("restores the SIAC theme and default font, keeping the current mode", async () => {
    useThemeStore.getState().setThemeId("supabase");
    useThemeStore.getState().setMode("dark");
    const user = userEvent.setup();
    render(<AppearancePage />);

    const resetButton = screen.getByRole("button", {
      name: /Restaurar padrão/i,
    });

    expect(resetButton).toBeEnabled();

    await user.click(resetButton);

    expect(useThemeStore.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(useThemeStore.getState().mode).toBe("dark");
    expect(useAppearanceStore.getState().fontId).toBe(DEFAULT_FONT_ID);
    expect(document.documentElement).toHaveAttribute(
      "data-theme",
      DEFAULT_THEME_ID,
    );
    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_ID_STORAGE_KEY)).toBe(
      DEFAULT_THEME_ID,
    );
    expect(window.localStorage.getItem(FONT_STORAGE_KEY)).toBe(DEFAULT_FONT_ID);
  });

  it("shows Inter as the SIAC theme font", async () => {
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(screen.getByRole("button", { name: /Fonte do tema/i }));

    expect(screen.getByText("Tema · Inter")).toBeInTheDocument();
  });

  it("selects and persists the dark mode", async () => {
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(screen.getByRole("button", { name: "Escuro" }));

    expect(useThemeStore.getState().mode).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");
  });

  it("selects the light mode again", async () => {
    useThemeStore.getState().setMode("dark");
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(screen.getByRole("button", { name: "Claro" }));

    expect(useThemeStore.getState().mode).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("light");
  });

  it("selects and persists a theme", async () => {
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.click(screen.getByRole("button", { name: "Supabase" }));

    expect(useThemeStore.getState().themeId).toBe("supabase");
    expect(document.documentElement).toHaveAttribute("data-theme", "supabase");
    expect(window.localStorage.getItem(THEME_ID_STORAGE_KEY)).toBe("supabase");
    expect(
      screen.getByRole("button", { name: "Supabase" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("filters themes by name", async () => {
    const user = userEvent.setup();
    render(<AppearancePage />);

    await user.type(
      screen.getByRole("searchbox", { name: "Buscar tema" }),
      "Supabase",
    );

    expect(
      screen.getByRole("button", { name: "Supabase" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Twitter" }),
    ).not.toBeInTheDocument();
  });
});
