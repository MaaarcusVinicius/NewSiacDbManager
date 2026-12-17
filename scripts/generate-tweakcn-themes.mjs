import fs from "node:fs";
import path from "node:path";

const EDITOR_URL = "https://tweakcn.com/editor/theme";
const KNOWN_CHUNK_URL =
  "https://tweakcn.com/_next/static/chunks/89501622955b4da3.js?dpl=dpl_E1vvek2VXVojAt6W49JiTrGaAJu2";
const PROJECT_ROOT = process.cwd();
const THEMES_TS_PATH = path.join(PROJECT_ROOT, "src", "features", "appearance", "themes.ts");
const THEMES_CSS_PATH = path.join(PROJECT_ROOT, "src", "styles", "themes.css");

const CORE_KEYS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
];

const PREVIEW_KEYS = [
  "background",
  "foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "accent",
  "muted",
  "muted-foreground",
  "border",
];

const SIAC_LIGHT = {
  background: "#f0fafd",
  foreground: "#082144",
  card: "#ffffff",
  "card-foreground": "#082144",
  popover: "#ffffff",
  "popover-foreground": "#082144",
  primary: "#06779b",
  "primary-foreground": "#f0fafd",
  secondary: "#dceef6",
  "secondary-foreground": "#082144",
  muted: "#e6f4f9",
  "muted-foreground": "#526b80",
  accent: "#26b3c9",
  "accent-foreground": "#082144",
  destructive: "#b42318",
  "destructive-foreground": "#f0fafd",
  border: "#c0dce8",
  input: "#5e8fa8",
  ring: "#069ab1",
  "chart-1": "#06779b",
  "chart-2": "#069ab1",
  "chart-3": "#26b3c9",
  "chart-4": "#88c5db",
  "chart-5": "#b42318",
  sidebar: "#082144",
  "sidebar-foreground": "#88c5db",
  "sidebar-primary": "#26b3c9",
  "sidebar-primary-foreground": "#082144",
  "sidebar-accent": "#093a59",
  "sidebar-accent-foreground": "#26b3c9",
  "sidebar-border": "#0b5170",
  "sidebar-ring": "#26b3c9",
  "font-sans": "Inter, sans-serif",
  "font-serif": 'Georgia, "Times New Roman", serif',
  "font-mono": '"DM Mono", "Cascadia Mono", Consolas, monospace',
  radius: "0.5rem",
  "shadow-color": "#082144",
  "shadow-opacity": "0.16",
  "shadow-blur": "12px",
  "shadow-spread": "-4px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "4px",
  "letter-spacing": "0em",
  spacing: "0.25rem",
};

const SIAC_DARK = {
  background: "#082144",
  foreground: "#f0fafd",
  card: "#092d4f",
  "card-foreground": "#f0fafd",
  popover: "#093a59",
  "popover-foreground": "#f0fafd",
  primary: "#069ab1",
  "primary-foreground": "#f0fafd",
  secondary: "#093a59",
  "secondary-foreground": "#f0fafd",
  muted: "#0b3554",
  "muted-foreground": "#88c5db",
  accent: "#26b3c9",
  "accent-foreground": "#082144",
  destructive: "#f87171",
  "destructive-foreground": "#082144",
  border: "#0b5170",
  input: "#0b5170",
  ring: "#069ab1",
  "chart-1": "#26b3c9",
  "chart-2": "#069ab1",
  "chart-3": "#06779b",
  "chart-4": "#88c5db",
  "chart-5": "#f87171",
  sidebar: "#082144",
  "sidebar-foreground": "#88c5db",
  "sidebar-primary": "#26b3c9",
  "sidebar-primary-foreground": "#082144",
  "sidebar-accent": "#093a59",
  "sidebar-accent-foreground": "#26b3c9",
  "sidebar-border": "#0b5170",
  "sidebar-ring": "#26b3c9",
  "font-sans": "Inter, sans-serif",
  "font-serif": 'Georgia, "Times New Roman", serif',
  "font-mono": '"DM Mono", "Cascadia Mono", Consolas, monospace',
  radius: "0.5rem",
  "shadow-color": "#020b18",
  "shadow-opacity": "0.45",
  "shadow-blur": "12px",
  "shadow-spread": "-4px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "4px",
  "letter-spacing": "0em",
  spacing: "0.25rem",
};

const SHADCN_LIGHT = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  card: "#ffffff",
  "card-foreground": "#0a0a0a",
  popover: "#ffffff",
  "popover-foreground": "#0a0a0a",
  primary: "#171717",
  "primary-foreground": "#fafafa",
  secondary: "#f5f5f5",
  "secondary-foreground": "#171717",
  muted: "#f5f5f5",
  "muted-foreground": "#737373",
  accent: "#f5f5f5",
  "accent-foreground": "#171717",
  destructive: "#e7000b",
  "destructive-foreground": "#ffffff",
  border: "#e5e5e5",
  input: "#e5e5e5",
  ring: "#a1a1a1",
  "chart-1": "#bfdbfe",
  "chart-2": "#60a5fa",
  "chart-3": "#3b82f6",
  "chart-4": "#2563eb",
  "chart-5": "#1d4ed8",
  sidebar: "#fafafa",
  "sidebar-foreground": "#0a0a0a",
  "sidebar-primary": "#171717",
  "sidebar-primary-foreground": "#fafafa",
  "sidebar-accent": "#f5f5f5",
  "sidebar-accent-foreground": "#171717",
  "sidebar-border": "#e5e5e5",
  "sidebar-ring": "#a1a1a1",
  "font-sans":
    "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif",
  "font-serif": 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  "font-mono":
    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  radius: "0.5rem",
  "shadow-color": "#000000",
  "shadow-opacity": "0.1",
  "shadow-blur": "3px",
  "shadow-spread": "0px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "1px",
  "letter-spacing": "0em",
  spacing: "0.25rem",
};

const SHADCN_DARK = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  card: "#171717",
  "card-foreground": "#fafafa",
  popover: "#262626",
  "popover-foreground": "#fafafa",
  primary: "#e5e5e5",
  "primary-foreground": "#171717",
  secondary: "#262626",
  "secondary-foreground": "#fafafa",
  muted: "#262626",
  "muted-foreground": "#a1a1a1",
  accent: "#404040",
  "accent-foreground": "#fafafa",
  destructive: "#ff6467",
  "destructive-foreground": "#fafafa",
  border: "#282828",
  input: "#343434",
  ring: "#737373",
  "chart-1": "#91c5ff",
  "chart-2": "#3a81f6",
  "chart-3": "#2563ef",
  "chart-4": "#1a4eda",
  "chart-5": "#1f3fad",
  sidebar: "#171717",
  "sidebar-foreground": "#fafafa",
  "sidebar-primary": "#1447e6",
  "sidebar-primary-foreground": "#fafafa",
  "sidebar-accent": "#262626",
  "sidebar-accent-foreground": "#fafafa",
  "sidebar-border": "#282828",
  "sidebar-ring": "#525252",
  "font-sans":
    "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif",
  "font-serif": 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  "font-mono":
    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  radius: "0.5rem",
  "shadow-color": "#000000",
  "shadow-opacity": "0.1",
  "shadow-blur": "3px",
  "shadow-spread": "0px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "1px",
  "letter-spacing": "0em",
  spacing: "0.25rem",
};

function normalizeThemeFont(fontSans) {
  if (!fontSans) return fontSans;
  return fontSans
    .replace(/(^|,\s*)Outfit(?=,|$)/g, '$1"Outfit Variable", Outfit')
    .replace(/(^|,\s*)Inter(?=,|$)/g, '$1"Inter Variable", Inter');
}

function fontLabel(fontSans) {
  if (!fontSans) return "Sistema";
  const first = fontSans.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
  if (!first || first === "ui-sans-serif" || first === "system-ui") return "Sistema";
  if (first === "ui-serif") return "Serifada";
  if (first === "ui-monospace" || first === "monospace") return "Mono";
  return first.replace(/ Variable$/, "");
}

async function fetchChunkText() {
  const html = await fetch(EDITOR_URL).then((response) => {
    if (!response.ok) throw new Error(`Falha ao abrir ${EDITOR_URL}: ${response.status}`);
    return response.text();
  });

  const scriptUrls = [...html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"/g)].map(
    (match) => new URL(match[1], EDITOR_URL).href,
  );
  const candidates = [...new Set([...scriptUrls, KNOWN_CHUNK_URL])];

  for (const url of candidates) {
    try {
      const text = await fetch(url).then((response) => (response.ok ? response.text() : ""));
      if (text.includes("defaultPresets")) return { text, url };
    } catch {
      // Tenta o próximo chunk.
    }
  }

  throw new Error("Chunk com defaultPresets não encontrado. Atualize KNOWN_CHUNK_URL.");
}

function extractPresets(text) {
  const assignment = "let e={";
  const start = text.indexOf(assignment);
  if (start < 0) throw new Error("Objeto defaultPresets não encontrado.");

  const objectStart = start + "let e=".length;
  let depth = 0;
  let inString = null;
  let escape = false;
  let end = -1;

  for (let i = objectStart; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (char === "\\") {
        escape = true;
      } else if (char === inString) {
        inString = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      inString = char;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  if (end < 0) throw new Error("Fim do objeto defaultPresets não encontrado.");
  const objectText = text.slice(objectStart, end);
  return Function("return (" + objectText + ")")();
}

function buildThemes(presets) {
  const presetEntries = Object.entries(presets).sort(([, a], [, b]) =>
    String(a.label ?? "").localeCompare(String(b.label ?? ""), "pt-BR"),
  );

  return [
    ["siac", { label: "SIAC", styles: { light: SIAC_LIGHT, dark: SIAC_DARK } }],
    [
      "shadcn-default",
      { label: "Shadcn Default", styles: { light: SHADCN_LIGHT, dark: SHADCN_DARK } },
    ],
    ...presetEntries,
  ].map(([id, preset]) => {
    const light = preset.styles?.light ?? {};
    const dark = { ...light, ...(preset.styles?.dark ?? {}) };
    const fontSans = normalizeThemeFont(
      light["font-sans"] ?? dark["font-sans"] ?? SHADCN_LIGHT["font-sans"],
    );
    return {
      id,
      label: preset.label ?? id,
      fontSans,
      fontLabel: fontLabel(fontSans),
      lightBackground: light.background ?? SHADCN_LIGHT.background,
      darkBackground: dark.background ?? SHADCN_DARK.background,
      light,
      dark,
    };
  });
}

function shadowLines(style) {
  const color = style["shadow-color"] ?? "#000000";
  const opacity = Math.min(
    1,
    Math.max(0, Number.parseFloat(style["shadow-opacity"] ?? "0.1") || 0.1),
  );
  const blur = style["shadow-blur"] ?? "3px";
  const spread = style["shadow-spread"] ?? "0px";
  const offsetX = style["shadow-offset-x"] ?? "0px";
  const offsetY = style["shadow-offset-y"] ?? "1px";
  const pct = (value) => `${(Math.min(1, Math.max(0, value)) * 100).toFixed(2)}%`;
  const shadow = (value, blurValue = blur, spreadValue = spread, y = offsetY) =>
    `${offsetX} ${y} ${blurValue} ${spreadValue} color-mix(in srgb, ${color} ${pct(value)}, transparent)`;

  return [
    `  --shadow-2xs: ${shadow(opacity * 0.5)};`,
    `  --shadow-xs: ${shadow(opacity * 0.5)};`,
    `  --shadow-sm: ${shadow(opacity)}, ${shadow(opacity, `calc(${blur} + 1px)`, spread, `calc(${offsetY} - 1px)`)};`,
    `  --shadow: ${shadow(opacity)}, ${shadow(opacity, `calc(${blur} + 1px)`, spread, `calc(${offsetY} - 1px)`)};`,
    `  --shadow-md: ${shadow(opacity)}, ${shadow(opacity, `calc(${blur} + 1px)`, spread, `calc(${offsetY} + 1px)`)};`,
    `  --shadow-lg: ${shadow(opacity)}, ${shadow(opacity, `calc(${blur} + 3px)`, spread, `calc(${offsetY} + 3px)`)};`,
    `  --shadow-xl: ${shadow(opacity)}, ${shadow(opacity, `calc(${blur} + 7px)`, spread, `calc(${offsetY} + 7px)`)};`,
    `  --shadow-2xl: ${shadow(Math.min(opacity * 1.5, 0.5), `calc(${blur} + 8px)`, spread, `calc(${offsetY} + 8px)`)};`,
  ];
}

function themeBlock(style, fallback) {
  const lines = [];
  for (const key of CORE_KEYS) {
    const value = style[key] ?? fallback[key];
    if (value) lines.push(`  --${key}: ${value};`);
  }
  lines.push(
    `  --theme-font-sans: ${normalizeThemeFont(style["font-sans"] ?? fallback["font-sans"])};`,
  );
  lines.push(`  --theme-font-serif: ${style["font-serif"] ?? fallback["font-serif"]};`);
  lines.push(`  --theme-font-mono: ${style["font-mono"] ?? fallback["font-mono"]};`);
  lines.push(`  --tracking-normal: ${style["letter-spacing"] ?? "0em"};`);
  lines.push(`  --radius: ${style.radius ?? "0.5rem"};`);
  lines.push(`  --spacing: ${style.spacing ?? "0.25rem"};`);
  lines.push(...shadowLines(style));
  return lines.join("\n");
}

function previewBlock(style, fallback) {
  return PREVIEW_KEYS.map(
    (key) => `  --preview-${key}: ${style[key] ?? fallback[key]};`,
  ).join("\n");
}

function generateCss(themes) {
  const blocks = [
    "/* Gerado por scripts/generate-tweakcn-themes.mjs. Não editar manualmente. */",
    "",
  ];

  for (const theme of themes) {
    blocks.push(
      `html[data-theme="${theme.id}"] {`,
      themeBlock(theme.light, SHADCN_LIGHT),
      "}",
      "",
      `html[data-theme="${theme.id}"].dark {`,
      themeBlock(theme.dark, SHADCN_DARK),
      "}",
      "",
      `[data-theme-preview="${theme.id}"] {`,
      previewBlock(theme.light, SHADCN_LIGHT),
      "}",
      "",
      `.dark [data-theme-preview="${theme.id}"] {`,
      previewBlock(theme.dark, SHADCN_DARK),
      "}",
      "",
    );
  }

  return blocks.join("\n");
}

function generateTs(themes) {
  const entries = themes
    .map(
      (theme) => `  {
    id: ${JSON.stringify(theme.id)},
    label: ${JSON.stringify(theme.label)},
    fontSans: ${JSON.stringify(theme.fontSans)},
    fontLabel: ${JSON.stringify(theme.fontLabel)},
    lightBackground: ${JSON.stringify(theme.lightBackground)},
    darkBackground: ${JSON.stringify(theme.darkBackground)},
  },`,
    )
    .join("\n");

  return `/* Gerado por scripts/generate-tweakcn-themes.mjs. Não editar manualmente. */

export interface AppThemeDefinition {
  id: string;
  label: string;
  fontSans: string;
  fontLabel: string;
  lightBackground: string;
  darkBackground: string;
}

export const appThemes = [
${entries}
] as const satisfies readonly AppThemeDefinition[];

export type AppThemeId = (typeof appThemes)[number]["id"];

export const DEFAULT_THEME_ID: AppThemeId = "siac";

export function isAppThemeId(value: string | null): value is AppThemeId {
  return appThemes.some((theme) => theme.id === value);
}

export function getAppTheme(themeId: AppThemeId): AppThemeDefinition {
  return appThemes.find((theme) => theme.id === themeId) ?? appThemes[0];
}
`;
}

async function main() {
  const { text, url } = await fetchChunkText();
  const presets = extractPresets(text);
  const themes = buildThemes(presets);
  const css = generateCss(themes);
  const ts = generateTs(themes);

  fs.mkdirSync(path.dirname(THEMES_TS_PATH), { recursive: true });
  fs.mkdirSync(path.dirname(THEMES_CSS_PATH), { recursive: true });
  fs.writeFileSync(THEMES_CSS_PATH, css, "utf8");
  fs.writeFileSync(THEMES_TS_PATH, ts, "utf8");

  console.log(`Fonte: ${url}`);
  console.log(`Presets do tweakcn: ${Object.keys(presets).length}`);
  console.log(`Temas gerados: ${themes.length}`);
  console.log(`CSS: ${path.relative(PROJECT_ROOT, THEMES_CSS_PATH)}`);
  console.log(`TS: ${path.relative(PROJECT_ROOT, THEMES_TS_PATH)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
