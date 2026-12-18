# NewSiacDbManager

Aplicativo desktop Windows para reconstruir gradualmente o SIAC DBManager com
Rust, Tauri 2, React e TypeScript.

Esta entrega estabelece o shell desktop, as camadas Rust, o diagnóstico local, a
conexão Oracle, conexões salvas protegidas por DPAPI e o módulo de usuários Oracle.
SQLite guarda dados locais e a senha das conexões somente como blob cifrado pelo
Windows. A exclusão de usuário é a única operação Oracle destrutiva implementada
e exige confirmação, validação e auditoria local.

## Requisitos

- Windows 10/11 x64 e Microsoft Edge WebView2 Runtime
- Node.js 24 e npm
- Rust 1.94+ com alvo `x86_64-pc-windows-msvc`
- MSVC x64/x86 e Windows SDK instalados pelo Visual Studio Installer
- Oracle Client/Instant Client 19c+ disponível no `PATH` para conexão OCI/ODPI-C
  e timeouts Easy Connect; o runtime Oracle não é empacotado no instalador NSIS

Consulte [docs/development.md](docs/development.md) para instalação e comandos.

## Desenvolvimento

```powershell
npm ci
npm run tauri:dev
```

O comando `npm run dev` inicia apenas o servidor Vite local para desenvolvimento
da apresentação. O produto é distribuído como aplicativo Windows por Tauri, não
como site hospedado.

## Verificações

```powershell
npm run typecheck
npm run lint
npm run test:run
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
```

Para criar o instalador NSIS, execute `npm run tauri:build`.

## Escopo funcional atual

- Navegação entre Visão geral, Agenda, Movimento (Financeiro e Movimentação),
  Conexão Oracle (com submenu Usuários Oracle), Diagnóstico técnico e Aparência.
- Agenda: rota própria com página inicial em estado vazio, aguardando a
  definição dos compromissos e rotinas que serão cadastrados.
- A Home mostra o estado da sessão e uma grade read-only de empresas Oracle
  (cadastros, funcionários, financeiro, produtos e estoque). Uma empresa pode
  ser selecionada na grade; o contexto fica somente em memória e é limpo ao
  conectar/desconectar.
- **Movimento / Financeiro** concentra as funções legadas do Financeiro Siac:
  configuração (tipo, status, período), Processar, Excluir Títulos, Alterar
  Títulos (pedido/nosso número/documento) e Excluir Créditos, com grade
  legada (`COMPL`, `ROWID`), confirmação, transação e auditoria.
- **Movimento / Movimentação** analisa as tabelas do schema conectado,
  separa protegidas/deletáveis e limpa somente as deletáveis selecionadas,
  sem `TRUNCATE`. O layout segue o legado em duas listas lado a lado
  (protegidas | deletáveis ordenadas por linhas, maior primeiro): duplo
  clique move a tabela entre os lados — protegida movida para deletáveis
  fica amarela e no topo (personalizada sai da lista; reservada fica
  suspensa só nesta sessão e volta à proteção integral ao reconectar),
  deletável movida para protegidas fica azul. O botão **Add Lista
  Protegida** adiciona tabelas protegidas personalizadas válidas só na
  sessão; reservadas só podem ser limpas quando suspensas nesta sessão.
- **Empresas / Troca Empresa**: altera o CNPJ da empresa selecionada em todas
  as referências (`EMPRESA_ID`, `SIAC_EMPRESA_ID`, `EMPRESA_ALTERACAO`,
  `EMPRESA_USO`),
  com prévia das tabelas/colunas, bloqueio se o CNPJ de destino já existir
  e execução transacional com binds.
- **Empresas / Deleta Empresa**: transfere cadastros/funcionários da empresa
  selecionada para outra (com desativação opcional) e exclui a empresa em
  transação única. `CADASTROS` e `FUNCIONARIOS` são preservados (transfira
  antes, se necessário); se a empresa for a padrão, `EMPRESA_PADRAO` é
  reassumida por outra empresa na mesma transação — sem substituta, a
  exclusão é bloqueada na prévia.
- Aparência: 44 temas (SIAC + presets do tweakcn), modo claro/escuro e fonte
  configurável, com preferências persistidas localmente.
- Comunicação React/Rust implementada por `get_diagnostics` e pelo evento
  `system:backend-ready`.
- SQLite inicializado exclusivamente pela Infrastructure Rust, com migrations
  para diagnóstico e conexões Oracle salvas protegidas por DPAPI.
- Conexão Oracle via Rust informando somente o IPv4 do servidor; porta `1521` e
  serviço `ORCL` ficam fixos no backend. O schema atual da sessão
  (`CURRENT_SCHEMA`) é consultado uma vez ao conectar e exibido na Home, em
  Conexão Oracle e no Backup e Restauração; ao desconectar, é limpo. Prévia
  read-only limitada a 50 produtos.
- A Home executa `SELECT`s fixos somente leitura para o resumo das empresas.
  A prévia financeira limitada fica em **Movimento / Financeiro**.
  Preservação cadastral e demais fluxos legados seguem planejados.
- Usuários Oracle: grade de usuários ordenável pelos cabeçalhos das colunas
  de dados (usuário, datas, dias sem login, tamanho e sessões), com filtro
  `DEFAULT_TABLESPACE = 'DADOS'` e exclusão via `DROP USER ... CASCADE`
  protegida por dois modais. Com sessões
  ativas, o backend pode encerrá-las com `DISCONNECT SESSION IMMEDIATE` antes do
  drop, nunca encerrando a sessão usada pelo aplicativo.
- Ícone de olho expande, por usuário, os detalhes read-only das sessões:
  SID, serial, usuário, status, OS user, máquina, terminal, programa, módulo e
  horário de login. Cada sessão tem a ação “Remover” na coluna KILL, com
  confirmação, revalidação de SID/serial/usuário no backend e auditoria.
- O submenu **Usuários Oracle** mantém a tela atual de usuários e sessões, incluindo
  KILL de sessão com confirmação. O submenu irmão **Informações Oracle** oferece
  abas somente de leitura para instância (banner completo, nome global,
  inicialização e dias online), parâmetros com validação visual por ícone (verde para válido, vermelho para divergente),
  resumo de tablespaces e arquivos de dados. As quatro consultas são
  pré-carregadas após conexão Oracle direta ou salva. O botão mestre no hero
  força a atualização das quatro abas; cada aba
  também permite atualização manual e trata falhas de forma independente. Em
  falhas do driver, a interface exibe o código e a mensagem Oracle sanitizados,
  sem SQL, valores bindados ou credenciais. O pool de uma conexão aguarda sua
  liberação para evitar falhas entre consultas concorrentes. O submenu irmão
  **Objetos do banco** lista triggers e constraints do schema conectado com
  status e permite ativar/desativar em lote, com o diagnóstico Oracle
  original reportado por objeto em caso de falha.
- Conexões salvas: o usuário escolhe quando salvar; a senha fica protegida pelo
  DPAPI do perfil Windows. Selecionar “Conectar como…” tenta a conexão no backend;
  a senha descriptografada nunca é devolvida à interface.
- Outros fluxos de escrita, DDL e workflows de negócio do legado seguem fora do
  escopo.

Veja [docs/architecture.md](docs/architecture.md) e
[docs/security.md](docs/security.md). O mapa do legado e a avaliação de stack
estão em [docs/legacy-migration-assessment.md](docs/legacy-migration-assessment.md).

## Gestão do desenvolvimento (GitHub)

O desenvolvimento segue o fluxo Issue → branch por tipo → implementação no
escopo aprovado → validação → Pull Request, conforme as seções 7 a 10 do
[AGENTS.md](AGENTS.md). Os templates de Issue/PR e o workflow de CI ficam em
`.github/` na raiz deste repositório (`C:\SiacDBManager\NewSiacDbManager\.github`),
único local reconhecido pelo GitHub, e estão descritos em
[docs/github-management.md](docs/github-management.md). Commits, merge em
branch principal e fechamento de Issues somente com autorização explícita.
