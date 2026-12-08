# Backup e Restauração Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Migrar para o NewSiacDbManager a exportação e restauração Oracle do legado, com UI por abas, processos Rust gerenciados, segurança de credenciais e estados auditáveis.

**Architecture:** React apresenta a página e mantém a lista de jobs; comandos Tauri nomeados iniciam, consultam e cancelam operações. Rust fixa o endpoint da conexão ativa, valida requests, executa ferramentas Oracle sem shell, entrega a senha somente ao prompt interativo validado e emite estados tipados. Arquivos clássicos permanecem locais; Data Pump usa `DIRECTORY` no servidor Oracle.

**Tech Stack:** React 19, TypeScript, Zustand, Vitest, Tauri 2.13, Rust 1.94, Tokio, `oracle`/ODPI-C, Windows ConPTY/stdin e DataGrid existente.

---

## Regras de execução

- Trabalhar somente em `C:\MyProjeto\SiacDBManager\NewSiacDbManager`.
- Fontes Delphi em `C:\sistemas\Siac\Subsistemas\SiacDBManager\Fontes` são somente leitura.
- A raiz do repositório contém muitas alterações staged/untracked de outras tarefas. Não executar `git add .`, `git commit -a`, reset ou limpeza de estado Git. Não commitar: o usuário não pediu commit.
- Nenhum teste deve usar conta Oracle de produção, executar importação destrutiva ou expor senha. Integração Oracle requer alvo de teste autorizado.
- Não gerar instalador (`npm run tauri:build`).
- O POC de credenciais é gate: nenhum modo pode usar password em argumentos, preview, logs ou arquivos temporários. Se o modo não passar, fica desabilitado e a limitação é reportada; não criar fallback inseguro.
- O máximo é **dois jobs ativos**. Cada job conserva conexão, schema, modo e destino fixados; uma terceira execução é recusada com explicação.
- Progresso percentual só aparece se a ferramenta fornecer porcentagem confiável; caso contrário, progresso por etapa.

## Progresso

- **Task 1:** discovery de ferramentas implementado e aprovado (10 testes; `cargo fmt` passou). POC interativo com cada ferramenta e Oracle autorizado continua pendente; nenhum modo poderá ser declarado compatível sem essa verificação.
- **Task 2:** contratos, allowlist, estado reconciliável, registry limitado e DTOs implementados e aprovados (25 testes; `cargo fmt` passou).
- **Task 3:** snapshot de conexão sem senha, geração e resposta frontend obrigatória implementados e aprovados; 6 testes Rust de snapshot, 3 testes do store, 67 testes frontend focais, `typecheck`, ESLint focal e `cargo fmt` passaram. Fakes de integração atualizados com o contrato e dados sintéticos: `oracle_application` 7/7 e `saved_oracle_application` 5/5. A resposta continua `null` após disconnect.
- **Task 4:** contratos tipados de operação/destino, builder de argumentos sem shell e classificação de saída implementados e aprovados (47 testes focais; `cargo fmt` passou). Import Data Pump é limitado ao schema/tabelas selecionados; cancelamento ambíguo não vira sucesso nem cancelamento confirmado.
- **Validação ampla conhecida:** `cargo test --lib oracle` reportou 41 testes aprovados e uma falha no teste `renders_the_embedded_user_template_with_every_username_placeholder_replaced` (espera 5 statements, o template embutido contém 248). A implementação da Task 3 não alterou esse template nem essa lógica; preservar para triagem separada e não corrigir dentro desta feature.
- Nenhuma alteração foi staged ou commitada.

### Validação final prevista

```powershell
npm run test:run
npm run lint
npm run typecheck
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
```

O comando Tauri desktop (`npm run tauri:dev`) poderá ser usado para validação manual. O instalador não será gerado.

### Task 1: Inventariar executáveis e validar o fluxo seguro de senha

**Arquivos:**
- Criar: `src-tauri/src/infrastructure/backup_restore_process.rs`
- Modificar: `src-tauri/src/infrastructure/mod.rs`
- Testar: `src-tauri/src/infrastructure/backup_restore_process.rs`
- Documentar resultados: `docs/plans/2026-12-07-backup-restore-design.md`

**Passo 1 — Escrever testes de descoberta**

Testar que a descoberta por `PATH` reconhece cada executável separadamente (`exp.exe`, `imp.exe`, `expdp.exe`, `impdp.exe`), ignora arquivos inexistentes e não executa `where`, `cmd.exe` ou outro shell.

**Passo 2 — Confirmar RED**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-backup-restore-target'
cargo test --manifest-path src-tauri/Cargo.toml --lib backup_restore_process
```

Esperado: falha pelos tipos/funções ainda não implementados.

**Passo 3 — Implementar descoberta mínima**

Percorrer os diretórios de `PATH`, construir caminhos absolutos e verificar arquivos existentes. Retornar disponibilidade por ferramenta, sem instalar dependências ou utilitários.

**Passo 4 — Testar**

Executar o teste focal. Esperado: descoberta isolada por executável e caminhos absolutos.

**Passo 5 — POC interativo por executável disponível**

Em estação e Oracle de teste autorizados, verificar para cada ferramenta disponível: prompt detectado, senha não ecoada nem presente em argv/arquivos/logs, senha inválida retornando diagnóstico, timeout, cancelamento e (Data Pump) encerramento remoto verificável via `KILL_JOB`. Não gravar credenciais em fixtures ou logs. Se não houver binário ou ambiente aprovado, registrar o modo como **não verificado** e não habilitá-lo.

### Task 2: Definir contratos, validação e estados de operação

**Arquivos:**
- Criar: `src-tauri/src/domain/backup_restore.rs`
- Criar: `src-tauri/src/application/backup_restore.rs`
- Modificar: `src-tauri/src/domain/mod.rs`
- Modificar: `src-tauri/src/application/mod.rs`
- Testar: módulos Rust criados

**Passo 1 — Escrever testes RED**

Cobrir `BackupMode` (clássico/Data Pump), operação e modo explicitamente selecionados, schemas, tabelas, filename, DIRECTORY, filtro `TABLES/EXCLUDE`, limite de dois jobs e estados: `starting`, `running`, `cancellation_requested`, `success`, `completed_with_warnings`, `failed`, `cancelled_confirmed`, `outcome_unconfirmed`. Identificadores unquoted exigem primeiro caractere `A-Z`; `outcome_unconfirmed` pode ser reconciliado e permanece ativo até estado terminal confirmado. O registry mantém no máximo 50 terminais recentes. O modo escolhe o formato; SQL script não faz parte da feature.

Validar identificadores Oracle por allowlist (`A-Z`, `0-9`, `_`, `$`, `#`, até 128 caracteres); rejeitar separadores, aspas, whitespace interno e input vazio quando obrigatório.

**Passo 2 — Confirmar RED**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-backup-restore-target'
cargo test --manifest-path src-tauri/Cargo.toml --lib backup_restore
```

**Passo 3 — Implementar contratos puros**

Criar DTOs tipados para requests, conexão fixada, saída por etapa, estado final e diagnóstico. Não incluir senha em DTO serializável, evento ou `Debug`; o `Debug` de evento deve redigir o diagnóstico, enquanto o JSON IPC mantém código e mensagem Oracle originais.

**Passo 4 — Testar**

Reexecutar o teste focal e confirmar cobertura para os estados finais e validação.

### Task 3: Snapshot da conexão Oracle e geração

**Arquivos:**
- Modificar: `src-tauri/src/application/oracle.rs`
- Modificar: `src-tauri/src/infrastructure/oracle.rs`
- Modificar: `src/infrastructure/tauri/commands.ts`
- Modificar: `src/infrastructure/tauri/commands.test.ts`
- Criar: `src/stores/oracle-session-store.test.ts`
- Atualizar connection-response fixtures em `src/app/App.test.tsx`, `src/features/overview/OverviewPage.test.tsx`, `src/features/dba/DbaUsersPage.test.tsx` e `src/features/oracle/OracleProductsPage.test.tsx`
- Testar: Rust Oracle tests e store tests

**Passo 1 — Escrever testes RED**

Cobrir incremento de geração quando conexão é trocada/desconectada, exposição apenas de usuário/IP/serviço/geração, rejeição de geração obsoleta e preservação do alvo do job depois de uma nova conexão. A resposta de conexão deve carregar o resumo para a UI; o backend deve expor o snapshot pela camada Application para o start do job, sem um command de filesystem/SQL ou endpoint de conexão arbitrária.

**Passo 2 — Confirmar RED**

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib oracle
npm run test:run -- src/stores/oracle-session-store.test.ts
```

**Passo 3 — Implementar metadados**

Guardar metadados não secretos da conexão ativa no repository Rust. A conexão continua usando somente IPv4, porta `1521` e serviço `ORCL`. Incluir o resumo na resposta de conexão e tornar o snapshot atual consultável internamente pela Application Layer para o futuro start de job; a UI usa a resposta atual e envia sua geração esperada, sem um novo command público apenas para consultar conexão.

**Passo 4 — Fixar cada operação**

O `start_backup_restore` receberá a geração esperada; Rust comparará a geração e construirá o endpoint a partir do repository, nunca de um destino arbitrário enviado pelo WebView. Mudanças posteriores não redirecionam o processo. Se o start também precisar de uma consulta Oracle de preflight, obter pool e snapshot no mesmo gate para não associar metadados de uma conexão ao pool de outra.

**Passo 5 — Testar**

Reexecutar testes Rust e o teste focal do store. Esperado: conexão obsoleta falha de modo seguro e jobs existentes mantêm o snapshot original.

### Task 4: Contrato de operações, builder de argumentos e classificação de saída

**Arquivos:**
- Modificar: `src-tauri/src/domain/backup_restore.rs`
- Modificar: `src-tauri/src/application/backup_restore.rs`
- Criar: `src-tauri/src/infrastructure/backup_restore_command.rs`
- Testar: módulos Domain/Application e `src-tauri/src/infrastructure/backup_restore_command.rs`

**Passo 1 — Escrever testes RED do contrato**

Modelar requests com variantes tipadas para `Export` (schema, filtro, destino e sobrescrita explícita) e `Import` (schema de origem/destino, filtro, fonte e `REPLACE` explícito). `DumpLocation` deve distinguir caminho local de `DIRECTORY` Oracle + filenames. Remover `BackupFormat::SqlScript`: o modo clássico/Data Pump identifica o formato. Testar rejeição de combinações mode/location incorretas, overwrite na importação, `REPLACE` em modo clássico e filtros inválidos.

**Passo 2 — Executar RED do contrato**

```powershell
$env:CARGO_TARGET_DIR='D:\OpenCodeTemp\task4-target'
cargo test --manifest-path src-tauri/Cargo.toml backup_restore
```

Esperado: falha pelos novos tipos/variantes ausentes.

**Passo 3 — Implementar contrato tipado**

Adicionar variantes `Export`/`Import` e destino discriminado, com validação cruzada entre operação, modo, localização e flags destrutivas. Não aceitar SQL ou comando do frontend.

**Passo 4 — Executar GREEN do contrato**

Reexecutar o teste focal `backup_restore`; esperado: todos passam.

**Passo 5 — Escrever testes RED do builder**

Criar uma matriz por `exp`, `imp`, `expdp` e `impdp` cobrindo schema/tabelas, `TABLES`, `EXCLUDE` permitido apenas em Data Pump, `DIRECTORY` server-side, logs e flags herdadas. Em `impdp` full-schema ou `EXCLUDE`, incluir `SCHEMAS=source_schema` junto de `REMAP_SCHEMA`; em filtro `TABLES`, restringir pelos nomes qualificados de tabela sem combinar modos incompatíveis. Cobrir `REPLACE` opt-in e `REUSE_DUMPFILES` opt-in. Assertar que nenhum argumento inclui senha, SQL arbitrário, `cmd.exe` ou shell.

**Passo 6 — Confirmar RED do builder**

```powershell
$env:CARGO_TARGET_DIR='D:\OpenCodeTemp\task4-target'
cargo test --manifest-path src-tauri/Cargo.toml backup_restore_command
```

Esperado: falha pelos builders ainda não implementados.

**Passo 7 — Implementar builder seguro**

Retornar executável absoluto e vetor de argumentos sem concatenar uma linha de comando. Usuário de autenticação é o usuário da conexão fixada; schema de export/import é um parâmetro de escopo sujeito a privilégios.

**Passo 8 — Testar casos ambíguos**

Formato selecionado incorretamente, tabela duplicada, nome inválido, arquivo existente e modo sem suporte devem resultar em erro tipado, sem execução.

**Passo 9 — Classificar saída**

Usar exit code e padrões finais validados por ferramenta/versão. Warning conhecido vira `completed_with_warnings`; saída desconhecida ou término remoto não verificável vira `outcome_unconfirmed`; nunca concluir sucesso por ausência de erro textual.

**Passo 10 — Testar classificação**

Cobrir saída vazia, ORA multilinha com linhas de continuação, warnings, múltiplos ORA codes, erro, cancelamento e padrão desconhecido. Se `ORA-01013` coexistir com erro Oracle não relacionado ao cancelamento, nunca classificar como `cancelled_confirmed`; classificar como falha/resultado incerto e preservar a saída completa.

### Task 5: Processo Windows, prompt seguro e saída limitada

**Arquivos:**
- Modificar: `src-tauri/src/infrastructure/backup_restore_process.rs`
- Modificar: `src-tauri/Cargo.toml`
- Modificar: `src-tauri/Cargo.lock`
- Modificar: `src-tauri/src/infrastructure/mod.rs`
- Testar: `src-tauri/src/infrastructure/backup_restore_process.rs`

**Passo 1 — Criar executável falso de teste**

O stub de teste deve produzir prompt, saída normal, warning, ORA, atraso, timeout e saída por código de retorno; ele nunca deve conectar a Oracle.

**Passo 2 — Testar RED**

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib backup_restore_process
```

**Passo 3 — Selecionar mecanismo de prompt**

O gate de compatibilidade continua `NotVerified` por executável até POC autorizada. Identificar a ferramenta pelo tipo/path e aceitar apenas banner conhecido seguido imediatamente por uma linha de prompt exata (`Password:`/variante validada). Prompt ambíguo deve falhar sem enviar segredo. Não considerar teste fake como POC Oracle.

**Passo 4 — Implementar processo**

Iniciar o binário diretamente e associá-lo ao Job Object antes de retomar. Enviar senha após o prompt em writer thread monitorável por timeout/cancel; guardar em `Zeroizing`; nunca serializar/logar. Usar mutex/linearization gate para cancelar antes de ResumeThread. Escrever saída redigida em transcript por job dentro de `app_log_dir`, com output preview e canal/eventos limitados. Nunca colocar raw stdout no audit JSONL.

**Passo 5 — Testar**

Provar com o stub que prompts de log falso não disparam envio de senha; eco parcial/total não aparece em evento/transcript; write bloqueada pode ser cancelada; stdout flood não cresce sem limite em RAM; transcript preserva saída sanitizada; testar timeout, processo falho, cancelamento/Resume race e descendentes.

**Passo 6 — Validar ferramentas reais**

Rodar a matriz POC aprovada da Task 1 para cada binário instalado. Modo sem evidência permanece desabilitado; não trocar para password em linha de comando.

### Task 6: Job manager, auditoria e consulta Oracle

**Arquivos:**
- Modificar: `src-tauri/src/application/backup_restore.rs`
- Criar: `src-tauri/src/infrastructure/backup_restore.rs`
- Modificar: `src-tauri/src/infrastructure/oracle.rs`
- Modificar: `src-tauri/src/infrastructure/mod.rs`
- Modificar: `src-tauri/src/lib.rs`
- Testar: testes Rust dos módulos criados

**Passo 1 — Escrever testes RED**

Cobrir limite de dois jobs, IDs únicos, eventos sequenciados, estado consultável depois da inscrição, snapshot por job, concorrência isolada, cancelamento por ID, conflitos de importação e fechamento com cancelamento.

**Passo 2 — Confirmar RED**

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib backup_restore
```

**Passo 3 — Implementar registry**

Guardar até dois jobs ativos em um registry sincronizado; cada job mantém alvo, estado e sequência próprios. Ao iniciar o terceiro, retornar limite atingido sem criar processo.

**Passo 4 — Implementar comandos Tauri**

Adicionar commands nomeados para capabilities, listar schemas/diretórios, iniciar job, consultar estado/saída, cancelar job e obter estado agregado de jobs.

**Passo 5 — Consultas fixas**

Implementar no Rust consultas aprovadas para a lista herdada de schemas e Oracle `DIRECTORY`; nunca receber SQL do frontend. Falhas preservam diagnóstico Oracle original. A lista de DIRECTORY não afirma grant ou permissão do filesystem.

**Passo 6 — Registrar auditoria**

Auditar apenas ID, operação, usuário/schema, modo, resultado e timestamp em `app_log_dir`; sem senha, SQL com valores, argumentos com credenciais ou linhas do banco. O log Oracle clássico é local; Data Pump `LOGFILE` é server-side.

**Passo 7 — Registrar capabilities**

Atualizar `src-tauri/build.rs`, `src-tauri/capabilities/default.json` e permissões Tauri geradas para cada command/evento necessário. Sem permissão global de shell/processo exposta ao WebView.

**Passo 8 — Testar**

Rodar os testes Rust focais; simular eventos fora de ordem, limite de jobs e término desconhecido do Data Pump.

### Task 7: Frontend IPC e store de jobs

**Arquivos:**
- Modificar: `src/infrastructure/tauri/commands.ts`
- Modificar: `src/infrastructure/tauri/commands.test.ts`
- Modificar: `src/infrastructure/tauri/events.ts`
- Criar: `src/infrastructure/tauri/backup-restore-events.test.ts`
- Criar: `src/stores/backup-restore-store.ts`
- Criar: `src/stores/backup-restore-store.test.ts`

**Passo 1 — Escrever testes RED**

Testar wrappers tipados, listener/dispose, sequência por job, descarte de evento atrasado, hidratação por snapshot e atualização terminal sem perder job ao navegar.

**Passo 2 — Confirmar RED**

```powershell
npm run test:run -- src/stores/backup-restore-store.test.ts
npm run test:run -- src/infrastructure/tauri/backup-restore-events.test.ts
```

**Passo 3 — Implementar commands/events**

Adicionar interfaces de request/job/capabilities/connection snapshot e wrappers Tauri. Evento inclui `jobId`, sequence, timestamp, etapa, saída segura e state.

**Passo 4 — Implementar store**

Manter mapa por `jobId`, reidratar estado ao montar e manter assinatura na camada apropriada ao shell, não apenas na aba visível. Não guardar senha no Zustand/localStorage.

**Passo 5 — Testar**

Reexecutar os testes focais e validar corrida entre inscrição, start e término.

### Task 8: Navegação e estrutura da página

**Arquivos:**
- Modificar: `src/app/routes.ts`
- Modificar: `src/app/App.tsx`
- Modificar: `src/components/layout/AppShell.tsx`
- Modificar: `src/components/layout/AppShell.test.tsx`
- Criar: `src/features/backup-restore/BackupRestorePage.tsx`
- Criar: `src/features/backup-restore/BackupRestorePage.test.tsx`

**Passo 1 — Escrever testes RED**

Cobrir entrada sidebar ao lado de Conexão Oracle, route id, ícone acessível, tabs Exportar/Restaurar, contexto da conexão ativa e estado desconectado com navegação para Conexão Oracle.

**Passo 2 — Confirmar RED**

```powershell
npm run test:run -- src/components/layout/AppShell.test.tsx
npm run test:run -- src/features/backup-restore/BackupRestorePage.test.tsx
```

**Passo 3 — Implementar rota e shell**

Adicionar uma rota principal e um ícone Lucide já instalado. Renderizar a página pela rota; não criar plugin e não modificar customizações do OpenCode.

**Passo 4 — Implementar estrutura**

Criar o cabeçalho com alvo conectado, tabs, região de formulário e lista de jobs. Usar tokens existentes e DataGrid.

**Passo 5 — Testar**

Rodar testes focais e inspecionar teclado, aria-current e layout responsivo básico.

### Task 9: Formulário de exportação

**Arquivos:**
- Criar: `src/features/backup-restore/ExportBackupForm.tsx`
- Criar: `src/features/backup-restore/ExportBackupForm.test.tsx`
- Criar: `src/features/backup-restore/table-filter-model.ts`
- Criar: `src/features/backup-restore/table-filter-model.test.ts`

**Passo 1 — Testar lista de tabelas**

Cobrir add/remove individual e em lote, uppercase conforme legado, duplicatas, vazios, identificadores inválidos, `TABLES` e restrição de `EXCLUDE` ao Data Pump.

**Passo 2 — Confirmar RED**

```powershell
npm run test:run -- src/features/backup-restore/table-filter-model.test.ts
```

**Passo 3 — Implementar escopo**

Adicionar seleção de schema, schema inteiro/customizado e lista DataGrid. Exibir limitações de índices/constraints/statísticas antes de executar.

**Passo 4 — Implementar destinos**

Modo clássico escolhe `.DMP` local e log local; Data Pump escolhe `DIRECTORY` server-side e nomes separados de dump/log. Sobrescrita de dump é opt-in independente e confirmada.

**Passo 5 — Testar**

```powershell
npm run test:run -- src/features/backup-restore/ExportBackupForm.test.tsx
```

### Task 10: Formulário de restauração e confirmações

**Arquivos:**
- Criar: `src/features/backup-restore/RestoreBackupForm.tsx`
- Criar: `src/features/backup-restore/RestoreBackupForm.test.tsx`
- Criar: `src/features/backup-restore/BackupRestoreConfirmation.tsx`
- Criar: `src/features/backup-restore/BackupRestoreConfirmation.test.tsx`

**Passo 1 — Testar format e arquivos**

Cobrir seleção manual de clássico/Data Pump, filtros de extensão como conveniência apenas, seletor local para clássico e nome/DIRECTORY no Data Pump.

**Passo 2 — Testar operações destrutivas RED**

Cobrir REPLACE separado de sobrescrita de dump, inicialmente desligado; confirmação menciona target/schema/tabelas e queda/recriação; clássico informa IGNORE/COMMIT e risco de duplicação/commits parciais.

**Passo 3 — Confirmar RED**

```powershell
npm run test:run -- src/features/backup-restore/RestoreBackupForm.test.tsx
npm run test:run -- src/features/backup-restore/BackupRestoreConfirmation.test.tsx
```

**Passo 4 — Implementar formulário**

Adicionar source/destination schema, escopo customizado, `TABLES/EXCLUDE` compatível e destino específico do modo.

**Passo 5 — Implementar sobreposição**

Comparar snapshots de jobs. Mesma conexão + schema e tabela que se intersectam geram aviso com **Voltar** e **Iniciar mesmo assim**; scope EXCLUDE ambíguo conta como possível sobreposição.

**Passo 6 — Testar**

Reexecutar testes focais; confirmar que REPLACE e overwrite não são confundidos nem aplicados sem ação.

### Task 11: Cartões de job, cancelamento e fechamento

**Arquivos:**
- Modificar: `src/features/backup-restore/BackupRestorePage.tsx`
- Criar: `src/features/backup-restore/BackupRestoreJobCard.tsx`
- Criar: `src/features/backup-restore/BackupRestoreJobCard.test.tsx`
- Modificar: `src/components/layout/AppShell.tsx`
- Modificar: `src/components/layout/ExitConfirmationDialog.tsx`
- Modificar: `src/components/layout/AppShell.test.tsx`

**Passo 1 — Escrever testes RED**

Cobrir ID, connection snapshot, schema/tables, modo, destino, saída, progresso por etapa, max 2/terceiro job recusado, cancel requested/cancelled confirmed/unconfirmed, copy diagnostic e dois jobs ativos.

**Passo 2 — Testar fechamento**

Com jobs ativos, confirmar que o diálogo lista quantidades, solicita cancelamento e não fecha até estado final. Para Data Pump unconfirmed, oferecer voltar ao app ou force close com aviso de job remoto possivelmente ativo.

**Passo 3 — Confirmar RED**

```powershell
npm run test:run -- src/features/backup-restore/BackupRestoreJobCard.test.tsx
npm run test:run -- src/components/layout/AppShell.test.tsx
```

**Passo 4 — Implementar cards e saída**

Renderizar estados sem porcentagem fictícia; manter diagnóstico original selecionável/copíavel; não persistir senha nem output bruto no Zustand/localStorage.

**Passo 5 — Implementar cancel/close**

Chamar cancel por `jobId`; só mostrar cancelado confirmado quando o backend comprovar estado terminal. Coordenar exit confirmation com cancelamento dos jobs e decisão explícita quando inconclusivo.

**Passo 6 — Testar**

Rodar os testes focais e verificar que `invokeBackend` de start não deixa o app inteiro `inert` durante o job.

### Task 12: Documentação e validação de integração

**Arquivos:**
- Modificar: `docs/architecture.md`
- Modificar: `docs/security.md`
- Modificar: `docs/development.md`
- Modificar: `src-tauri/Cargo.toml`
- Modificar: `package.json`
- Modificar: `package-lock.json`
- Reavaliar apenas após gate: `src-tauri/Cargo.lock`

**Passo 1 — Atualizar documentação**

Registrar fluxos, ferramentas, endpoint fixo, separação local/servidor, limites legacy, estado de cancelamento remoto, handling de credenciais e gates Oracle.

**Passo 2 — Dependências de diálogo**

Se necessário para seletor local, adicionar `@tauri-apps/plugin-dialog` e `tauri-plugin-dialog` em versões compatíveis com o Tauri fixado. Usar `npm install` com versão exata e atualizar `package-lock.json`; liberar apenas permissões open/save do diálogo. Não adicionar plugin shell/filesystem.

**Passo 3 — Executar validação geral**

Rodar todos os comandos da seção “Validação final prevista”. Não executar `npm run tauri:build`.

**Passo 4 — Integração Oracle autorizada**

Com usuário e servidor de teste autorizados, testar um modo por binário disponível; schema próprio, diretório temporário e dados descartáveis. Confirmar import vazio, conflito, REPLACE explicitamente confirmado, cancelamento clássico, `KILL_JOB`, falha ORA e estado não confirmado.

**Passo 5 — Registrar limites**

Se Oracle/um dos executáveis não estiver disponível, marcar a combinação como não validada e manter o modo desabilitado; não substituir por sucesso mockado em execução real.

**Passo 6 — Revisar estado**

```powershell
git status --short
```

Confirmar que somente caminhos explícitos dentro de `NewSiacDbManager` foram alterados. Não stage/commit nesta tarefa.
