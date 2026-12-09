# Direção visual — NewSiacDbManager

## Tese

**Bancada editorial de operações locais:** uma interface de administração técnica com hierarquia calma, sinais de estado claros e sem aparência de dashboard SaaS genérico.

## DFII

| Dimensão | Nota | Justificativa |
|---|---:|---|
| Impacto estético | 4/5 | Contraste entre navegação escura (sidebar do tema) e área de trabalho clara. |
| Adequação ao contexto | 5/5 | A densidade e a linguagem visual remetem a uma ferramenta administrativa desktop. |
| Viabilidade | 5/5 | CSS, Tailwind e componentes locais do shadcn/ui. |
| Segurança de desempenho | 5/5 | Sem 3D, animações contínuas ou recursos remotos. |
| Risco de consistência | 4/5 | A navegação escura e a área clara exigem tokens aplicados de forma disciplinada. |

**DFII: 15** (`4 + 5 + 5 + 5 - 4`).

## Sistema visual

- **Tipografia:** Segoe UI (padrão do tema SIAC, via `--font-app`) para a interface; utilitários `font-mono` usam a fonte mono do tema (`--theme-font-mono`). Rótulos técnicos (`.technical-label`) seguem a fonte da interface com numerais tabulares. Em caso de conflito, prevalece `docs/design-system.md`.
- **Paleta:** tokens do tema ativo (padrão SIAC: teal `#006779`, destaque `#8be8cf`, sidebar `#24303d` e superfícies claras) e tokens semânticos globais `--success`, `--warning` e `--destructive`.
- **Composição:** trilho lateral escuro, área de trabalho espaçosa e painéis com contornos finos.
- **Movimento:** restrito a estados de interação e ao indicador de atualização; sem animação decorativa.
- **Acessibilidade:** navegação por botões semânticos, foco visível, mensagens com `role` apropriado e respeito ao fluxo de leitura.

## Âncora de diferenciação

Sem o logotipo, o aplicativo ainda é reconhecível pelo trilho de sidebar escuro com grade de calibração, rótulos técnicos espaçados e sinais de estado no accent/success do tema.

## Limite funcional

A tela inicial explica a fundação e conduz ao diagnóstico. Não apresenta métricas inventadas nem permite operações Oracle ou SQL arbitrário.
