export const appFonts = [
  {
    id: "segoe-ui",
    name: "Segoe UI",
    description: "Padrão do SIAC. Interface nativa do Windows.",
  },
  {
    id: "dm-sans",
    name: "DM Sans",
    description: "Geométrica e contemporânea.",
  },
  {
    id: "dm-mono",
    name: "DM Mono",
    description: "Monoespaçada para dados e códigos.",
  },
  {
    id: "georgia",
    name: "Georgia",
    description: "Serifada, leitura editorial e pausada.",
  },
  {
    id: "verdana",
    name: "Verdana",
    description: "Alta legibilidade em telas.",
  },
  {
    id: "theme",
    name: "Fonte do tema",
    description: "Usa a tipografia do tema selecionado.",
  },
] as const;

export type AppFontId = (typeof appFonts)[number]["id"];
export type AppFont = (typeof appFonts)[number];

export const DEFAULT_FONT_ID: AppFontId = "segoe-ui";

export function isAppFontId(value: string | null): value is AppFontId {
  return appFonts.some((font) => font.id === value);
}

export function getAppFont(fontId: AppFontId): AppFont {
  return appFonts.find((font) => font.id === fontId) ?? appFonts[0];
}
