# Design System de E-mails SIAC

Padrão visual e técnico para **todos os e-mails transacionais** do
NewSiacDbManager (confirmação/recuperação de senha da Agenda e futuros
avisos/logs por e-mail). Evolui o layout do legado
(`Fontes/Classe.EmailLogs.pas`) para uma linguagem atual, mantendo a
identidade SIAC: cabeçalho azul-marinho/teal, marca no rodapé e copyright.

- Referência do tema do app: [`docs/design-system.md`](design-system.md)
- Implementação atual: `src-tauri/src/application/agenda_email.rs`
  (templates) + `src-tauri/src/infrastructure/agenda_email.rs` (envio)

## Princípios

1. **E-mail é artefato fixo da marca.** Não acompanha o tema claro/escuro
   nem a fonte escolhidos no app — usa sempre os tokens abaixo.
2. **HTML único, sem multipart.** A mensagem sai como `text/html`
   (um único corpo). Multipart alternativo montado com header conflitante
   já vazou a estrutura MIME crua no Gmail — não reintroduzir. O texto
   puro (`text_body`) continua montado para registro/teste, mas o envio
   é a parte HTML.
3. **Layout em tabelas + estilos inline.** Clientes como o Outlook desktop
   ignoram classes e sofrem com flex/grid. Toda regra visual essencial vai
   inline (`style="..."`); o bloco `<style>` guarda só reset e ajustes
   responsivos com `!important`.
4. **Sem scripts, sem imagens externas, sem fontes web.** Nada de
   JavaScript, CSS externo, `@import` ou imagens remotas (bloqueadas por
   padrão): só HTML, tabelas e a pilha de fontes do sistema.
5. **Degradação graciosa.** Onde o cliente não suporta gradiente, raio ou
   sombra (Outlook desktop), vale o fallback sólido e os cantos retos —
   o conteúdo nunca depende desses efeitos.
6. **Dados do usuário sempre escapados.** Senha, nome ou qualquer valor
   dinâmico passa por `escape_html` antes de entrar no HTML.

## Tokens

Derivados dos tokens do tema SIAC do app (`docs/design-system.md`),
fixados como constantes `EMAIL_*` em `agenda_email.rs`:

| Token (e-mail) | Hex | Origem (tema SIAC) | Uso |
|---|---|---|---|
| `EMAIL_BG` | `#f3f6f8` | `--background` | Fundo externo |
| `EMAIL_CARD` | `#ffffff` | `--card` | Cartão do e-mail |
| `EMAIL_FG` | `#24303d` | `--foreground` / sidebar | Texto principal |
| `EMAIL_MUTED_FG` | `#5f6a76` | `--muted-foreground` | Texto secundário/rodapé |
| `EMAIL_PRIMARY` | `#006679` | `--primary` | Ações, títulos de seção, links |
| `EMAIL_HEADER_START` | `#24303d` | `--sidebar` | Início do gradiente do cabeçalho |
| `EMAIL_ACCENT` | `#8be8cf` | `--accent` | Pílula da marca, faixa sob o cabeçalho |
| `EMAIL_SECONDARY` | `#dee9f3` | `--secondary` | Fundo da caixa de senha |
| `EMAIL_MUTED` | `#f7f9fa` | `--muted` | Fundo do rodapé |
| `EMAIL_BORDER` | `#cad2d9` | `--border` | Bordas de destaque |
| `EMAIL_BORDER_SOFT` | `#e3e9ee` | derivado de `--border` | Borda do cartão e divisores |
| `EMAIL_WARNING` (+ `_BG`/`_BORDER`) | `#b45309` / `#fdf3e3` / `#eed9b8` | `--warning` | Caixa "Importante" |

Gradiente do cabeçalho (sempre com `bgcolor`/cor sólida de fallback):

```css
background-color:#24303d;
background:linear-gradient(135deg,#24303d 0%,#006679 100%);
```

### Tipografia

| Uso | Valor |
|---|---|
| Família | `'Segoe UI', Roboto, Helvetica, Arial, sans-serif` (pilha do sistema) |
| Título do cabeçalho (`h1`) | 26 px, peso 700, branco, altura 1.25 |
| Abertura | 15 px, altura 1.65, `--foreground` |
| Título de seção (`h2`) | 13 px, peso 700, caixa-alta, espaçamento 1.4 px, `--primary` |
| Texto corrido | 14 px, altura 1.55 |
| Valor da senha | Consolas/`Courier New` mono, 24 px, peso 700, espaçamento 2 px |
| Rodapé | 12 px, `--muted-foreground` |

### Espaçamento e forma

- Cartão: 600 px (`max-width:600px`; 100% no mobile), raio **16 px**.
- Cabeçalho: padding 38/40/34 px; corpo: 34/40/12 px; rodapé: 24/40/30 px.
- Caixas internas (senha, aviso): raio **12 px**, borda esquerda de 4 px.
- Ritmo vertical: 4/8/12/16/24/30/34 px — títulos de seção com 30 px acima.
- Mobile (≤ 620 px, via `<style>`): padding lateral cai para 24 px, título
  para 23 px e a senha para 20 px.

## Componentes

Funções em `agenda_email.rs` — montar um e-mail novo é compor estas peças:

| Componente | Função | Papel |
|---|---|---|
| Casca | `html_shell(title, preheader, heading, subtitle, body)` | Cartão, cabeçalho em gradiente com pílula `SIAC SISTEMAS`, faixa accent, rodapé com copyright `(62) 4005-8550` |
| Preheader | (dentro da casca) | Texto oculto (`mso-hide:all`) exibido ao lado do assunto na lista |
| Abertura | `intro_paragraph(html)` | Primeiro parágrafo |
| Título de seção | `section_title(text)` | Rótulo maiúsculo primário |
| Caixa de senha | `password_box(password)` | Valor em mono sobre `--secondary`; escapa a senha |
| Passos | `steps_block(&[html])` | Lista numerada com círculo primário |
| Aviso | `notice_block(text)` | Caixa âmbar "Importante" (segurança) |
| Rodapé | (dentro da casca) | Mensagem automática + © ano dinâmico + site/telefone |

Cabeçalho: pílula da marca (accent sobre fundo translúcido), `h1` curto e
orientado à tarefa (“Recuperação de senha da Agenda”) e subtítulo com o
contexto (“NewSiacDbManager · módulo Agenda”) — sem emojis no título.

## Regras por e-mail

- **Assunto:** claro, com o benefício (“Recuperação da sua senha da Agenda
  — SIAC Sistemas”); sem caixa-alta nem pontos de exclamação.
- **Preheader:** uma frase curta que complementa o assunto (visível só na
  lista de mensagens).
- **Conteúdo:** abertura → seção principal → passos numerados → aviso.
  Uma ideia por e-mail; frases curtas; **negrito** só no que é ação/valor.
- **Texto puro:** manter `text_body` equivalente (mesma informação, sem
  HTML) ao criar/alterar um template.
- **Rodapé:** sempre o da casca, com o ano dinâmico (`current_year()`).

## Compatibilidade

Testar mentalmente (e, quando possível, na prática) nestes cortes:

- **Gmail (web/app):** destino principal — gradientes, raios e `<style>`
  funcionam; `border-collapse:separate` no cartão é o que segura o raio.
- **Outlook desktop (Word):** cai para fundo sólido e cantos retos;
  tabelas e estilos inline mantêm o layout legível.
- **Apple Mail/iOS:** suporta o padrão; `color-scheme: light` evita a
  inversão forçada em modo escuro — os fundos são explícitos por célula.
- **Mobile ≤ 620 px:** aplica a media query da casca (padding/título).

## Como criar um novo e-mail

1. Reutilize `html_shell` e os componentes existentes; só crie função nova
   (`xxx_box`, `xxx_block`) se o elemento for realmente novo — e então
   documente-a na tabela acima.
2. Use apenas tokens `EMAIL_*` (adicione a constante se faltar um valor,
   derivando do tema SIAC e registrando na tabela de tokens).
3. Escape todo dado dinâmico com `escape_html`.
4. Monte o `text_body` equivalente e um assunto/preheader no padrão.
5. Adicione/atualize testes em `agenda_email.rs` (branding, copyright,
   escape, presença dos tokens centrais) e confira o teste de MIME em
   `infrastructure/agenda_email.rs` (HTML único, sem vazamento).
6. Valide: `cargo test --manifest-path src-tauri/Cargo.toml --lib agenda`,
   `cargo clippy --lib` e envio real para conferir Spam×Inbox e o layout.
