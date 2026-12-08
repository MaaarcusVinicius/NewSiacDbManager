# Direção visual — NewSiacDbManager

## Tese

**Bancada editorial de operações locais:** uma interface de administração técnica com hierarquia calma, sinais de estado claros e sem aparência de dashboard SaaS genérico.

## DFII

| Dimensão | Nota | Justificativa |
|---|---:|---|
| Impacto estético | 4/5 | Contraste entre navegação verde-floresta e área de trabalho mineral clara. |
| Adequação ao contexto | 5/5 | A densidade e a linguagem visual remetem a uma ferramenta administrativa desktop. |
| Viabilidade | 5/5 | CSS, Tailwind e componentes locais do shadcn/ui. |
| Segurança de desempenho | 5/5 | Sem 3D, animações contínuas ou recursos remotos. |
| Risco de consistência | 4/5 | A navegação escura e a área clara exigem tokens aplicados de forma disciplinada. |

**DFII: 15** (`4 + 5 + 5 + 5 - 4`).

## Sistema visual

- **Tipografia:** DM Sans Variable para interface; DM Mono para rótulos e metadados técnicos.
- **Paleta:** verde-floresta, branco mineral, cinzas esverdeados e lima para sinais positivos.
- **Composição:** trilho lateral escuro, área de trabalho espaçosa e painéis com contornos finos.
- **Movimento:** restrito a estados de interação e ao indicador de atualização; sem animação decorativa.
- **Acessibilidade:** navegação por botões semânticos, foco visível, mensagens com `role` apropriado e respeito ao fluxo de leitura.

## Âncora de diferenciação

Sem o logotipo, o aplicativo ainda é reconhecível pelo trilho verde escuro com grade de calibração, rótulos monoespaçados e sinais de estado em lima.

## Limite funcional

A tela inicial explica a fundação e conduz ao diagnóstico. Não apresenta métricas inventadas nem permite operações Oracle ou SQL arbitrário.
