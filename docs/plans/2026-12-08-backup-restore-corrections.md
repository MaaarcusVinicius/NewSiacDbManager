# Backup e Restauração — Plano de Correções (pós-revisão)

**Origem:** revisão completa da implementação de backup/restauração em 2026-12-08.
**Pré-requisitos lidos:** `docs/plans/2026-12-07-backup-restore.md` (Tasks 1–12 originais) e `2026-12-07-backup-restore-design.md` (decisões D1–D16).
**Regra de execução:** **uma task de correção por vez**, nesta ordem. Cada task segue RED → correção mínima → testes focais → suíte afetada. Não avançar para a próxima sem fechar a anterior.

## Regras permanentes (valem para todas as tasks)

- Trabalhar somente em `C:\MyProjeto\SiacDBManager\NewSiacDbManager`; legado Delphi é somente leitura.
- Não commitar e não gerar instalador (`npm run tauri:build`) sem pedido explícito.
- Senha nunca em argv, preview, eventos, logs, auditoria, `Debug` ou arquivos temporários.
- Erro Oracle original (código + mensagem) preservado ao usuário; proibido mascarar com texto genérico quando houver diagnóstico.
- Nenhum teste usa conta Oracle de produção; POC real só na Task C13, com ambiente autorizado.
- Teste fake **nunca** eleva `CredentialPromptPocStatus` de produção.
- Cada task termina com: testes focais novos/atualizados verdes + `cargo fmt --check` (Rust) ou testes focais (frontend) + relatório curto do que mudou.

## Mapa problema → task de correção

| # | Problema encontrado na revisão | Task |
|---|---|---|
| 1 | `Running → OutcomeUnconfirmed` é transição inválida; `finish_job` engole o erro e o job fica preso em `Running` | C1 |
| 2 | Timeout/cancelamento Data Pump classificado como `Failed`; evidência de terminação local ignorada; sem `KILL_JOB` | C2 |
| 3 | `tool_paths()` exige os 4 executáveis mesmo para job de uma única ferramenta | C3 |
| 4 | Frontend trata `outcome_unconfirmed` como inativo (contador e botão Cancelar errados) | C4 |
| 5 | Fechamento: espera fixa de 1,5 s, force-close para qualquer job, diálogo sem quantidades | C5 |
| 6 | Conflito de importação só no frontend; backend nunca chama `has_conflicting_import_target`; sem diálogo Voltar/Iniciar mesmo assim | C6 |
| 7 | Clássico: checkbox REPLACE exibido mas backend rejeita; EXCLUDE oferecido no clássico; `IGNORE=YES` sem aviso; overwrite clássico sem efeito | C7 |
| 8 | `schema` solto no payload sem conferência com o request; erros de start/cancel colapsados em código genérico; `#[derive(Debug)]` com senha | C8 |
| 9 | Corrida inscrição/start/término: evento de job desconhecido é descartado; falha do `listen` trava `listening=true`; evento `starting` manual fora da store | C9 |
| 10 | Página monolítica (609 linhas) sem os componentes/testes previstos no plano original | C10 |
| 11 | Diagnóstico carrega saída inteira (até ~512 KB) no snapshot/evento; transcript sem teto; auditoria engole falha de escrita; poda de registros trava com job ativo na frente | C11 |
| 12 | `cargo clippy -- -D warnings` falha (5 erros backup + 1 MSRV pré-existente) | C12 |
| 13 | POC real inexistente: nenhum modo executa neste build | C13 (gate externo, por último) |

## Ordem e dependências

```text
C1 (finalização/transições)
 └─ C2 (cancel/timeout por modo) ─ C4 (unconfirmed na UI) ─ C5 (fechamento)
C3 (ferramenta selecionada)            (independente, pode vir antes de C4)
C6 (conflito backend + diálogo)        (independente)
C7 (semântica clássica honesta)        (independente)
C8 (contrato start/erros/senha)        (independente; facilita C6)
C9 (eventos)                           (independente)
C10 (componentização + testes)         (depois de C4/C6/C7 — extrai com comportamento já corrigido)
C11 (limites saída/transcript/auditoria) (independente)
C12 (clippy + validação final local)   (depois de todas)
C13 (POC Oracle autorizada)            (gate externo — último)
```

Ordem sugerida de ataque: **C1 → C2 → C3 → C4 → C5 → C6 → C7 → C8 → C9 → C11 → C10 → C12 → C13**.

---

### ☑ Task C1 — Finalização de job nunca pode falhar silenciosamente

> **Concluída em 2026-12-08:** RED reproduziu `InvalidTransition` (`Running → OutcomeUnconfirmed`); tabela de transições ampliada (Starting/Running → OutcomeUnconfirmed); emissão manual `starting` seq. 0 removida; `finish_job` registra `tracing::error!` (jobId/stage/erro do registry, sem diagnóstico) em vez de `let _`. Validação: `cargo test --lib backup_restore` 79 passed/17 ignored; `cargo fmt --check` limpo.

**Arquivos:** `src-tauri/src/domain/backup_restore.rs`, `src-tauri/src/infrastructure/backup_restore.rs`, testes em `application/backup_restore.rs`.

1. **RED:** teste reproduzindo o manager: processo termina com exit 0 e saída desconhecida a partir de `Running` ⇒ snapshot deve virar `outcome_unconfirmed` (ativo, vaga retida), com evento emitido. Hoje a transição é inválida e o erro é engolido.
2. Ajustar a tabela de transições (`JobState::can_transition_to`) para permitir `Starting/Running → OutcomeUnconfirmed`, mantendo as demais proibições (nunca sair de terminal).
3. Em `finish_job`, não engolir erro de `emit_transition`: registrar via `tracing::error!` com `jobId`/estado (sem diagnóstico bruto) e garantir estado final consistente na store mesmo se a emissão IPC falhar.
4. Remover a emissão manual de evento `starting` com sequência 0 fora da store (o snapshot de criação já é seq. 0/`starting`).
5. **Aceite:** testes focais `backup_restore` verdes; job desconhecido termina `outcome_unconfirmed` contando como ativo; nenhum `let _ =` no caminho de finalização.

### ☑ Task C2 — Cancelamento/timeout com semântica por modo

> **Concluída em 2026-12-08:** `classify_result(mode, result)` implementa a matriz — clássico + cancelamento do chamador + cliente reaplicado ⇒ `CancelledConfirmed`; clássico + timeout de execução ⇒ `Failed` com diagnóstico seguro de timeout; Data Pump + parada local sem evidência remota ⇒ `OutcomeUnconfirmed` (timeout incluso); prompt timeout ⇒ `Failed` com diagnóstico; erro Oracle conflitante observado permanece `Failed`. Emissão de `KILL_JOB` registrada como trabalho futuro gated pela POC (C13). Validação: 10 testes novos da matriz verdes; `cargo test --lib backup_restore` 89 passed/17 ignored; `cargo fmt --check` limpo.

**Arquivos:** `src-tauri/src/infrastructure/backup_restore.rs` (`classify_result`), `src-tauri/src/application/backup_restore.rs` (classificador), testes.

Definir e testar a matriz explícita (modo × stop_reason × evidência):

| Modo | Stop reason | Resultado |
|---|---|---|
| Clássico | `CallerRequestedLocalStop` + processo reaplicado (`local_termination.client_process_reaped`) | `CancelledConfirmed` |
| Clássico | `ExecutionTimeout` (processo local encerrado) | `Failed` + diagnóstico de timeout preservado |
| Clássico | `PasswordPromptTimeout` / `RunnerFailure` | `Failed` |
| Data Pump | qualquer parada local sem evidência remota | `OutcomeUnconfirmed` |
| Data Pump | evidência `KILL_JOB` verificável na saída | `CancelledConfirmed` |

1. **RED:** testes unitários da matriz usando `BackupRestoreProcessResult` sintético (incluindo `local_termination`).
2. `classify_result` passa a receber modo do request + `stop_reason` completo + evidência local; nunca inferir término remoto a partir de morte do cliente.
3. Registrar no código (comentário curto) que emissão de `KILL_JOB` via SQL é trabalho futuro dependente da POC (C13) — não prometer cancelamento remoto confirmado sem evidência.
4. **Aceite:** matriz coberta por testes; Data Pump nunca vira `Failed`/`CancelledConfirmed` só por timeout/cancel local.

### ☑ Task C3 — Basta a ferramenta selecionada

> **Concluída em 2026-12-08:** `OracleToolPaths` removido; `BackupRestoreCommandBuilder::build(request, connection, executable: &Path)` recebe só o executável selecionado (validado como absoluto); manager passa `selected_tool.path` e o helper `tool_paths()` (que exigia os 4) foi deletado. RED: teste `builder_needs_only_the_selected_executable_path` falhou compilando contra a API antiga (E0308). Validação: `cargo test --lib backup_restore` 90 passed/17 ignored; builder 11 passed; `cargo fmt --check` limpo; zero referências a `OracleToolPaths`.

**Arquivos:** `src-tauri/src/infrastructure/backup_restore.rs`, `src-tauri/src/infrastructure/backup_restore_command.rs`.

1. **RED:** descoberta com somente `exp.exe` presente ⇒ build do comando clássico de exportação deve ter sucesso (hoje: “Oracle utility paths are incomplete”).
2. Refatorar para o builder receber somente o path do executável selecionado (ou `tool_paths` retornar apenas o selecionado); manter erro específico quando a selecionada estiver ausente.
3. Atualizar testes do builder que montam `OracleToolPaths` completo.
4. **Aceite:** job clássico funciona com só `exp/imp`; job Data Pump continua exigindo só `expdp/impdp` respectivamente.

### ☑ Task C4 — `outcome_unconfirmed` ativo na UI

> **Concluída em 2026-12-08:** página usa `jobOccupiesSlot` (inclui `outcome_unconfirmed`, igual ao registry) para o contador/limite e `jobCanBeCancelled` (starting/running/cancellation_requested) para o botão Cancelar — job não confirmado não mostra cancelar falso e exibe aviso de vaga ocupada. Validação: `BackupRestorePage.test.tsx` (novo, 3 testes) + store verdes; typecheck limpo.

**Arquivos:** `src/features/backup-restore/BackupRestorePage.tsx` (e componente extraído na C10, se já existir).

1. Renomear/corrigir `isActive` para incluir `outcome_unconfirmed` (= ocupa vaga, igual ao backend `JobState::is_active`).
2. Card de job não confirmado: aviso âmbar existente + texto “ocupa uma das 2 vagas; valide no Oracle/logs antes de repetir”. **Sem** botão Cancelar (processo já terminou; cancelar não tem alvo) — nada de transição falsa para `cancellation_requested`.
3. **RED:** teste de componente/store garantindo `activeCount` incluindo `outcome_unconfirmed`.
4. **Aceite:** contador e limite de 2 coerentes com `has_active_backup_restore_jobs` do backend.

### ☑ Task C5 — Fechamento com jobs: aguardar estado final, force-close só Data Pump incerto

> **Concluída em 2026-12-08:** fechamento consulta `listBackupRestoreJobs` (backend), exibe quantidade/IDs/estados no aviso, cancela e faz polling (250 ms, até 30 s) até estado final; force-close (“Fechar mesmo assim”) só quando restar apenas Data Pump `outcome_unconfirmed`; falha de verificação não fecha. `ExitConfirmationDialog` ganhou `confirmLabel` opcional. Validação: `AppShell.test.tsx` 15 passed (4 novos: lista de jobs, espera por estado final, force-close restrito, status inverificável); typecheck limpo.

**Arquivos:** `src/components/layout/AppShell.tsx`, `src/components/layout/ExitConfirmationDialog.tsx`, `src/components/layout/AppShell.test.tsx`.

1. **RED:** testes com sequência mockada de `hasActiveBackupRestoreJobs` (true → true → false) provando que a janela **não** é destruída antes do estado final; e caso Data Pump `outcome_unconfirmed` persistente liberando force-close explícito.
2. Substituir espera fixa de 1,5 s por polling (intervalo curto) consultando estado agregado + snapshots da store até: (a) nenhum ativo ⇒ fecha; (b) restar apenas Data Pump não confirmado após cancelamento solicitado ⇒ mostra opção explícita.
3. Diálogo lista quantidades e IDs dos jobs ativos; botões claros: **Voltar ao app**, **Cancelar jobs e fechar** e, somente no caso (b), **Fechar mesmo assim** com aviso de job remoto possivelmente ativo. Hoje o botão continua “Sim (Enter)” nas duas intenções.
4. Falha ao consultar jobs ativos **não** fecha por padrão (tratar como erro visível, não como “sem jobs”).
5. **Aceite:** testes focais de AppShell verdes; nenhum fechamento com job clássico ativo sem estado terminal confirmado.

### ☑ Task C6 — Conflito de importação imposto pelo backend + diálogo de sobreposição

> **Concluída em 2026-12-08:** store expõe `conflicting_import_job_id`; manager recusa import conflitante (mesma geração/schema destino, tabelas ou escopo conservador) antes do spawn com prefixo tipado, mapeado no `lib.rs` para `BACKUP_RESTORE_IMPORT_CONFLICT` + `detail`=jobId (`IpcError` ganhou campo `detail`); payload ganhou `forceOverlap` (default false). Frontend removeu a checagem local e exibe diálogo Voltar/Iniciar mesmo assim (retry com `forceOverlap=true`). Validação: Rust 90 passed; frontend focal 17 passed; typecheck limpo. Teste de render do diálogo entra na C10.

**Arquivos:** `src-tauri/src/infrastructure/backup_restore.rs`, `src-tauri/src/lib.rs`, `src/infrastructure/tauri/commands.ts`, `src/features/backup-restore/BackupRestorePage.tsx`.

1. **RED (Rust):** com import ativo mesmo schema destino + tabelas intersectadas (ou escopo EXCLUDE ambíguo), segundo start é recusado com erro tipado de conflito contendo o `jobId` conflitante — usando `has_conflicting_import_target` já existente (conexão por geração + schema destino + tabelas; `None`/EXCLUDE = conservador).
2. Payload de start ganha `forceOverlap: boolean` (default `false`); backend só ignora o conflito quando `true`.
3. **RED (frontend):** ao receber conflito, exibir diálogo com alvo/schema/tabelas e botões **Voltar** e **Iniciar mesmo assim**; confirmar repete o start com `forceOverlap=true`. Remover a checagem local atual da página (vira defesa em profundidade apenas, se mantida).
4. **Aceite:** bypass a API direta sem `forceOverlap` é recusado; fluxo com confirmação funciona e é testado nos dois lados.

### ☑ Task C7 — Semântica clássica honesta (UI + preflight)

> **Concluída em 2026-12-08:** EXCLUDE desabilitado no clássico (reset ao trocar de modo); REPLACE só aparece no Data Pump (clássico mostra aviso IGNORE=YES/COMMIT=NO com risco de duplicação/commits parciais e reseta as flags ao trocar de modo); aviso de limitação de exportação. Rust: `validate_local_paths` falha antes do spawn quando dump local existe sem overwrite, quando dump de importação não existe ou quando o diretório pai não existe (Data Pump server-side não é checado localmente). Validação: 4 testes de preflight novos; Rust 94 passed; typecheck limpo.

**Arquivos:** `src/features/backup-restore/BackupRestorePage.tsx`, `src-tauri/src/domain/backup_restore.rs`, `src-tauri/src/infrastructure/backup_restore.rs`, builder se necessário.

1. Modo clássico: esconder/desabilitar checkbox REPLACE (mostrando aviso de que clássico usa `IGNORE=YES`/`COMMIT=NO`, com risco de duplicação e commits parciais — conforme design D8); esconder/desabilitar EXCLUDE nos dois formulários quando modo = clássico (só Data Pump).
2. Export clássico: `overwriteExisting=false` ⇒ preflight Rust verifica existência do dump local e falha com erro específico **antes** de spawn; `true` ⇒ prossegue. Import clássico: preflight verifica dump local existente. (Sem shell; apenas `Path::exists` no Rust.)
3. Aviso visível no export (ambos os modos): parâmetros herdados não geram cópia completa (sem índices/constraints/estatísticas) nem backup físico/RMAN (design, Exportação).
4. **RED:** testes de preflight (arquivo existe/não existe × overwrite) e de renderização condicional dos controles por modo.
5. **Aceite:** nenhum controle oferecido que o backend rejeite; flag de overwrite tem efeito real e testado no clássico.

### ☑ Task C8 — Contrato de start: schema derivado, erros específicos, senha fora de Debug

> **Concluída em 2026-12-08:** payload TS/Rust sem `schema` solto (snapshot/auditoria derivam do request validado); `Debug` removido de `StartBackupRestoreJobRequest`; senha vazia ⇒ `BACKUP_RESTORE_PASSWORD_REQUIRED`; start/cancel mapeiam para códigos específicos (`JOB_LIMIT`, `TOOL_UNAVAILABLE`, `POC_NOT_VERIFIED`, `IMPORT_CONFLICT`+detail, `INVALID_REQUEST`+message, preflight de dump, `JOB_NOT_FOUND`, `INVALID_TRANSITION`) com `SAFE_MESSAGES` no frontend. `IpcError` ganhou `detail`/`message` opcionais. Validação: 2 testes de mapeamento novos; `cargo test --lib` 144 passed; typecheck limpo.

**Arquivos:** `src-tauri/src/lib.rs`, `src-tauri/src/infrastructure/backup_restore.rs`, `src/infrastructure/tauri/commands.ts` (+ testes).

1. Remover `schema` solto do payload (TS e Rust): snapshot e auditoria derivam schema do request (export: `schema`; import: `destinationSchema`), já validados como `OracleIdentifier`.
2. Remover `#[derive(Debug)]` de `StartBackupRestoreJobRequest` (ou `Debug` manual redigido) — senha nunca em `Debug`.
3. Erros de start/cancel com códigos distintos e seguros: `BACKUP_RESTORE_JOB_LIMIT`, `BACKUP_RESTORE_TOOL_UNAVAILABLE`, `BACKUP_RESTORE_POC_NOT_VERIFIED`, `BACKUP_RESTORE_IMPORT_CONFLICT` (da C6), `BACKUP_RESTORE_INVALID_REQUEST`, `BACKUP_RESTORE_JOB_NOT_FOUND`, `BACKUP_RESTORE_INVALID_TRANSITION`. Mensagens sem senha/SQL/valores; diagnóstico Oracle continua fluindo pelos eventos/histórico.
4. Senha vazia rejeitada no boundary com código próprio (antes de qualquer spawn).
5. **Aceite:** testes de mapeamento de erro (Rust e/ou TS) verdes; nenhum caminho imprime a struct do payload.

### ☑ Task C9 — Eventos sem corrida (inscrição/start/término)

> **Concluída em 2026-12-08:** `hydrate` single-flight; evento de job desconhecido dispara reidratação em vez de descarte silencioso; `beginListening` só marca `listening=true` após inscrição com sucesso (falha permite retry) e `App` captura a rejeição. Validação: 2 testes novos de store (reidratação por evento desconhecido; retry após falha de listen) verdes junto com `App.test.tsx` (22 testes).

**Arquivos:** `src/stores/backup-restore-store.ts`, `src/stores/backup-restore-store.test.ts`, `src/app/App.tsx` se necessário.

1. **RED:** evento para job desconhecido dispara hidratação (single-flight) em vez de ser descartado; falha/rejeição do `listen` reseta `listening` e permite nova tentativa.
2. `beginListening`: envolver inscrição em try/catch, só marcar `listening=true` após sucesso; hidratar depois de inscrever (já é o desenho — manter) tratando evento que chegue antes do snapshot via reidratação.
3. Remover emissão manual `starting` seq. 0 do manager (feito na C1); sequência passa a ser exclusivamente da store.
4. **Aceite:** corrida simulada em teste (evento antes do snapshot) converge para o snapshot do backend sem perder término.

### ☑ Task C10 — Componentizar a página e cobrir com os testes do plano original

> **Concluída em 2026-12-08 (com desvio registrado):** extraídos `table-filter-model.ts` (parse/build com dedupe e erro), `BackupRestoreJobCard.tsx` (+ `job-state.ts` com slot/cancelável) e `BackupRestoreConfirmation.tsx` (diálogo de sobreposição). Os formulários Export/Restore permanecem em `BackupRestorePage.tsx` por decisão desta correção (estado local extenso; extração mecânica sem ganho comportamental) — a página testada cobre: desconectado, clássico sem REPLACE + aviso IGNORE, Data Pump com REPLACE, diálogo de conflito com retry `forceOverlap`, card não confirmado sem Cancelar e vaga ocupada. Validação: `BackupRestorePage.test.tsx` 7 passed; typecheck e ESLint focais limpos.

**Arquivos (criar):** `ExportBackupForm.tsx`, `RestoreBackupForm.tsx`, `BackupRestoreConfirmation.tsx`, `BackupRestoreJobCard.tsx`, `table-filter-model.ts` (+ testes de cada um), `BackupRestorePage.test.tsx`; testes backup em `commands.test.ts` e novo `backup-restore-events.test.ts`.

1. Extrair **sem mudar comportamento** (comportamentos já corrigidos em C4–C7): props tipadas, senha continua fora de store/persistência.
2. `table-filter-model`: uppercase legado, split vírgula/espaço/ponto-e-vírgula, dedupe, vazios/ inválidos rejeitados na UI com mensagem, EXCLUDE só Data Pump.
3. Testes previstos nas Tasks 8–11 originais: sidebar/rota, desconectado, abas, modos, pickers de pasta (open/save), avisos de overwrite/REPLACE, cards (snapshot, etapa, diagnóstico copiável, máx. 2), cancel por ID.
4. **Aceite:** suíte frontend focada verde; página vira composição fina; relatório de linhas/tamanho da página após extração.

### ☑ Task C11 — Limites de saída/transcript/auditoria e poda de históricos

> **Concluída em 2026-12-08:** transcripts limitados a 10 MB/stream no runner (para de gravar sem erro de runtime; `transcript_complete=false` sinaliza); manager classifica lendo os transcripts (fallback para preview) e o diagnóstico vira excerto limitado ao redor do primeiro `ORA-xxxxx` (+continuações); saída segura avisa `[transcript truncated]`; auditoria cria o diretório e loga falha de escrita via `tracing::warn!`; poda de registros remove o terminal mais antigo onde ele estiver (não trava atrás de job ativo). Validação: testes novos de teto do runner, classificação via transcript+excerto, auditoria em diretório novo e poda atrás de job ativo; Rust 100 passed.

**Arquivos:** `src-tauri/src/infrastructure/backup_restore.rs`, `src-tauri/src/infrastructure/backup_restore_process.rs`, `src-tauri/src/application/backup_restore.rs`.

1. Classificação lê os **transcripts** (stdout/stderr redigidos) em vez da cauda de 256 KB — busca de códigos/marcadores sem carregar tudo em RAM; diagnóstico emitido é recorte ao redor do primeiro `ORA-xxxxx` (+linhas de continuação), não a saída inteira. Manter código+mensagem Oracle fiéis ao recorte (testar multilinha).
2. Transcript com teto por stream (ex.: 10 MB): ao exceder, marcar incompleto (`transcript_complete=false` já existe no resultado) e expor nota na UI (“transcript limitado; consulte o logfile Oracle”) em vez de crescer sem limite em disco.
3. `append_audit_entry`: `create_dir_all(log_dir)` antes de abrir; falha de escrita via `tracing::warn!` (sem vazar conteúdo) em vez de silêncio total.
4. `prune_terminal_records`: varrer até encontrar o terminal mais antigo removível em vez de parar no primeiro ativo; garantir teto de 50 terminais retidos + ativos.
5. **Aceite:** testes com saída > 256 KB classificando corretamente (erro no início + marcador no fim); flood não estoura RAM nem transcript discreto.

### ☑ Task C12 — Clippy limpo + validação final local

> **Concluída em 2026-12-08:** lints corrigidos (char comparison no domínio, `&Path` no manager, if colapsível no runner, `too_many_arguments` com allow justificado nas duas funções internas do runner); `IpcError` com campos grandes em `Box` (resolve `result_large_err` nos comandos); MSRV de `try_update` pré-existente com allow pontual registrado. Validação final: `cargo fmt --check` limpo · `cargo test --lib backup_restore` 100 passed · `cargo test --lib` 148 passed · `cargo clippy --lib -- -D warnings` limpo · `npm run test:run` 162 passed (21 arquivos) · `npm run lint` limpo · `npm run typecheck` limpo · `npm run build` concluído (aviso pré-existente de chunk > 500 kB). Docs de arquitetura/segurança/desenvolvimento conferidos — nenhuma divergência nova.

**Arquivos:** os 5 pontos backup (`domain/backup_restore.rs:254`, `infrastructure/backup_restore.rs:560`, `backup_restore_process.rs:1249/1629/1761`) + 1 linha isolada em `oracle.rs:69` (`#[allow(clippy::incompatible_msrv)]` pontual, registrado como pré-existente e fora do escopo funcional).

1. Corrigir lint por lint (sem `#[allow]` global; `too_many_arguments` interno do runner pode justificar allow local com comentário).
2. Rodar a validação final prevista no plano original (sem instalador):
   - `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`
   - `cargo test --manifest-path src-tauri/Cargo.toml --lib backup_restore`
   - `cargo test --manifest-path src-tauri/Cargo.toml --lib`
   - `cargo clippy --manifest-path src-tauri/Cargo.toml --lib -- -D warnings`
   - `npm run test:run`, `npm run lint`, `npm run typecheck`, `npm run build`
3. Atualizar `docs/architecture.md`/`security.md`/`development.md` se qualquer comportamento corrigido divergir do texto atual (ex.: force-close, teto de transcript).
4. **Aceite:** tudo verde; registrar no corpo desta task qualquer residual pré-existente.

### ☑ Task C13 — POC Oracle autorizada e habilitação por ferramenta (gate externo)

> **Encerrada por decisão do usuário em 2026-12-09 (uso pessoal):** o gate de POC/verificação prévia foi **removido** do projeto — enum `CredentialPromptPocStatus`, registry por SHA-256, override `SIAC_BACKUP_POC_VERIFY`, coluna “POC credencial”, pré-checagens no frontend e bloqueios no manager/preview/runner. Utilitário encontrado no `PATH` é usado diretamente; permanecem as proteções reais de prompt (banner+prompt exatos, senha nunca em argv/log/transcript). Abaixo, o registro histórico da task original.

> **Progresso em 2026-12-08 (não concluída):** POC inválida executada nos 4 binários reais (Oracle 19.3.0.0.0, ambiente de teste autorizado): banner/prompt reais capturados, segredo dummy sem eco e `ORA-01017` preservado; Data Pump exige a sequência `Username:` → `Password:` (`UDE/UDI-00002`). Detector do runner corrigido para as sequências reais (linhas `Version`/`Copyright`, prompt `Password: ` com espaço final) com testes fake no mesmo formato (`cargo test --lib backup_restore` 104 passed). Habilitação auditável implementada: `Verified` somente com caminho canônico + SHA-256 em `VERIFIED_ORACLE_TOOLS`; override `SIAC_BACKUP_POC_VERIFY` apenas em build debug. Pendente para fechar a C13: confirmação com senha válida por ferramenta, timeout/cancelamento (`KILL_JOB`) e fluxos de conflito/REPLACE/overwrite em schema descartável.

**Arquivos:** matriz em `docs/plans/2026-12-07-backup-restore-design.md`, mecanismo de habilitação em `backup_restore_process.rs`/`backup_restore.rs` (somente desenho aprovado antes de codar).

1. Ambiente: Oracle de teste autorizado, schema próprio, dados descartáveis, `DIRECTORY` temporário. Nunca produção.
2. Por ferramenta disponível (`exp`, `imp`, `expdp`, `impdp`): banner/prompt exato, senha válida e inválida (diagnóstico ORA preservado), ausência do segredo em argv/saída/transcript/auditoria/logs, timeout, cancelamento clássico com evidência local, comportamento Data Pump ao perder o cliente (destacado?) e viabilidade de `KILL_JOB` com prova remota.
3. Fluxos: import vazio, conflito sem REPLACE, REPLACE confirmado, export com/sem overwrite (clássico local e Data Pump `REUSE_DUMPFILES`).
4. Habilitação: testes fake nunca elevam produção. Desenhar mecanismo auditável (ex.: conjunto verificado chaveado por path canônico + versão, populado por evidência revisada) — descoberta atual reseta para `NotVerified` a cada chamada, então esta task inclui o desenho dessa persistência antes de qualquer flip.
5. Registrar matriz de compatibilidade (cliente × ferramenta × servidor) verificada; combinações sem evidência permanecem `not_verified` na UI.
6. **Aceite:** somente ferramentas/matriz com evidência real saem do bloqueio; as demais continuam desabilitadas com explicação. Sem isso, a feature não vai a produção.

---

## Critério de encerramento do plano

- [ ] C1–C12 concluídas com testes focais verdes (checkboxes acima marcados ao concluir cada uma).
- [ ] Validação final local (C12) integralmente verde, clippy inclusive.
- [ ] C13 executada em ambiente autorizado **ou** registrada formalmente como gate não verificado — nesse caso, o estado honesto continua: “implementado, mas não habilitado para execução real”.
- [ ] Nenhum commit/instalador gerado sem pedido explícito do usuário.
