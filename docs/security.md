# Segurança da fundação

> Estado em 07/12/2026: backend Rust, ACL do IPC, SQLite local, conexões salvas
> protegidas com DPAPI, conexão Oracle e consultas DBA read-only de instância,
> tablespaces e arquivos de dados foram implementados. A exclusão de usuário é
> protegida por confirmação, validação de identificador, verificação de sessão
> atual e auditoria local. A criação usa um template fixo embutido, valida o
> username e audita as etapas. A senha fixa do template é extraível do executável.
> O instalador ainda não tem assinatura corporativa.

## Limites aplicados

- WebView carrega somente conteúdo local.
- O fechamento da janela é interceptado no frontend; `core:window:allow-destroy`
  só é usado após confirmação explícita do usuário.
- CSP de produção permite IPC do Tauri e os assets locais; a configuração de
  desenvolvimento acrescenta apenas o Vite/HMR em `localhost:1420`.
- A capability da janela `main` permite apenas comandos nomeados: diagnóstico,
  operações Oracle aprovadas, abrir URLs HTTP/HTTPS externas, ouvir eventos e
  destruir a janela após confirmação explícita. Para o log destacado do job
  (Issue #14), a `main` também pode criar/focar essas janelas
  (`core:webview:allow-create-webview-window`, `core:window:allow-get-all-windows`,
  `allow-unminimize`, `allow-set-focus`).
- A capability `job-log-capability` (janelas `job-log-*`) é mínima e somente
  leitura: `get_backup_restore_job`/`list_backup_restore_jobs`, escuta dos
  eventos `backup-restore://job-event` e fechar a própria janela — sem comandos
  Oracle, destrutivos ou de cancelamento.
- O command de conexão Oracle aceita credenciais de conexão. O comando de criação
  aceita somente o username; nenhum SQL, DDL ou caminho de arquivo é enviado pelo
  frontend.
- O frontend aceita apenas um endereço IPv4; porta `1521` e serviço `ORCL` são
  constantes internas do adapter Oracle.
- Não há plugin de shell, filesystem ou SQL exposto ao frontend.
- SQLite é aberto pelo Rust em `app_local_data_dir`; não existe acesso SQL direto
  pelo WebView.
- Salvar conexão é ação explícita. O BLOB da senha é cifrado via DPAPI no escopo
  do usuário Windows atual (`CRYPTPROTECT_UI_FORBIDDEN`). A listagem IPC nunca
  retorna BLOB ou senha; selecionar por ID faz o decrypt e connect inteiramente
  no backend.
- DPAPI protege dados em repouso contra outros perfis/dispositivos, não contra
  malware executado sob a mesma conta Windows nem inspeção de memória durante
  uma conexão. O arquivo também contém username/IP, que são metadados não cifrados.
- Falha de DPAPI não usa fallback em texto puro; a entrada permanece removível e
  a interface pede que a senha seja informada e salva novamente.
- Remover uma conexão salva exclui o registro lógico, mas não encerra sessão
  Oracle já autenticada e não é garantia de apagamento forense de blocos livres
  ou WAL.
- A consulta de produtos é fixa, read-only e limitada a 50 resultados; os valores
  são bindados quando há parâmetros.
- A consulta financeira da empresa selecionada (`get_company_financial_movements`)
  é um `SELECT` fixo no Rust sobre `FINANCEIRO`/`CADASTROS`, somente leitura,
  com a empresa bindada e teto de 200 linhas; o frontend envia só o
  identificador da empresa (validado no backend contra vazio, espaços,
  controles e tamanho) — nenhum SQL, filtro ou identificador dinâmico vem do
  WebView, e nenhuma escrita financeira foi portada.
- As consultas DBA são fixas no Rust: `DBA_USERS`/`DBA_SEGMENTS` para usuários,
  `V$SESSION` para sessões, `V$VERSION`/`GLOBAL_NAME`/`V$INSTANCE` para
  informações da instância, `V$PARAMETER`/`GV$DATABASE`/`DBA_DIRECTORIES`/
  `ALL_DIRECTORIES`/`NLS_DATABASE_PARAMETERS` para parâmetros e
  `DBA_DATA_FILES`/`DBA_FREE_SPACE` para resumo de espaço e arquivos físicos.
  Não há SQL arbitrário nem DDL enviado pelo frontend.
- `create_oracle_user` carrega `src/Utils/auxUserOracle.txt` com `include_str!`;
  o arquivo é embutido na compilação e não pode ser escolhido/substituído em
  runtime pelo WebView. Rust normaliza e valida o identificador (primeiro
  caractere ASCII alfabético; depois `[A-Z0-9_$#]`; máximo 128), verifica a
  existência em `ALL_USERS` usando bind e substitui somente `:vUsuario`.
- A criação exige confirmação explícita, usa o template fixo e um timeout de
  30 segundos para aquisição da conexão e cada chamada Oracle. Instruções são
  separadas por semicolons fora de strings/comentários; blocos `BEGIN`/`DECLARE`
  são executados inteiros, delimitados por `/` em linha própria. A primeira
  falha interrompe as etapas seguintes. Um bloco PL/SQL sem terminador `/` é
  rejeitado antes de qualquer instrução Oracle.
  Oracle pode confirmar DDL individualmente: rollback não desfaz etapas já
  concluídas. A etapa com erro fica marcada como não confirmada, a conexão é
  descartada e não há retry automático; a interface orienta verificar o estado
  no Oracle antes de tentar novamente.
- A auditoria de criação grava início, início de etapa e conclusão de etapa em
  `dba-audit.jsonl`, sem SQL ou senha. Falha ao registrar o início impede DDL;
  falha de progresso interrompe a etapa seguinte. Se a última DDL concluiu mas
  seu registro falhou, o resultado da criação permanece sucesso e a interface
  apresenta separadamente o aviso de auditoria.
- As consultas das abas de instância, parâmetros, tablespaces e arquivos são
  read-only e executadas sob a sessão Oracle existente.
  Erro ou falta de permissão afeta apenas a aba correspondente; permissões não
  são concedidas automaticamente. A lista de arquivos não tem limite de linhas
  nesta entrega.
- O pool Oracle mantém uma conexão e limita a espera de aquisição a 30 segundos;
  consultas, encerramento de sessões e instruções de criação usam timeout finito
  de 30 s por chamada. Exceções deliberadas: o `DROP USER ... CASCADE` de
  `drop_oracle_user`, o `DELETE` transacional de `clean_movement_tables`, o
  `DELETE` transacional de `clean_movement_selection`, a troca de CNPJ
  (`change_company_cnpj`), a exclusão de empresa (`delete_company`) e a
  ativação/desativação de objetos do banco (`set_database_objects_enabled`)
  executam com `set_call_timeout(None)`, aguardando a resposta do Oracle sem
  limite de chamada (podem levar horas em schemas grandes) e restaurando o
  timeout de 30 s antes de devolver a conexão ao pool; a UI permanece em um
  diálogo de progresso (com
  animação na exclusão de usuário e barra real por tabela/etapa na troca de CNPJ
  e na exclusão de empresa, ambos sem o overlay genérico de backend). A
  exclusão de empresa é bloqueada no frontend e revalidada no backend enquanto
  houver `FUNCIONARIOS` ou `CADASTROS` vinculados à empresa (`EMPRESA_ID`);
  referências em `TRANSFERENCIA_ESTOQUE` (`EMPRESA_ORIGEM`/`EMPRESA_DESTINO`),
  inclusive órfãs de troca de CNPJ anterior, não são excluídas nem alteradas pelo
  delete: o frontend apenas alerta que elas e as constraints de transferência de
  estoque ficarão inválidas. Chamadas
  concorrentes de criação são serializadas no backend.
- Falhas do driver Oracle podem enviar à interface o código `ORA`/`DPI` e a
  mensagem do driver, normalizados e limitados a 512 caracteres. O adapter não
  envia SQL, binds ou credenciais; erros locais continuam com mensagens próprias.
- O olho só exibe sessões já retornadas por `get_dba_users`, sem nova consulta.
  A ação KILL usa o command nomeado `kill_oracle_session`: o backend revalida
  usuário/SID/serial contra `V$SESSION`, bloqueia o SID da própria conexão e
  monta a instrução apenas com os identificadores numéricos tipados.
- `kill_oracle_session` executa somente `ALTER SYSTEM KILL SESSION ... IMMEDIATE`
  para a sessão selecionada, exige confirmação na UI e grava o resultado no
  `dba-audit.jsonl`; não aceita SQL arbitrário nem executa `DISCONNECT` em série.
- O nome do usuário enviado por `drop_oracle_user` é validado por allowlist
  (`A-Z`, `0-9`, `_`, `$`, `#`, até 128 caracteres) e conferido contra a
  listagem atual. Para KILL, usuário/SID/serial precisam corresponder à sessão
  ativa no Oracle.
- `create_oracle_user` reutiliza a allowlist acima, verifica existência via
  consulta fixa e bindada, e não aceita fragmentos SQL. O frontend mostra os
  efeitos do template e informa que a senha inicial é fixa e extraível, mas não
  exibe seu valor. A senha permanece no arquivo-fonte e no executável por decisão
  explícita do usuário; não é um segredo protegido.
- `drop_oracle_user` só executa após confirmação na UI. Com sessões ativas, exige
  confirmação adicional; o frontend envia `kill_sessions: true` quando o
  encerramento foi confirmado. O backend revalida as sessões, pula as já
  marcadas como `KILLED`, ignora `ORA-00030`/`ORA-00031`, executa
  `DISCONNECT SESSION IMMEDIATE` com SIDs/seriais lidos do Oracle e aguarda a
  limpeza no `V$SESSION` antes do `DROP USER ... CASCADE`; a sessão atual do
  aplicativo nunca é encerrada. O DDL aguarda a resposta do Oracle sem timeout
  de chamada; fechar o app ou perder a conexão interrompe a espera no cliente.
  Enquanto a etapa `drop-user` está ativa, a animação SVG é `aria-hidden` e
  respeita `prefers-reduced-motion`.
- Tentativas de criação/exclusão de usuário e de encerramento de sessão gravam
  `dba-audit.jsonl` no diretório de logs com alvo, etapas/SID(s) e resultado;
  senhas, SQL e dados de negócio não são auditados.
- Mensagens IPC não incluem caminhos, SQL ou credenciais.
- Logs locais não devem conter credenciais, SQL com valores ou dados pessoais.
- O comando somente leitura `read_local_logs` não recebe parâmetros do
  WebView e lê apenas arquivos da whitelist em `app_log_dir`
  (`new-siac-db-manager.log*` e os `*-audit.jsonl` conhecidos), limitado aos 8
  arquivos mais recentes e a 16 KB/200 linhas por arquivo. Arquivos vazios,
  diretórios, symlinks e nomes fora da whitelist são ignorados; caminhos do
  diretório de logs não são retornados pelo IPC.
- Falhas de `drop_oracle_user` e `kill_oracle_session` registram no log JSON
  apenas comando, alvo normalizado, código IPC e diagnóstico original do
  Oracle (código/mensagem), sem SQL, binds ou credenciais.

## Movimento / Movimentação

- A limpeza usa os commands nomeados `analyze_movement_cleanup` e
  `clean_movement_tables`; o WebView envia apenas nomes de tabelas,
  validados no backend pela allowlist de identificadores Oracle, e o
  adapter executa `DELETE` transacional (nunca o `TRUNCATE` legado).
- As 122 tabelas reservadas fixas do legado nascem protegidas e a limpeza
  as rejeita na aplicação e no adapter mesmo se enviadas pela interface —
  **exceto** as suspensas nesta sessão pelo operador (duplo clique da
  lista protegida para a deletável, como no legado): a suspensão/resgate
  é estado **somente em memória na sessão** do backend, limpo a cada
  conectar com sucesso/desconectar, quando a proteção integral das
  reservadas é restaurada. Nada disso é persistido nem enviado ao Oracle
  como SQL.
- As tabelas protegidas personalizadas (“Add Lista Protegida”, Issue #9)
  são validadas, deduplicadas e limitadas a 500 por operação no backend;
  um identificador inválido rejeita o lote inteiro sem efeito colateral.
  Elas também vivem **somente em memória na sessão** do backend Rust.
  Adicionar restaura uma reservada suspensa ou cria a personalizada;
  remover apaga a personalizada ou suspende a reservada — sempre só
  nesta sessão.
- A aba **Seleção** tem regras próprias: `analyze_movement_selection`
  retorna o catálogo pré-definido (`MOVEMENT_SELECTION_ENTITIES`) e todas as
  tabelas de `USER_TABLES` com contagem real; `clean_movement_selection`
  recebe apenas os nomes preservados validados pela allowlist Oracle e o
  adapter recalcula em `USER_TABLES` todas as tabelas não preservadas para
  executar `DELETE` transacional (sem aplicar a lista reservada da
  Personalizada). A seleção é estado de tela/sessão, não persistido.
- `clean_movement_tables` (Personalizada) e `clean_movement_selection`
  (Seleção) compartilham um gate de exclusão mútua no repositório Oracle:
  tentativa concorrente é rejeitada com `ORACLE_MOVEMENT_CLEANUP_BUSY` e a
  interface exibe o bloqueio ao usuário. Alternar abas ou alterar uma delas
  invalida as consultas para recalcular as listas no Oracle.
- Adicionar/remover proteção e a limpeza da Seleção gravam auditoria em
  `financial-audit.jsonl` apenas com ação, contagem e resultado, sem nomes
  de tabelas, SQL ou credenciais. Erros Oracle da análise/limpeza preservam
  código e mensagem originais (§6 do `AGENTS.md`).

## Backup e restauração

- Senha Oracle é digitada a cada operação, mantida apenas em memória controlada e nunca registrada em logs, auditoria, eventos, args ou comandos.
- Execução sem shell: Rust inicia `exp/imp/expdp/impdp` diretamente com argumentos tipados/validados (allowlist de identificadores/nomes de arquivo/caminhos absolutos).
- Uso pessoal, sem gate de verificação prévia por ferramenta: utilitário encontrado no `PATH` é usado diretamente, mas a senha só é enviada após banner + prompt exatos do utilitário correspondente; prompt ambíguo falha sem enviar segredo.
- Cancelamento e fechamento: jobs podem ser cancelados por ID; ao fechar, o app solicita cancelamento e avisa. Resultado Data Pump não confirmado não é tratado como sucesso/cancelado. Jobs terminais confirmados também podem ser descartados do histórico em memória pelo usuário (`dismiss_backup_restore_job`), sem apagar transcripts locais nem executar operação no Oracle; jobs ativos/`outcome_unconfirmed` são rejeitados pelo backend.
- Auditoria local (`backup-restore-audit.jsonl`) contém apenas metadados (jobId, operação, usuário/schema, modo, resultado, timestamp) — sem senha, SQL, valores, args de credencial ou dados do banco.
- Erros Oracle originais (`ORA-xxxxx` + mensagem) são preservados e exibidos ao usuário para cópia/diagnóstico.


## Módulo Agenda

- Sem login de usuário e sem credencial master: o módulo usa uma **senha única** definida pelo operador, gravada somente como hash **argon2** na tabela local `agenda_access` (migration do Agenda). A senha/hash nunca é devolvida ao WebView; os commands só expõem `defined`/`unlocked`.
- O gate é aplicado **no backend**: com senha definida e módulo bloqueado, os commands de dados retornam `AGENDA_LOCKED`. A tela de desbloqueio é apenas a UX correspondente.
- Recuperação por e-mail: ao definir/alterar a senha, o e-mail de recuperação é obrigatório e um e-mail de confirmação **com a senha** é enviado; na tela de bloqueio, “Esqueci minha senha” reenvia a senha cadastrada ao mesmo e-mail. Para isso, além do hash argon2, a senha fica cifrada com **DPAPI** no SQLite local (só o perfil Windows atual descriptografa, apenas no backend, para montar o envio; nunca volta ao WebView nem entra em log/auditoria). O envio usa SMTP STARTTLS KingHost com configuração fixa no backend (mesma conta do legado, por decisão explícita do usuário em 2026-12-09): a credencial SMTP fica embutida no módulo de envio — extraível por quem obtém o binário/fonte; rotacioná-la no provedor exige nova versão do app. Ela nunca vai ao frontend nem a logs. Senha/e-mail de negócio não são registrados em logs.
- Todos os dados do módulo ficam no SQLite local; nenhum SQL, credencial ou dado de negócio sai em logs/auditoria (exceto o corpo dos e-mails de senha/recuperação, destinados ao próprio e-mail de recuperação configurado). Exclusões exigem confirmação na UI, revalidação no service e auditoria prévia em `agenda-audit.jsonl` (alvo/resultado, sem valores).

## Fora do escopo atual

Autenticação SIAC/SOAP, execução de SQL/DDL arbitrário e as demais operações
destrutivas do legado não foram portadas (exportação/importação de dumps vive
no módulo Backup e Restauração, com os controles da seção própria acima). A
criação de usuário via template fixo, `DROP USER ... CASCADE` e KILL de sessão
são exceções deliberadas, com os controles descritos acima.

## Riscos e pendências

- O schema Oracle real, o WSDL SOAP e o comportamento em execução não foram
  disponibilizados nos artefatos examinados.
- A senha inicial do template está embutida no executável e pode ser extraída;
  substituir o `.txt` exige recompilar. Não use essa credencial como segredo de
  produção.
- O instalador NSIS será não assinado enquanto não houver certificado corporativo.
- O driver `oracle` usa OCI/ODPI-C e Easy Connect timeouts do Oracle Net 19c;
  cada estação precisa de Oracle Client/Instant Client 19c+ instalado no
  `PATH`. O NSIS não o empacota.
- O E2E usa Selenium, `tauri-driver` e EdgeDriver da Microsoft com validação de
  assinatura; dependências devem continuar sendo auditadas antes de releases.
- O E2E da Agenda roda com `NEW_SIAC_DATA_DIR` apontando para um diretório
  temporário criado/removido por `tests/e2e/run.ps1`; nunca usa o SQLite real
  do operador. A variável só é lida no setup do backend Rust e, quando ausente
  ou vazia, o caminho padrão (`app_local_data_dir`) é usado. Nenhuma senha de
  teste é gravada em banco/logs/docs; o desbloqueio com senha, quando o perfil
  reaproveitado a exige, vem de `NEW_SIAC_E2E_AGENDA_PASSWORD`.
