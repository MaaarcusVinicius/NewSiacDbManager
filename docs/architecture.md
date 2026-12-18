# Arquitetura

> **Estado em 11/12/2026:** conexão Oracle, conexões salvas DPAPI, prévia de
> produtos, consultas DBA read-only de instância/tablespaces/arquivos e módulo
> DBA com consulta, criação e exclusão protegida de usuários foram implementados.
> As operações legadas de empresa (FUNC 000004–000007) também foram
> implementadas: trocar CNPJ, excluir empresa (com transferência prévia de
> cadastros/funcionários e handover da empresa padrão na mesma transação) e
> ativar/desativar triggers e constraints do schema conectado — ver
> `application/company_operations.rs` e `features/company/`.
> O menu **Movimento** reúne **Financeiro** (consulta legada completa dos
> títulos, com exclusão/alteração em lote e créditos) e **Movimentação**
> (análise/limpeza de tabelas do schema conectado).
> Consultas e DDL são fixos no Rust; criação e exclusão validam identificadores,
> exigem confirmação e registram auditoria. O **módulo Agenda** (clientes,
> profissionais e compromissos no SQLite local, com senha única do módulo) foi
> implementado a partir da engenharia reversa em `NewAgenda/` — ver a seção
> "Módulo Agenda (SQLite local)" abaixo. Outros fluxos de escrita seguem fora
> do escopo.

## Objetivo e limite da primeira entrega

NewSiacDbManager é um aplicativo desktop Windows local. React não é servido
como produto web; Tauri incorpora os arquivos de apresentação e liga a interface
ao núcleo Rust por IPC.

A fundação contém navegação, diagnóstico, SQLite local com credenciais salvas
cifradas por DPAPI, conexão Oracle, prévia de produtos e um módulo DBA. O módulo
DBA lê usuários/sessões e informações de instância, tablespaces e arquivos de
dados. Implementa `CREATE USER` com o template fixo embutido no executável e
`DROP USER ... CASCADE` como operações de escrita protegidas por controles. A
Home consulta e exibe um resumo somente leitura das empresas Oracle. Os
títulos financeiros ficam em **Movimento / Financeiro** e as operações de
manutenção da empresa selecionada em **Empresas** (Troca Empresa / Deleta
Empresa, com transferência de cadastros/funcionários). A **Deleta Empresa** não
exibe mais a prévia de impacto: a tela consulta automaticamente
`validate_company_deletion`, que executa as contagens fixas e bindadas de
`FUNCIONARIOS` e `CADASTROS` por `EMPRESA_ID` e verifica a empresa padrão. Se
houver funcionários ou cadastros vinculados, o botão **Deletar empresa**
permanece desabilitado com o aviso para transferi-los antes; o backend revalida
essas contagens em `delete_company` e recusa a exclusão com
`COMPANY_OPS_COMPANY_HAS_DEPENDENTS`. A confirmação da **Troca
Empresa** usa diálogo dedicado com os CNPJs de origem e destino em cartões
contrastantes (origem neutra/"sai", destino em `success`/"entra", aviso de
irreversibilidade em `warning`) e ilustração SVG minimalista (novo CNPJ
entrando nos livros, antigo indo para a lixeira), com movimento desativado em
`prefers-reduced-motion`. Durante a execução da troca de CNPJ e da exclusão de
empresa, um diálogo de progresso substitui a confirmação e acompanha as etapas,
a tabela/coluna atual e a contagem real de colunas e tabelas processadas. A
exclusão de empresa exibe uma ilustração SVG base no diálogo de progresso (cartão
da empresa saindo do banco para a lixeira, estática em `prefers-reduced-motion`).
Na troca de CNPJ, ao concluir, o diálogo permanece aberto com progresso 100%,
resumo dos registros/tabelas afetados e selo de confirmação animado no SVG, até
o usuário clicar em **Fechar**. Na exclusão de empresa, ao concluir, o diálogo
também permanece aberto com progresso 100% e o resumo da exclusão (sem toast de
sucesso); a seleção só é limpa e a tela só sai do processamento quando o usuário
clicar em **Fechar**. Não implementa
autenticação SOAP, relatório de cadastros, e-mail de log pós-operação nem
permissões por ação do legado (backup/restauração Oracle está descrito na
seção própria abaixo).

## Camadas

```text
React (Presentation)
  └─ infrastructure/tauri: commands, events, normalização de erros
       └─ Tauri command
              └─ Application: diagnóstico, produtos, DBA e conexões salvas
                   ├─ Domain: estados e contratos independentes de framework
                  ├─ Port SQLite técnico
                  └─ Port Oracle
                        └─ Infrastructure: SQLx/SQLite local + oracle/ODPI-C,
                           Oracle Client, DPAPI, auditoria, migrations, tracing
```

### Presentation — React

- `src/app/`: shell, providers e definição das rotas locais.
- `src/features/`: telas organizadas por funcionalidade.
- `src/components/`: layout e componentes shadcn/ui mantidos no repositório.
- `src/infrastructure/tauri/`: única fronteira frontend para `invoke` e
  `listen`.
- `src/stores/`: estado efêmero da interface via Zustand.
- O shell desktop limita-se à altura da janela; sidebar, cabeçalho e rodapé
  permanecem estáticos enquanto a área principal rola nativamente.
- A sidebar (`AppShell`) é retrátil: um botão no seu rodapé alterna entre a
  largura expandida (252px, com rótulos) e a retraída (76px, somente ícones com
  `aria-label`/`title`), persistindo a preferência no `localStorage`
  (`new-siac-db-manager.sidebar-collapsed`). Os grupos com filhos
  (`parentId` em `routes.ts`) começam recolhidos — exceto o grupo da tela
  ativa, que abre automaticamente — e são expandidos/recolhidos pelo botão
  chevron do grupo (`aria-expanded`); na sidebar retraída, clicar no ícone do
  pai desretrai e abre o grupo sem navegar. No breakpoint abaixo de `md` a
  sidebar continua empilhada em largura total.
- A Home mostra a conexão Oracle e o resumo de empresas, com seleção explícita
  de uma empresa da sessão (`company-selection-store`, somente em memória e
  limpa a cada conectar/desconectar).
- O menu **Movimento** segue o padrão pai/filhas de Agenda/Oracle:
  `movement` → **Financeiro** (`movement-financial`) e **Movimentação**
  (`movement-history`). Financeiro concentra configuração dos títulos
  (tipo/status/período), modo Deletar/Alterar, exclusão/alteração em lote,
  créditos e a grade legada com `COMPL`/`ROWID`; Movimentação concentra a
  análise de tabelas do schema conectado, a lista de protegidas/deletáveis e
  a limpeza das tabelas selecionadas. A tela organiza esse fluxo em duas abas
  acessíveis por teclado: **Seleção** (primeira, ativa inicialmente) e
  **Personalizada** (segunda, com a análise, as listas e a limpeza atuais).
  Na **Seleção**, o backend fornece um catálogo pré-definido de entidades
  (`Entidade Cadastros` e `Entidade Produtos/Serviços`), com suas tabelas
  relacionadas ordenadas por chave primária/estrangeira (matrizes primeiro,
  depois extensões/histórico/auditoria, satélites diretos, extensões SIAI,
  preço/comercial e estoque/lote/série; dependentes após suas tabelas-pai); as
  tabelas marcadas permanecem intactas no Oracle e as desmarcadas entram na
  prévia de exclusão junto com as demais tabelas do schema não preservadas.
  A Seleção tem regras próprias (não usa as 122 reservadas nem as
  personalizadas da Personalizada) e regra de ouro: ao desmarcar uma tabela
  primária da entidade (`CADASTROS`/`CADASTROS1` ou
  `PRODUTOS`/`PRODUTOS_EMPRESAS`), todas as tabelas da entidade voltam à
  desmarcação padrão (entram na rotina de delete). Ela mede
  linhas reais com
  `SELECT COUNT(*)`,
  exibe prévia com contagem e confirmação antes do `DELETE` transacional e
  reutiliza o diálogo com animação SVG de espera. As abas são mutuamente
  exclusivas na execução da limpeza (gate no backend com erro
  `ORACLE_MOVEMENT_CLEANUP_BUSY`) e alternar entre elas ou concluir ações
  invalida/recalcula a consulta da aba acessada.
  As protegidas efetivas da Personalizada são as 122
  reservadas fixas do legado (`PROTECTED_MOVEMENT_TABLES`, deduplicadas)
  menos as suspensas na sessão, acrescidas das personalizadas da sessão
  (“Add Lista Protegida”, Issue #9),
  adicionáveis/removíveis na tela e mantidas somente em memória no backend
  Rust (limpas ao conectar/desconectar); a limpeza rejeita reservadas e
  personalizadas no boundary da aplicação e no adapter Oracle. A tela
  espelha o layout legado em duas listas lado a lado: protegidas
  (personalizadas primeiro, reservadas depois) e deletáveis ordenadas por
  contagem decrescente — a análise lê apenas os nomes em `USER_TABLES` e
  obtém a contagem real de linhas de cada tabela deletável com
  `SELECT COUNT(*)`, sem usar a estimativa `NUM_ROWS` —, com duplo clique
  movendo a linha entre os lados
  (amarelo ao voltar de protegida para deletável, com fixação no topo; azul
  ao virar protegida personalizada). Desproteger vale só na sessão:
  personalizadas saem da lista e reservadas entram no conjunto de
  suspensas do backend (restauradas ao reconectar), e a limpeza rejeita
  apenas as efetivamente protegidas, restrita às deletáveis selecionadas
  por checkbox. Enquanto aguarda a resposta do Oracle, a limpeza exibe um
  diálogo de progresso com animação SVG da secretária levando papéis à
  picotadora, do papel picado caindo na lixeira com X e da linha vermelha
  sendo removida da tabela visual com a linha inferior subindo (estática em
  `prefers-reduced-motion`), sem o overlay genérico de backend.
- O submenu Usuários Oracle mantém a tela atual de usuários e sessões. O submenu
  irmão Informações Oracle organiza instância, parâmetros, tablespaces e arquivos
  de dados em abas. Após conexão direta ou salva, as quatro consultas são
  pré-carregadas em segundo plano; o botão mestre do hero força a atualização das
  quatro consultas e resume falhas parciais. As abas também oferecem atualização
  manual, sem polling. A aba Parâmetros Oracle replica a validação legada por ícone: verde
  para valores aceitos e vermelho para divergências (com o valor esperado), sem colorir o valor.
- A tela DBA inclui o formulário de novo usuário com normalização para caixa
  alta e validação local de identificador/duplicidade. A prévia apresenta os
  tablespaces, profile, grants, desbloqueio e o uso de senha fixa do template,
  sem revelar seu valor. O clique em **Criar usuário** confirma a execução;
  sucesso atualiza a lista e uma falha mantém o diagnóstico Oracle e o progresso
  acessíveis no diálogo. O frontend envia somente o username, nunca SQL.
- O tema (paleta, raio, sombras e espaçamento de letra) e a tipografia seguem o
  [Design System SIAC](design-system.md); a página Aparência permite escolher
  entre 44 temas, alternar claro/escuro e trocar a fonte, com persistência local.
- TanStack Query trata a consulta assíncrona de diagnóstico; não acessa SQL.
- `commands.ts` contabiliza chamadas Tauri simultâneas. Enquanto houver comandos
  pendentes, a tela de aguarde bloqueia a interação; ela libera o shell somente
  após a conclusão ou falha da última chamada. Comandos que exibem progresso
  próprio (lotes de objetos do banco, limpeza de movimento, troca de CNPJ e
  exclusão de empresa) suprimem apenas o overlay genérico e mantêm o shell
  ocupado até a resposta do backend.

### Application — Rust

Coordena diagnóstico, prévia de produtos e operações DBA, dependendo de
contratos/ports, não do Tauri, SQLx ou driver Oracle. A validação do nome do
usuário e a checagem de sessões ativas ficam na Application Layer; os commands
são adaptadores de entrada.

### Domain — Rust

Contém apenas tipos e invariantes técnicos necessários ao diagnóstico. Nenhuma
entidade de negócio foi criada sem especificação funcional.

### Infrastructure — Rust

Implementa SQLite via SQLx e conexão Oracle via crate `oracle` 0.6.3 (ODPI-C).
SQLite fica em `app_local_data_dir`; migrations mantêm a tabela técnica e a
tabela local `saved_oracle_connections`. A senha salva é protegida por DPAPI
antes de entrar no BLOB e só é descriptografada no backend ao conectar. Oracle
usa um pool de uma conexão compartilhado pelos serviços, com espera limitada a
30 segundos quando a conexão está ocupada. Consultas e DDL são fixos no adapter;
o `DROP USER ... CASCADE` de `drop_user`, o `DELETE` transacional de
`clean_movement_tables`, o `DELETE` transacional de
`clean_movement_selection`, a troca de CNPJ (`change_company_cnpj`), a exclusão
de empresa (`delete_company`) e a ativação/desativação de objetos do banco
(`set_database_objects_enabled`) são as exceções ao timeout de chamada: executam
com `set_call_timeout(None)` e aguardam a resposta do Oracle sem limite (podem
levar horas em bases grandes), restaurando o timeout de 30 s ao finalizar.
`change_company_cnpj` e `delete_company` emitem `company-operations://progress`
com a etapa atual (`validating`, `discovering`, `updating`, `committing`,
`rolling_back`), a tabela/coluna em processamento, o total e o processado de
colunas e de tabelas e os registros afetados; o frontend usa esses eventos para
a barra de progresso real exibida no lugar do overlay genérico;
`validate_company_deletion` usa somente consultas fixas de contagem por
`EMPRESA_ID` (sem descoberta de tabelas) e verifica também as referências em
`TRANSFERENCIA_ESTOQUE.EMPRESA_ORIGEM`/`EMPRESA_DESTINO` (inclusive registros
já órfãos por troca de CNPJ anterior): essas linhas não são excluídas pelo
`delete_company`, e a UI alerta que elas e as constraints de transferência de
estoque ficarão órfãs/inválidas. O `delete_company` repete a
verificação de `FUNCIONARIOS`/`CADASTROS` antes de gerar os alvos, devolvendo o
código tipado quando há vínculos pendentes.
`create_oracle_user` carrega `src/Utils/auxUserOracle.txt` com `include_str!`,
substitui o identificador validado e executa instruções completas em sequência.
Blocos anônimos `BEGIN`/`DECLARE` permanecem inteiros até o terminador `/` em
linha própria.
Não há API de SQL arbitrário para o frontend.
`dba-audit.jsonl` registra início, progresso e resultado da criação de usuário,
além de exclusões de usuários e encerramentos de sessões, no diretório de logs.

## Fluxo IPC

1. A tela de diagnóstico chama `getDiagnostics`; `get_diagnostics` consulta o
   port SQLite e retorna um DTO controlado. O mesmo DTO carrega o snapshot
   somente leitura da estação (Issue #12: host/SO/build/uptime, processador,
   memória RAM e volumes), coletado no backend por
   `infrastructure::system_info::SysinfoStationCollector` (crate `sysinfo`,
   sem shell nem comando novo) e injetado no `DiagnosticsService` pela porta
   `SystemInfoCollector`. Falha da coleta degrada só o bloco da estação
   (`station: null`); o diagnóstico de aplicativo/SQLite permanece válido.
   A tela exibe cards fixos com resumo e todos os detalhes técnicos sempre
   visíveis (sem clique/expansão), sem polling contínuo.
2. A tela Oracle envia usuário, senha transitória e IPv4 do servidor por IPC para
   `connect_oracle`; o backend valida o endereço e monta `//IP:1521/ORCL`
   internamente antes de criar o pool. Na mesma conexão (manual ou salva), o
   backend executa uma única consulta fixa de `SYS_CONTEXT('USERENV',
   'CURRENT_SCHEMA')` e guarda o schema no snapshot da sessão ativa; a Home, a
   tela Conexão Oracle e o Backup e Restauração exibem esse valor. Ao
   desconectar, o snapshot/schema é limpo. Erros da consulta preservam código e
   mensagem originais do Oracle.
3. `get_active_products` executa uma consulta fixa, somente leitura, limitada a
   50 linhas; nenhum SQL vem do frontend.
4. A Home e **Movimento / Financeiro** chamam `get_companies` somente com sessão
   Oracle ativa; o adapter executa o `SELECT` fixo de `EMPRESAS` e contagens
   relacionadas, retornando um DTO tipado e sem persistir os resultados. A linha
   selecionada vira o contexto explícito da sessão no frontend; com ela,
   `get_company_financial_movements` recebe `companyId` (validado no Rust) +
   filtros tipados (tipo/status/período/limite) e executa o `SELECT` fixo sobre
   `FINANCEIRO`/`CADASTROS`. As escritas legadas usam commands nomeados:
   `delete_company_financial_movements`, `alter_company_financial_movements` e
   `delete_company_financial_credits` — sempre com binds, transação,
   confirmação na UI, rollback com erro Oracle original e auditoria.
5. O submenu `Usuários Oracle` chama `get_dba_users`; o backend consulta usuários e
   sessões com SQL fixo e devolve DTOs tipados. O olho expande o array
   `activeSessions` no frontend, sem nova chamada Oracle. A ordenação da grade
   de usuários também é somente no frontend, pelos cabeçalhos das colunas de
   dados (datas cronológicas `DD/MM/YYYY`, valores numéricos e `null` por
   último), sem nova consulta nem alteração do SQL.
6. O diálogo de criação mostra o username normalizado e os efeitos do template.
   Após a confirmação, React chama `create_oracle_user` enviando somente
   `username`. Rust revalida o identificador, consulta `ALL_USERS` com bind,
   aplica `:vUsuario` no template embutido, registra auditoria de início e de
   cada etapa e executa instruções SQL completas sequencialmente; blocos PL/SQL
   não são separados por seus semicolons internos. Uma chamada concorrente no
   processo é serializada; erro interrompe as etapas seguintes.
   O frontend atualiza a lista após sucesso ou falha. Se a atualização falhar
   depois da criação, a interface comunica os dois resultados separadamente.
7. A lixeira abre um modal de confirmação. Se houver sessões ativas, um segundo
   modal pergunta se deseja encerrá-las. Após a confirmação, a tela apresenta a
   fila e chama `kill_oracle_session` em sequência para cada SID/serial. Se todas
   terminarem, `drop_oracle_user` é chamado com `kill_sessions: true` (sem
   sessões na entrada, permanece `false`); o backend revalida o alvo, ignora
   sessões já `KILLED` e erros `ORA-00030`/`ORA-00031`, desconecta as restantes
   e aguarda até não restar sessão do usuário antes de executar
   `DROP USER ... CASCADE` sem timeout de chamada, aguardando a resposta do
   Oracle pelo tempo necessário (pode levar horas em bases grandes). Enquanto a
   etapa `drop-user` está ativa, o diálogo exibe a animação SVG da secretária
   alimentando a picotadora com papel picado caindo na lixeira (estática com
   `prefers-reduced-motion`). Falhas interrompem a fila e preservam a auditoria.
   O botão de interrupção termina a chamada em andamento, cancela as etapas
   enfileiradas e impede que o `DROP USER` seja iniciado.
8. A tabela inline de sessões oferece “Remover” por linha. Após confirmação,
   `kill_oracle_session` confirma que SID, serial e usuário ainda correspondem
   a uma sessão ativa, bloqueia a sessão do próprio pool, executa somente
   `ALTER SYSTEM KILL SESSION ... IMMEDIATE` e registra auditoria; a grade é
   recarregada ao terminar.
9. `disconnect_oracle` descarta o pool. Erros são convertidos em códigos
   tipados; falhas do driver Oracle preservam e propagam o código e a mensagem
   originais do driver, sem incluir credenciais ou valores bindados.
10. **Salvar conexão** envia usuário, senha transitória e IPv4 ao command
   `save_oracle_connection`; Rust cifra a senha via DPAPI e persiste os dados no
   SQLite local. A listagem retorna somente ID, usuário, IPv4 e atualização.
11. Selecionar uma conexão salva chama `connect_saved_oracle_connection` com o ID;
     Rust lê e descriptografa o BLOB, conecta pelo serviço Oracle e retorna somente
     a versão do servidor. A senha não volta ao React.
12. Remover uma conexão chama `delete_saved_oracle_connection` após confirmação;
     isso remove o registro local, mas não desconecta uma sessão Oracle existente.
13. O backend emite `system:backend-ready` ao iniciar e após diagnóstico bem
     sucedido; o frontend escuta pela camada `events.ts`.
14. Após `connect_oracle` ou `connect_saved_oracle_connection`, o
     `OracleSessionStore` limpa informações de uma conexão anterior e inicia o
     pré-carregamento de instância, parâmetros, tablespaces e arquivos em tarefas
     independentes. `OracleInfoPage` lê os resultados do store; se alguma seção
     ainda não foi carregada, consulta ao abrir a aba. Atualizar força uma nova
     leitura.
15. `get_oracle_instance_info`, `get_oracle_parameters`,
     `get_oracle_tablespace_summary` e `get_oracle_datafiles` executam SQL fixo e
     somente de leitura no pool compartilhado; falhas ficam isoladas por seção.

## Persistência

- Pool SQLite de uma conexão, criado exclusivamente no Rust via SQLx.
- Caminho resolvido por `app.path().app_local_data_dir()`; nunca no diretório de
  instalação.
- Migrations versionadas em `src-tauri/migrations/`.
- `schemaVersion` é a contagem de migrations aplicadas. A migration inicial é
  intencionalmente vazia de domínio; a migration seguinte cria apenas a tabela
  de suporte local `saved_oracle_connections` e a tabela técnica do SQLx.
- Sessões Oracle permanecem em memória. Credenciais só são persistidas por ação
  explícita; usuário/IP são metadados locais e a senha é um BLOB cifrado com
  DPAPI no escopo do usuário Windows. Não há cópia em texto puro no SQLite,
  logs ou configuração.
- O BLOB possui `protection_version`; a descriptografia usa DPAPI do perfil
  Windows atual. Restaurar o arquivo SQLite sob outra conta/perfil pode impedir
  a recuperação da senha; nesse caso, remover e salvar novamente a conexão.
- Um connect iniciado pela lista não devolve senha ao WebView. Connects são
  serializados; uma tentativa falha mantém o pool atual e usa timeout Oracle Net
  finito.
- O preview usa `PRODUTOS.ATIVO = 'S'`, ordena por `PRODUTO_ID DESC` e retorna no
  máximo 50 linhas; custos/preços são serializados como strings para preservar
  precisão decimal.
- `get_companies` usa o `SELECT` fixo fornecido para a Home, ordena por
  `RAZAO_SOCIAL` e retorna identificador, status, nomes, contagens e soma de
  estoque como strings. A soma de estoque é truncada a quatro casas; não há
  `INSERT`, `UPDATE` ou SQL recebido do frontend.
- `get_company_financial_movements` usa `SELECT` fixo somente leitura sobre
  `FINANCEIRO` com `LEFT JOIN` em `CADASTROS`, empresa bindada (`:1`), teto de
  200 linhas (`:2`) e ordenação por `DT_VENCTO`; datas e valor do título são
  formatados no SQL e serializados como strings. A seleção da empresa vive só
  na memória do frontend e é limpa a cada conectar/desconectar Oracle.
- A grade DBA usa `DEFAULT_TABLESPACE = 'DADOS'`, agrega `DBA_SEGMENTS` por
  `OWNER` e limita usuários/sessões a 1.000 linhas; datas e números são
  serializados como strings.
- Auditoria DBA usa `dba-audit.jsonl` no diretório de logs, sem SQL ou senha.
  Criação de usuário registra início e etapas; se a auditoria falhar antes do
  DDL, a execução não começa, e uma falha de registro entre etapas impede a
  próxima instrução.
- Não usar o plugin SQL do Tauri, pois ele daria acesso direto ao banco pelo
  frontend e contornaria a Application Layer. Backup/restauração Oracle usa
  jobs próprios (seção abaixo), sem acesso SQL pelo WebView.

## Erros e logs

Rust usa `Result` e erros tipados por camada. A fronteira IPC converte-os para
DTOs serializáveis com o código Oracle e a mensagem original do driver, sem
incluir credenciais. Falhas de criação também incluem progresso estruturado
(etapas concluídas, etapa atual, resultado não confirmado e estado da auditoria).
O React mantém o diagnóstico Oracle original em texto selecionável no diálogo de
criação e na notificação de erro. Valores de credenciais são mascarados; erros
sem diagnóstico Oracle usam mensagens seguras específicas da operação e mostram
os detalhes estruturados disponíveis.

`tracing` grava logs JSON rotativos no diretório de logs do aplicativo.
Credenciais, consultas com dados sensíveis e conteúdo de banco não devem ser
registrados. Falhas de `kill_oracle_session` e `drop_oracle_user` registram no
log JSON o comando, o alvo normalizado, o código IPC e o diagnóstico original do
Oracle (`oracle_code`/`oracle_message`), sem SQL ou credenciais.

O diálogo de exclusão de usuário Oracle exibe, abaixo da mensagem vermelha de
erro de cada etapa que falhou, o botão **Visualizar log**, que abre o diálogo
somente leitura **Logs locais** (`LocalLogsDialog`, dentro do próprio app, sem
janela destacada). O comando Tauri `read_local_logs` não recebe caminho do
WebView: lê apenas os trechos finais dos arquivos permitidos em `app_log_dir`
(`new-siac-db-manager.log*` e os arquivos `*-audit.jsonl` conhecidos, por
whitelist), no máximo 8 arquivos, 16 KB e 200 linhas por arquivo, ignorando
arquivos vazios, diretórios e nomes fora da whitelist. O diálogo permite
selecionar arquivo, atualizar, copiar o trecho e fechar (Esc ou botão), com
estados de carregamento, vazio e erro de leitura.

## Backup e restauração Oracle

- A página `Backup e Restauração` (abas Exportar/Restaurar) usa comandos Tauri nomeados; o React nunca envia SQL e nunca acessa Oracle diretamente.
- Jobs são gerenciados no app (máx. 2 ativos), com ID, snapshot da conexão (`generation/username/serverIp/service/port`), estado auditável e eventos `backup-restore://job-event`.
- Enquanto um job está ativo (`starting`, `running` ou `cancellation_requested`), o card do job exibe a animação SVG `LibraryTransferAnimation` na direção da operação: importação/restauração com livros saindo da caixa e se encaixando na estante (`operation: import`); exportação com livros saindo da estante e entrando na caixa (`operation: export`). A animação é `aria-hidden`, usa tokens do tema e fica estática em `prefers-reduced-motion`; jobs terminais não a exibem.
- O card do job ativo exibe também uma única linha monoespaçada com a posição atual do utilitário, derivada do `safeOutput` acumulado (prioriza a última tabela em `importing/exporting table` do modo clássico ou `imported/exported "DONO"."TABELA"` do Data Pump; usa a última linha não vazia como fallback), truncada visualmente e com o texto completo em `title`.
- Jobs terminais confirmados (`success`, `completed_with_warnings`, `failed` ou `cancelled_confirmed`) podem ser fechados pelo usuário no histórico via command `dismiss_backup_restore_job`; o descarte remove apenas o registro em memória do app (não apaga transcripts locais nem toca o Oracle) e é rejeitado pelo backend para jobs ativos ou `outcome_unconfirmed`.
- Ferramentas suportadas: `exp/imp` (clássico, arquivos locais) e `expdp/impdp` (Data Pump, `DIRECTORY` Oracle no servidor, sem transferência automática).
- Export avançado: lista de tabelas do schema (`DBA_TABLES` com bind, teto de 5000) com seleção por clique/Ctrl/Shift, toggles de Constraints/Grants/Indexes/Triggers, `Statistics` (None/Estimate/Compute) mapeados no builder e compactação local pós-exportação somente no modo clássico (`.ZIP` via crate `zip`), com `progressPercent` nos eventos/snapshot do job durante a compactação.
- O backend valida o request, resolve o endpoint pela sessão ativa (geração esperada), constrói argumentos tipados sem shell e executa o binário diretamente.
- A listagem de schemas usa consulta fixa no Rust; a listagem de diretórios usa `DBA_DIRECTORIES` (não afirma permissão de filesystem).
- Saída/erros exibidos são redigidos; progresso é por etapa (sem porcentagem fictícia). Resultado incerto permanece explícito.
- O log do job abre em **janela Tauri destacada, não-modal e redimensionável** (uma por job, label `job-log-*`, 1180×760 inicial, mínima 640×420, sem máximo e sem `parent`), roteada pela mesma entrada (`?view=job-log&jobId=...`); fora do Tauri (dev no navegador) degrada para painel inline não-modal redimensionável. Durante a execução, a saída é **acumulada em bloco** no snapshot do job (cauda limitada a 16.000 caracteres, marcador `[earlier output omitted]` ao truncar) e cada evento carrega o bloco acumulado; o log final vem do preview/transcript. Fechar a janela de log não cancela o job; destruir a janela principal também fecha as janelas de log abertas.

## Módulo Agenda (SQLite local)

Engenharia reversa e decisões em `NewAgenda/decisions.md`; telas sob o item **Agenda** da sidebar (`agenda` → Agendamentos, `agenda-clients` → Clientes, `agenda-professionals` → Profissionais).

- Todos os dados do módulo ficam no **SQLite local** (migration `20261209000000_agenda.sql`: `agenda_clients`, `agenda_professionals`, `agenda_appointments`, `agenda_access`); nenhum banco externo é acessado pelo módulo.
- Camadas: `domain/agenda.rs` (tipo de compromisso e datetimes livres) → `application/agenda.rs` (service com validações, sobreposição por profissional, senha do módulo) → `infrastructure/agenda.rs` (SQL fixo bindado no pool SQLite) → commands nomeados em `lib.rs` (15 commands: CRUD de clientes/profissionais, compromissos e senha) com permissões espelhadas em `capabilities/default.json` e no manifesto de `build.rs`.
- Compromissos têm horário livre (início/fim) e tipo `professional`|`personal` na mesma consulta; o mesmo profissional não se sobrepõe no mesmo intervalo (checagem no service, bloqueio duro), e qualquer outra sobreposição (pessoal × profissional, profissionais distintos etc.) gera **alerta de concorrência sutil** na lista (linha discreta sob o nome com o intervalo do choque) e no formulário (“Criar mesmo assim”, sem bloquear). **Edição de compromisso** (D5 decidido no piloto automático de 2026-12-09): botão por linha no mesmo diálogo de criação, command `update_agenda_appointment`, mesmas validações da criação com o próprio registro excluído da contagem de sobreposição e auditoria prévia `update_appointment`; **sem relatórios** nesta entrega (decisão D3 registrada).
- **Senha do módulo (D2.1 + recuperação):** sem login de usuário. Hash argon2 na tabela `agenda_access` para verificação; cópia da senha cifrada com DPAPI para reenvio por e-mail (transita só no backend). O e-mail de recuperação é obrigatório ao definir/alterar — um e-mail de confirmação com a senha é enviado via SMTP STARTTLS (KingHost com configuração fixa no backend, como no legado, `lettre`); “Esqueci minha senha” na tela de bloqueio reenvia a senha cadastrada. O desbloqueio é uma flag em memória no backend e os commands de dados retornam `AGENDA_LOCKED` enquanto bloqueado. Hash/senhas nunca trafegam de volta ao React.
- Exclusões de clientes/profissionais/compromissos exigem confirmação na UI, revalidação no service e auditoria prévia em `agenda-audit.jsonl` (sem valores sensíveis); falha de auditoria bloqueia a exclusão.
- **E2E nativo do fluxo principal** (`tests/e2e/agenda.e2e.mjs`, TASK-015): Selenium + `tauri-driver` abre o perfil limpo, exercita o gate quando uma senha já existe no perfil reaproveitado, cria profissional e cliente, cria um compromisso profissional e um pessoal em horário livre, confere os dois na consulta unificada e exclui o pessoal com confirmação. O runner define `NEW_SIAC_DATA_DIR` para um diretório temporário: sem esse override, o SQLite real do operador seria usado (o `LOCALAPPDATA` do processo não isola o app porque o Tauri resolve `%LOCALAPPDATA%\<identifier>` via `FOLDERID_LocalAppData`). Sem senha definida, o caminho principal entra direto; o desbloqueio com senha só é exercitado se o perfil E2E já tiver senha (`NEW_SIAC_E2E_AGENDA_PASSWORD`).

## Decisões

| Decisão | Razão |
|---|---|
| Rust/Tauri 2, não a proposta antiga para Go | Stack explicitamente definida para o projeto novo. |
| SQLx acessível somente pelo Rust | Preserva o limite de segurança e a Application Layer. |
| SQLite no app-local-data | Sobrevive à atualização e não exige permissão de escrita na instalação. |
| Primeira migration sem tabelas de negócio | Evita inventar schema sem requisitos. |
| Módulo Agenda no SQLite local com senha única do módulo | Decisão do usuário (D1/D2.1 em `NewAgenda/decisions.md`): sem servidor de banco e sem login de usuário; hash argon2 e gate no backend substituem a autenticação da origem Delphi. |
| Commands Oracle nomeados, sem SQL do WebView | O frontend só envia dados tipados; operações destrutivas são revalidadas e auditadas no backend. |
| Driver `oracle` 0.6.3 via ODPI-C + Oracle Net timeouts | Easy Connect usa `connect_timeout`/`transport_connect_timeout`; runtime exige Oracle Client 19c+ no `PATH`. |
| Selenium com `tauri-driver` para E2E nativo | Usa o WebDriver oficial do Tauri, evita expor APIs de teste no aplicativo e mantém Vitest para testes rápidos de UI. |
| Não adicionar a crate `validator` | O nome Oracle usa a allowlist ASCII já compartilhada na Application Layer; o adapter repete a validação antes de substituir o identificador no template. |
| Shell desktop em Flexbox com rolagem somente em `main` | Mantém navegação, cabeçalho e rodapé visíveis sem listeners de rolagem ou dependências adicionais. |
| Temas do tweakcn com modo claro/escuro e fonte configurável | Os tokens vêm de presets gerados; o SIAC permanece como padrão e tema/fonte são preferências locais. |
| Home consulta empresas por um command Oracle fixo | Reusa a consulta fornecida pelo usuário sem expor SQL arbitrário ao WebView; os fluxos de limpeza continuam planejados. |

### Registro de decisões — criação de usuário Oracle

| Decisão | Alternativa considerada | Objeção e resolução |
|---|---|---|
| Usar comando nomeado `create_oracle_user`; React envia só o username. | Executor genérico de SQL vindo do WebView. | Rejeitado: amplia a superfície de execução e contorna a Application Layer. |
| Embutir o arquivo fixo com `include_str!`; substituir `:vUsuario` após validação (ASCII, até 128 caracteres). | Caminho de arquivo escolhido em runtime ou SQL no código Rust. | Caminho/SQL livres foram rejeitados; validação exata reutilizada e prévia mostra o nome canônico. |
| Executar instruções completas em ordem, com timeout de 30 s, parar no primeiro erro e não repetir automaticamente. | Uma chamada sem timeout ou continuar após falha. | DDL pode confirmar etapas individualmente; semicolons em PL/SQL não delimitam comandos. O progresso indica o estado incerto da etapa atual e orienta verificar o Oracle. |
| Registrar início e cada etapa; falha de auditoria impede iniciar ou avançar. | Tratar auditoria como best-effort. | Rejeitado para criação: uma lacuna poderia esconder execução parcial. Se só o registro da etapa final falhar, criação e aviso de auditoria são apresentados separadamente. |
| Modal atual funciona como prévia e confirmação; erro Oracle fica acessível até dispensar. | Adicionar executor SQL genérico ou esconder o progresso num toast temporário. | Modal apresenta efeitos sem mostrar o SQL/senha; falha ao atualizar a lista não desfaz nem mascara sucesso da criação. |
| Manter a senha fixa existente no template. | Solicitar senha transitória ao usuário. | Mantida por decisão explícita do usuário; o diálogo avisa que a senha é fixa e extraível, sem exibir seu valor. |

O acervo `DOCUMENTACAO_OKF` é fonte de evidências sobre o legado. A pasta
`17-MIGRACAO-GO` é uma proposta anterior, não uma decisão para esta arquitetura.
