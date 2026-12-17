import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getAppTheme } from "./themes";

const themesCss = readFileSync(
  resolve(process.cwd(), "src", "styles", "themes.css"),
  "utf8",
);

function getCssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = css.indexOf("}", start);
  return css.slice(start, end);
}

describe("Tema SIAC — identidade visual da marca", () => {
  it("expõe os metadados da marca e Inter como fonte do tema", () => {
    expect(getAppTheme("siac")).toEqual({
      id: "siac",
      label: "SIAC",
      fontSans: '"Inter Variable", Inter, sans-serif',
      fontLabel: "Inter",
      lightBackground: "#f0fafd",
      darkBackground: "#082144",
    });
  });

  it("aplica a paleta navy/ciano/turquesa no modo escuro", () => {
    const darkBlock = getCssBlock(themesCss, 'html[data-theme="siac"].dark');

    expect(darkBlock).toContain("--background: #082144;");
    expect(darkBlock).toContain("--foreground: #f0fafd;");
    expect(darkBlock).toContain("--card: #092d4f;");
    expect(darkBlock).toContain("--primary: #069ab1;");
    expect(darkBlock).toContain("--secondary: #093a59;");
    expect(darkBlock).toContain("--accent: #26b3c9;");
    expect(darkBlock).toContain("--border: #0b5170;");
    expect(darkBlock).toContain("--sidebar: #082144;");
    expect(darkBlock).toContain(
      '--theme-font-sans: "Inter Variable", Inter, sans-serif;',
    );
    expect(darkBlock).toContain("--radius: 0.5rem;");
    expect(darkBlock).not.toContain("#8be8cf");
    expect(darkBlock).not.toContain("#172b37");
  });

  it("mantém a derivação clara e a sidebar navy no modo claro", () => {
    const lightBlock = getCssBlock(themesCss, 'html[data-theme="siac"]');

    expect(lightBlock).toContain("--background: #f0fafd;");
    expect(lightBlock).toContain("--foreground: #082144;");
    expect(lightBlock).toContain("--card: #ffffff;");
    expect(lightBlock).toContain("--primary: #06779b;");
    expect(lightBlock).toContain("--accent: #26b3c9;");
    expect(lightBlock).toContain("--sidebar: #082144;");
    expect(lightBlock).toContain(
      '--theme-font-sans: "Inter Variable", Inter, sans-serif;',
    );
    expect(lightBlock).not.toContain("#006779");
    expect(lightBlock).not.toContain("#f3f6f8");
  });

  it("atualiza as variáveis de prévia do SIAC nos dois modos", () => {
    const lightPreview = getCssBlock(themesCss, '[data-theme-preview="siac"]');
    const darkPreview = getCssBlock(
      themesCss,
      '.dark [data-theme-preview="siac"]',
    );

    expect(lightPreview).toContain("--preview-background: #f0fafd;");
    expect(lightPreview).toContain("--preview-primary: #06779b;");
    expect(darkPreview).toContain("--preview-background: #082144;");
    expect(darkPreview).toContain("--preview-primary: #069ab1;");
    expect(darkPreview).toContain("--preview-accent: #26b3c9;");
  });
});
