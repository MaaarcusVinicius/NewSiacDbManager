import { useState } from "react";
import { cn } from "cn";
import {
  Check,
  Moon,
  Palette,
  RotateCcw,
  Search,
  Sun,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { appThemes, DEFAULT_THEME_ID, getAppTheme } from "./themes";
import { appFonts, DEFAULT_FONT_ID, getAppFont } from "./fonts";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useThemeStore } from "@/stores/theme-store";

const palette = [
  { name: "Fundo", className: "bg-background", token: "--background" },
  { name: "Superfície", className: "bg-card", token: "--card" },
  { name: "Texto", className: "bg-foreground", token: "--foreground" },
  { name: "Principal", className: "bg-primary", token: "--primary" },
  { name: "Secundário", className: "bg-secondary", token: "--secondary" },
  { name: "Destaque", className: "bg-accent", token: "--accent" },
  { name: "Borda", className: "bg-border", token: "--border" },
];

export function AppearancePage() {
  const [query, setQuery] = useState("");
  const fontId = useAppearanceStore((state) => state.fontId);
  const setFontId = useAppearanceStore((state) => state.setFontId);
  const resetFont = useAppearanceStore((state) => state.resetFont);
  const themeId = useThemeStore((state) => state.themeId);
  const mode = useThemeStore((state) => state.mode);
  const setThemeId = useThemeStore((state) => state.setThemeId);
  const setMode = useThemeStore((state) => state.setMode);
  const resetTheme = useThemeStore((state) => state.resetTheme);

  const currentFont = getAppFont(fontId);
  const currentTheme = getAppTheme(themeId);
  const defaultFont = getAppFont(DEFAULT_FONT_ID);
  const defaultTheme = getAppTheme(DEFAULT_THEME_ID);
  const isDefaultDesignSystem =
    fontId === DEFAULT_FONT_ID && themeId === DEFAULT_THEME_ID;
  const currentFontLabel =
    fontId === "theme" ? `Tema · ${currentTheme.fontLabel}` : currentFont.name;
  const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");
  const filteredThemes = normalizedQuery
    ? appThemes.filter((theme) =>
        theme.label.toLocaleLowerCase("pt-BR").includes(normalizedQuery),
      )
    : appThemes;

  const resetDesignSystem = () => {
    resetTheme();
    resetFont();
  };

  return (
    <section aria-labelledby="appearance-title" className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl space-y-3">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Design system / Aparência
          </p>
          <h1
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
            id="appearance-title"
          >
            Aparência
          </h1>
          <p className="max-w-xl text-sm leading-6 text-muted-foreground">
            Escolha o tema e a fonte padrão da interface. As preferências ficam
            salvas neste computador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 rounded-[var(--radius-surface)] border border-border bg-card px-4 py-3 shadow-sm">
            <span className="grid size-9 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
              <Palette aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="technical-label text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                Tema atual
              </p>
              <p className="mt-0.5 text-sm font-semibold">{currentTheme.label}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-[var(--radius-surface)] border border-border bg-card px-4 py-3 shadow-sm">
            <span className="grid size-9 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
              <Type aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="technical-label text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                Fonte atual
              </p>
              <p className="mt-0.5 text-sm font-semibold">{currentFontLabel}</p>
            </div>
          </div>
        </div>
      </header>

      <Card size="sm">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardDescription>Tema</CardDescription>
            <CardTitle className="text-lg">Estilo da aplicação</CardTitle>
          </div>

          <div className="flex items-center gap-1 rounded-[var(--radius-control)] border border-border bg-muted/40 p-1">
            {(["light", "dark"] as const).map((value) => {
              const active = mode === value;
              const Icon = value === "light" ? Sun : Moon;

              return (
                <button
                  aria-pressed={active}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1.5 text-xs font-medium transition",
                    active
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  key={value}
                  onClick={() => setMode(value)}
                  type="button"
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {value === "light" ? "Claro" : "Escuro"}
                </button>
              );
            })}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              aria-label="Buscar tema"
              className="h-10 w-full rounded-[var(--radius-control)] border border-input bg-background pr-3 pl-9 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="Buscar tema…"
              type="search"
              value={query}
            />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {filteredThemes.map((theme) => {
              const selected = theme.id === themeId;

              return (
                <button
                  aria-label={theme.label}
                  aria-pressed={selected}
                  className={cn(
                    "group flex flex-col rounded-[var(--radius-surface)] border bg-[var(--preview-background)] p-3 text-left shadow-sm transition-all outline-none",
                    "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected
                      ? "border-primary ring-1 ring-primary/30"
                      : "border-[var(--preview-border)] hover:border-primary/50",
                  )}
                  data-theme-preview={theme.id}
                  key={theme.id}
                  onClick={() => setThemeId(theme.id)}
                  type="button"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--preview-foreground)]">
                      {theme.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border",
                        selected
                          ? "border-[var(--preview-primary)] bg-[var(--preview-primary)] text-[var(--preview-primary-foreground)]"
                          : "border-[var(--preview-border)] text-transparent",
                      )}
                    >
                      <Check className="size-3" />
                    </span>
                  </span>

                  <span
                    aria-hidden="true"
                    className="mt-3 grid grid-cols-4 gap-1.5"
                  >
                    <span className="h-9 rounded-[var(--radius-control)] bg-[var(--preview-primary)]" />
                    <span className="h-9 rounded-[var(--radius-control)] bg-[var(--preview-secondary)]" />
                    <span className="h-9 rounded-[var(--radius-control)] bg-[var(--preview-accent)]" />
                    <span className="h-9 rounded-[var(--radius-control)] bg-[var(--preview-muted)]" />
                  </span>

                  <span
                    aria-hidden="true"
                    className="mt-3 flex items-center justify-between gap-2 text-[10px] text-[var(--preview-muted-foreground)]"
                  >
                    <span>{theme.fontLabel}</span>
                    <span>{mode === "dark" ? "Escuro" : "Claro"}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {filteredThemes.length === 0 ? (
            <p className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground">
              Nenhum tema encontrado.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div>
          <p className="technical-label text-[10px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Tipografia
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em]">
            Fonte da interface
          </h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {appFonts.map((font) => {
            const selected = font.id === fontId;

            return (
              <button
                aria-pressed={selected}
                className={cn(
                  "group relative flex min-h-[196px] flex-col rounded-[var(--radius-surface)] border bg-card p-5 text-left shadow-sm transition-all outline-none",
                  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected
                    ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                    : "border-border hover:border-primary/40 hover:bg-muted/40",
                )}
                key={font.id}
                onClick={() => setFontId(font.id)}
                type="button"
              >
                <span className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block text-sm font-semibold">
                      {font.name}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                      {font.description}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full border",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-transparent",
                    )}
                  >
                    <Check className="size-3.5" />
                  </span>
                </span>
                <span
                  className="mt-6 block text-4xl leading-none font-semibold tracking-[-0.06em]"
                  data-font-preview={font.id}
                >
                  Aa
                </span>
                <span
                  className="mt-3 block text-sm text-muted-foreground"
                  data-font-preview={font.id}
                >
                  SIAC Sistemas · 0123456789
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Design system padrão</CardDescription>
            <CardTitle className="text-lg">
              {defaultTheme.label} · {defaultFont.name}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs leading-5 text-muted-foreground">
              Restaura o tema {defaultTheme.label} e a fonte {defaultFont.name},
              mantendo o modo atual.
            </p>
            <Button
              className="w-fit"
              disabled={isDefaultDesignSystem}
              onClick={resetDesignSystem}
              size="sm"
              variant="outline"
            >
              <RotateCcw aria-hidden="true" />
              Restaurar padrão
            </Button>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>Paleta do tema</CardDescription>
            <CardTitle className="text-lg">{currentTheme.label}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {palette.map((color) => (
              <div className="space-y-2" key={color.name}>
                <div
                  aria-hidden="true"
                  className={cn(
                    "h-12 rounded-[var(--radius-control)] border border-border/80",
                    color.className,
                  )}
                />
                <div>
                  <p className="text-xs font-medium">{color.name}</p>
                  <p className="technical-label text-[10px] text-muted-foreground uppercase">
                    {color.token}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
