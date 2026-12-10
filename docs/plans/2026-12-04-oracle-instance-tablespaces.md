# Informações Oracle: instância, parâmetros e tablespaces

**Status:** implementado; validação de integração Oracle pendente  
**Escopo de código:** `NewSiacDbManager`

## Objetivo

Completar o produto com as informações somente de leitura do fluxo legado que
ainda não existem no aplicativo novo: banner da versão Oracle, nome global,
horário de inicialização e dias online, parâmetros, resumo de tablespaces e
arquivos físicos dos tablespaces.

## Entendimento aprovado

- Usuários Oracle e exclusão protegida já existem; não serão refeitos.
- A tela atual **DBA Oracle > Usuários Oracle** permanece diretamente acessível
  e sem mudanças de layout ou comportamento, incluindo a ação KILL de sessão com
  confirmação, implementada por outro agente.
- As novas consultas ficam em um submenu irmão **Informações Oracle**, sob
  **Conexão Oracle**; não serão inseridas na tela atual de usuários.
- `AtualizarEmpresaStatus` não é acionado pelo botão legado (a chamada está
  comentada) e não será incluído.
- “Desativa Objetos” é uma ação DDL separada e não será incluída.
- O código legado do projeto antigo é a referência de comportamento e de campos.

## Desenho

### Interface

Criar um submenu **Informações Oracle** ao lado de **DBA Oracle** e uma página
própria `OracleInfoPage` com estas abas:

1. **Instância** — banner completo da versão, nome global, horário de início e
   dias online.
2. **Parâmetros Oracle** — parâmetro e valor, ordenados pelo nome.
3. **Tablespaces** — tabela de espaço total, usado, livre e percentuais.
4. **Arquivos de dados** — tabela de tablespace, caminho físico, tamanho em GB,
   status online e autoextend.

A composição será compacta e seguirá os componentes, tokens e tema selecionado
do aplicativo, incluindo `DataGrid`. A tela **DBA Oracle** continuará apontando
diretamente para `DbaUsersPage`. Cada aba de `OracleInfoPage` terá estado de
carregamento, vazio, erro e botão **Atualizar**. Após conexão Oracle direta ou
salva, as quatro consultas serão pré-carregadas em segundo plano; as abas
apresentarão os resultados armazenados. Se uma aba ainda não foi carregada, ela
consulta ao ser aberta. Atualizar força nova leitura; não haverá polling.

### Backend e contratos

Criar consultas Tauri independentes para Instância, Parâmetros, Tablespaces e
Arquivos de dados. Todas usarão SQL fixo de leitura no backend Rust, DTOs tipados
e a sessão Oracle já existente. A interface não enviará SQL. Cada consulta terá
tratamento de erro próprio: falta de permissão em uma aba não ocultará os dados
das demais.

O fluxo de Instância consultará `V$VERSION` usando `BANNER_FULL` com fallback
para `BANNER`, `GLOBAL_NAME` e `V$INSTANCE.STARTUP_TIME`. O identificador será
rotulado **Nome global**, não “SID”. O tempo online será calculado em dias a
partir da data de inicialização.

Parâmetros serão consultados pelas mesmas fontes do legado:
`V$PARAMETER`, `GV$DATABASE`, `DBA_DIRECTORIES`, `ALL_DIRECTORIES`,
`NLS_DATABASE_PARAMETERS` e `V$DATABASE`. Os resultados serão ordenados pelo
nome do parâmetro. A validação visual replica o `ListViewCustomDrawItem`:

| Parâmetro | Valor azul (válido) |
|---|---|
| `NLS_CHARACTERSET` | `WE8ISO8859P15` ou `WE8ISO8859P1` |
| `NLS_DATE_LANGUAGE` | `AMERICAN` |
| `NLS_NCHAR_CHARACTERSET` | `UTF8` |
| `NLS_NUMERIC_CHARACTERS` | `.,` |
| `NLS_LANGUAGE` | `AMERICAN` |
| `NLS_TERRITORY` | `AMERICA` |
| `NLS_RDBMS_VERSION` | começa com `19.` |
| `OPTIMIZER_MODE` | `ALL_ROWS` |
| `LOG_MODE` | `NOARCHIVELOG` |
| `FILESYSTEMIO_OPTIONS` | `SETALL` |
| `DISK_ASYNCH_IO` | `TRUE` |

Parâmetros dessa lista com valor divergente ficam em vermelho/negrito; os demais
usam zebra neutra. Comparação ignora caixa e espaços nas extremidades. A tabela
usa tipografia menor e padding vertical reduzido para manter a lista compacta.

O resumo de tablespaces agregará `DBA_DATA_FILES` e `DBA_FREE_SPACE`. A junção
deve preservar tablespaces sem espaço livre e apresentar `0` como espaço livre.
Arquivos de dados virão de `DBA_DATA_FILES`, sem filtro ou limite de linhas,
ordenados por tablespace, como no legado.

As consultas terão timeout de 30 segundos, alinhado ao timeout já usado pelo
adapter DBA. Não serão criadas permissões Oracle automaticamente; quando uma
view não puder ser consultada, a aba correspondente exibirá uma mensagem segura.

## Decisões

| Decisão | Alternativa considerada | Motivo |
|---|---|---|
| Criar submenu irmão `Informações Oracle` | Adicionar as abas à página `DBA Oracle` | Preserva a tela atual de usuários e a ação KILL implementada por outro agente. |
| Manter `DbaUsersPage` diretamente na rota atual | Montá-la dentro de outra página | Evita alterar sua composição e seus fluxos. |
| Pré-carregar as quatro consultas em conexão direta ou salva | Buscar somente ao abrir cada aba | Deixa as informações prontas sem exigir clique em Atualizar ou navegação por cada aba. |
| Manter o design compacto e temático atual | Clonar fielmente o visual Delphi | Preserva temas, tokens e componentes do produto novo. |
| Banner completo de `V$VERSION` e rótulo “Nome global” | Reutilizar apenas a versão curta do driver ou chamar o nome global de SID | Aproxima o conteúdo do legado e corrige o rótulo usado pela consulta antiga. |
| Replicar a validação de parâmetros por nome/valor e cores | Colorir todas as linhas ou validar tudo | Só os onze parâmetros críticos do legado recebem azul/vermelho. |
| Tabela de parâmetros compacta | Usar o padding padrão de todos os `DataGrid` | Facilita percorrer uma lista longa sem tornar as linhas pesadas. |
| Exibir tablespace sem espaço livre como `0` | Reproduzir o `INNER JOIN` legado | Evita omitir tablespaces sem linha correspondente em `DBA_FREE_SPACE`. |
| Atualizar ao selecionar e manualmente | Polling automático | Evita carga Oracle recorrente sem ação do usuário. |
| Erros isolados por aba | Falhar toda a página | Permissões diferentes não devem bloquear dados independentes. |
| Sem limite na lista de arquivos | Limite/paginação nesta entrega | Reproduz o resultado integral do legado; assume volume moderado. |
| Somente consultas fixas e somente leitura | DDL, atualização de status ou SQL vindo da UI | Mantém o escopo aprovado e o limite de segurança da arquitetura. |

## Rastreabilidade do legado

- Versão e nome global: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:515-527`.
- Inicialização e dias online: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:529-543`.
- Parâmetros Oracle: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:227-392`;
  botão legado em `C:\SiacDBManager\Fontes\uViewMain.pas:2176`.
- Cores/regras dos parâmetros: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:106-223`.
- Resumo de tablespaces: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:581-604`.
- Arquivos físicos: `C:\SiacDBManager\Fontes\Classe.DBA.Oracle.pas:566-578`.
- Atualização de status comentada: `C:\SiacDBManager\Fontes\uViewMain.pas:1466-1467`.
- Ação DDL separada: `C:\SiacDBManager\Fontes\uViewMain.pas:1358-1435`.
- No app novo, o backend já compartilha a sessão Oracle entre os serviços em
  `src-tauri/src/lib.rs:307-320`; o adapter aplica timeout DBA em
  `src-tauri/src/infrastructure/oracle.rs:402-406`.
- Regras de `DataGrid` e temas: `docs/design-system.md:11-24,156-174`.

## Validação executada

- Testes Rust para SQL fixo (incluindo os parâmetros legados), mapeamento de
  DTOs, dias online e tablespace com espaço livre zero.
- Testes React para as quatro abas, carregamento automático após conexão direta
  ou salva, cache, vazio, erro por seção e atualização manual.
- 25 casos de teste da validação visual dos parâmetros, cobrindo valores aceitos,
  divergências e comparação sem distinção de caixa/espaços externos.
- Testes de integração da navegação e confirmação de que a aba Usuários continua
  funcional sem alteração do fluxo de sessões.
- `npm run test:run`: 15 arquivos e 120 testes passaram.
- `npm run typecheck`, `npm run lint` e `npm run build`: passaram.
- `cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features -j 1`:
  59 testes passaram; uma integração existente que exige Oracle de teste
  permaneceu ignorada.
- `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`: passou.
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features
  --target-dir C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-info-clippy
  -- -D warnings`: passou.
- `npm run tauri:app`: aplicativo Windows compilado com `--no-bundle`.
- Não foi feita conexão a um Oracle real. Permissões nas views, banner retornado,
  dias online e volume de arquivos ainda precisam ser conferidos em Oracle de
  teste.

## Risco de integração

`DBA Oracle` continua apontando diretamente para `DbaUsersPage`; a nova página
`OracleInfoPage` e seus comandos são separados. Não alterar a lógica nem o layout
da tela de usuários/KILL durante futuras mudanças das consultas Oracle.
