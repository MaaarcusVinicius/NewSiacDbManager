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
  background: "#f3f6f8",
  foreground: "#24303d",
  card: "#ffffff",
  "card-foreground": "#24303d",
  popover: "#ffffff",
  "popover-foreground": "#24303d",
  primary: "#006779",
  "primary-foreground": "#ffffff",
  secondary: "#dee9f3",
  "secondary-foreground": "#24303d",
  muted: "#f7f9fa",
  "muted-foreground": "#5f6a76",
  accent: "#8be8cf",
  "accent-foreground": "#14383d",
  destructive: "#ad3333",
  "destructive-foreground": "#ffffff",
  border: "#cad2d9",
  input: "#79828a",
  ring: "#006779",
  "chart-1": "#006779",
  "chart-2": "#8be8cf",
  "chart-3": "#d7f3e2",
  "chart-4": "#dee9f3",
  "chart-5": "#ad3333",
  sidebar: "#24303d",
  "sidebar-foreground": "#f3f6f8",
  "sidebar-primary": "#8be8cf",
  "sidebar-primary-foreground": "#14383d",
  "sidebar-accent": "#334553",
  "sidebar-accent-foreground": "#ffffff",
  "sidebar-border": "#3f505d",
  "sidebar-ring": "#8be8cf",
  "font-sans": '"Segoe UI", "Segoe UI Variable Text", Arial, sans-serif',
  "font-serif": 'Georgia, "Times New Roman", serif',
  "font-mono": '"DM Mono", "Cascadia Mono", Consolas, monospace',
  radius: "0.75rem",
  "shadow-color": "#000000",
  "shadow-opacity": "0.1",
  "shadow-blur": "3px",
  "shadow-spread": "0px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "1px",
  "letter-spacing": "0em",
  spacing: "0.25rem",
};

const SIAC_DARK = {
  background: "#172b37",
  foreground: "#edf6f7",
  card: "#1f3441",
  "card-foreground": "#edf6f7",
  popover: "#1f3441",
  "popover-foreground": "#edf6f7",
  primary: "#8be8cf",
  "primary-foreground": "#14383d",
  secondary: "#243b48",
  "secondary-foreground": "#edf6f7",
  muted: "#20323c",
  "muted-foreground": "#b8c7d0",
  accent: "#2f4a57",
  "accent-foreground": "#edf6f7",
  destructive: "#e07a7a",
  "destructive-foreground": "#14383d",
  border: "#30414e",
  input: "#3a4b58",
  ring: "#8be8cf",
  "chart-1": "#8be8cf",
  "chart-2": "#006779",
  "chart-3": "#d7f3e2",
  "chart-4": "#dee9f3",
  "chart-5": "#e07a7a",
  sidebar: "#111f28",
  "sidebar-foreground": "#edf6f7",
  "sidebar-primary": "#8be8cf",
  "sidebar-primary-foreground": "#14383d",
  "sidebar-accent": "#1f3441",
  "sidebar-accent-foreground": "#edf6f7",
  "sidebar-border": "#30414e",
  "sidebar-ring": "#8be8cf",
  "font-sans": '"Segoe UI", "Segoe UI Variable Text", Arial, sans-serif',
  "font-serif": 'Georgia, "Times New Roman", serif',
  "font-mono": '"DM Mono", "Cascadia Mono", Consolas, monospace',
  radius: "0.75rem",
  "shadow-color": "#000000",
  "shadow-opacity": "0.1",
  "shadow-blur": "3px",
  "shadow-spread": "0px",
  "shadow-offset-x": "0px",
  "shadow-offset-y": "1px",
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
