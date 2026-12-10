# Design System SIAC

## Origem

- A paleta e a tipografia do tema **SIAC** vieram do projeto de referência
  `faturamento-mensal` (`siac.css` e `fluxo.css`).
- Os demais estilos são os presets embutidos do editor
  [tweakcn](https://tweakcn.com/editor/theme): 42 temas + o tema **Shadcn
  Default**, incluindo **Supabase**.

## Temas disponíveis

O seletor fica na página **Aparência** e permite:

- escolher entre o tema SIAC (padrão), o Shadcn Default e os 42 presets do
  tweakcn;
- alternar entre modo **claro** e **escuro**;
- filtrar os temas por nome;
- trocar a fonte da interface.

O cabeçalho também tem um botão rápido de tema claro/escuro.

Cada tema define os tokens de cor, raio, sombras e espaçamento de letra. O tema
SIAC continua sendo o padrão do produto.

## Raios e formas

Os raios dos controles são centralizados em `src/styles/index.css` e derivados
do token `--radius` do tema. Assim, campos e botões ficam mais arredondados sem
deixar de acompanhar o estilo selecionado.

| Token | Uso | Mínimo |
|---|---|---:|
| `--radius-control` | Botões, campos, alternadores e controles compactos | 12 px |
| `--radius-surface` | Cartões, painéis, diálogos e estados vazios | 14 px |
| `--radius-toast` | Notificações toast | 20 px |

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/styles/index.css` | Tokens base do SIAC, fontes, mapeamentos do Tailwind e estilos gerais |
| `src/styles/themes.css` | Blocos `html[data-theme="..."]` e `.dark` de todos os temas, além das variáveis de prévia |
| `src/features/appearance/themes.ts` | Metadados dos temas: id, nome, fonte e cor de fundo |
| `src/features/appearance/theme-preferences.ts` | Leitura, aplicação e persistência do tema |
| `scripts/generate-tweakcn-themes.mjs` | Gerador dos dois arquivos acima a partir do tweakcn |
| `docs/email-design-system.md` | Padrão visual dos e-mails transacionais (tokens derivados desta paleta, componentes e regras de compatibilidade) |

## Como o tema é aplicado

O `<html>` recebe:

```html
<html data-theme="siac" class="dark">
```

- `data-theme` escolhe o bloco de tokens do tema.
- `dark` escolhe a variante escura.
- `initializeThemePreference()` aplica a preferência antes do React renderizar.

Preferências persistidas em `localStorage`:

| Chave | Conteúdo |
|---|---|
| `new-siac-db-manager.theme` | Id do tema |
| `new-siac-db-manager.theme-mode` | `light` ou `dark` |
| `new-siac-db-manager.app-font` | Fonte escolhida |

## Paleta padrão SIAC

| Token | Hex | Uso |
|---|---|---|
| `--background` | `#f3f6f8` | Fundo geral |
| `--foreground` | `#24303d` | Texto principal |
| `--card` | `#ffffff` | Superfícies e cartões |
| `--primary` | `#006779` | Ações principais e links |
| `--secondary` | `#dee9f3` | Seleção e ícones de apoio |
| `--muted` | `#f7f9fa` | Faixas alternadas e hover |
| `--muted-foreground` | `#5f6a76` | Texto secundário |
| `--accent` | `#8be8cf` | Destaques e indicadores |
| `--accent-foreground` | `#14383d` | Texto sobre destaque |
| `--destructive` | `#ad3333` | Erros |
| `--border` | `#cad2d9` | Bordas e divisores |
| `--input` | `#79828a` | Contorno de campos |
| `--sidebar` | `#24303d` | Sidebar |
| `--sidebar-primary` | `#8be8cf` | Destaque na sidebar |
| `--sidebar-accent` | `#334553` | Hover e item ativo |

Tokens semânticos globais (definidos em `src/styles/index.css`, independentes
do tema): `--warning` (`#b45309` claro / `#fbbf24` escuro) e `--success`
(`#047857` claro / `#34d399` escuro), expostos como `text-warning`,
`bg-warning/10`, `text-success` etc. Use-os para estados de aviso/sucesso em
vez de paletas fixas do Tailwind. Utilitários `font-mono` usam
`--theme-font-mono` do tema ativo.

Os demais temas estão em `src/styles/themes.css`.

A sidebar usa fundo translúcido derivado de `--sidebar` (`.app-sidebar` em
`src/styles/index.css`, com `backdrop-filter: blur`) e leve brilho superior em
`--sidebar-primary`, sem paleta fixa — qualquer tema mantém o efeito. Os itens
de navegação (`.sidebar-nav-item`) têm uma faixa de luz que varre o item no
hover/foco, glow suave com `--sidebar-primary`/`--sidebar-ring` e leve
deslocamento do ícone; com `prefers-reduced-motion`, a animação é desligada.

## Tipografia

A fonte padrão é `Segoe UI`, definida por `--font-app: var(--font-segoe-ui)`.
As opções são:

- Segoe UI (padrão)
- DM Sans
- DM Mono
- Georgia
- Verdana
- **Fonte do tema**: usa `--theme-font-sans` do tema selecionado

Fontes empacotadas no aplicativo: **DM Sans**, **Inter**, **Outfit** e
**DM Mono**. Segoe UI, Georgia e Verdana são fontes do sistema. Temas que usam
outras famílias dependem de a fonte estar instalada na máquina; caso contrário,
usam o fallback definido pelo próprio tema.

## E-mails transacionais

Os e-mails enviados pelo app (senha da Agenda etc.) seguem o
[`docs/email-design-system.md`](email-design-system.md): tokens fixos
derivados desta paleta SIAC — não acompanham o tema/fonte escolhidos na
interface, pois a caixa de entrada do destinatário é outro contexto.

## Alterar o padrão do projeto

### Fonte padrão

Altere uma única linha em `src/styles/index.css`:

```css
:root {
  --font-app: var(--font-segoe-ui);
}
```

O seletor da página Aparência continua funcionando e sobrescreve a preferência
em tempo de execução.

### Tema padrão

O padrão é `siac`. Para trocar, ajuste `DEFAULT_THEME_ID` no gerador
`scripts/generate-tweakcn-themes.mjs` e execute:

```powershell
node scripts/generate-tweakcn-themes.mjs
```

## Atualizar os temas do tweakcn

```powershell
node scripts/generate-tweakcn-themes.mjs
```

O script busca os presets embutidos no editor do tweakcn, preserva o SIAC e o
Shadcn Default e regenera `themes.ts` e `themes.css`. Se o tweakcn publicar um
novo bundle, atualize `KNOWN_CHUNK_URL` no início do script.

## Adicionar uma fonte

1. Declare `--font-minha-fonte` em `:root`.
2. Adicione `html[data-app-font="minha-fonte"] { --font-app: var(--font-minha-fonte); }`.
3. Adicione `[data-font-preview="minha-fonte"] { font-family: var(--font-minha-fonte); }`.
4. Registre a opção em `src/features/appearance/fonts.ts`.

## Adicionar ou ajustar um tema manualmente

1. Inclua o tema no gerador ou edite o bloco correspondente em
   `src/styles/themes.css`.
2. Atualize os metadados em `src/features/appearance/themes.ts`.
3. Garanta as variáveis de prévia `[data-theme-preview="..."]` e
   `.dark [data-theme-preview="..."]`.

## Tabelas e DataGrid

Novas tabelas e tabelas existentes devem usar o componente local
`src/components/ui/data-grid.tsx`. O DataGrid padroniza o layout sem criar uma
aparência independente do tema escolhido:

- Use `<DataGrid aria-label="..." className="min-w-[...]">` e mantenha
  `<thead>`, `<tbody>`, `<th>` e `<td>` semânticos.
- O contêiner oferece moldura com `--border` e `--radius-surface`, rolagem
  horizontal acessível pelo teclado, barra de rolagem baseada em `--muted` e
  `--border`, e espaçamento comum entre células.
- Cabeçalhos e divisórias usam os tokens `--muted` e `--border`; textos herdam a
  fonte e as cores do tema ativo. Não defina paletas, fundos escuros ou fontes
  específicas para tabelas.
- Declare `scope="col"` nos cabeçalhos. Alinhe números e ações à direita; deixe
  as células textuais alinhadas à esquerda.
- Na tabela de sessões DBA, não renderize `MACHINE`; em telas estreitas oculte
  `MODULE`, `TERMINAL`, `OSUSER` e `PROGRAM`, nessa ordem.
- Mantenha carregamento, vazio, erro, busca e ações no componente de página.
  Seleção, paginação, ordenação e busca só devem ser adicionadas quando forem
  requisitos explícitos do recurso.

## Filas e timelines

- Listas de progresso com rolagem devem usar `timeline-scrollbar`, com cores de
  `--muted` e `--border`.
- Durante a execução, mantenha a etapa ativa centralizada até mais de 50% das
  etapas concluídas; depois, acompanhe o fim da fila. Respeite movimento reduzido.
