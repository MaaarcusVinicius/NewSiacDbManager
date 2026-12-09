# TASK-005 — IPC: commands, capabilities e camada TypeScript

1. **Identificador:** TASK-005
2. **Título:** Expor o módulo Agenda pelos commands nomeados do Tauri e pelos wrappers TS
3. **Descrição:** Commands finos em `lib.rs`: clientes (listar/buscar por nome-ou-endereço, salvar, excluir), profissionais (listar, salvar, excluir), compromissos (criar, listar por filtros/período, excluir), e **senha do módulo** (`agenda_password_status` → `{defined}`, `set_agenda_password`, `verify_agenda_password`, `change/remove` conforme TASK-009) — **sem nenhum command de login de usuário**. Registro no `generate_handler!` + permissão `allow-<nome>` em `capabilities/default.json`. TS: DTOs espelhados + wrappers em `commands.ts`; erros novos em `errors.ts` (`SAFE_MESSAGES` p/ título; detalhe sem SQL/valores). Regra de gate: os commands de dados do Agenda exigem o módulo **desbloqueado** no backend quando houver senha definida (verificação da TASK-010) — o backend é a autoridade, não a UI.
4. **Justificativa técnica:** fronteira única de IPC + paridade testada (`src-tauri/tests/tauri_command_permissions.rs`); D1/D2 (`decisions.md`).
5. **Referência aos fontes do Agenda:** operações de `03` §5/Q1–Q16 adaptadas (sem login/usuários/relatórios); confirmação de exclusão na UI (tasks de página), revalidação no service.
6. **Referência às capturas:** nenhuma direta; ações/rótulos em `01` §3.
7. **Arquivos/componentes no destino:** `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`, `src/infrastructure/tauri/commands.ts`, `src/infrastructure/tauri/errors.ts` (+ testes).
8. **Backend (Rust):** delegação ao `AgendaService`; estado "desbloqueado" em memória no `AppState` (só processo); args tipados, nenhum SQL/fragmento/caminho vindo do WebView.
9. **Frontend (React):** só `infrastructure/tauri/` nesta task.
10. **Dependências:** TASK-004. Bloqueia TASK-007…012.
11. **Critérios de aceite:**
    - [ ] Paridade command↔capability verde com os commands novos;
    - [ ] Com senha definida e módulo bloqueado, commands de dados falham no backend com código tipado; após `verify` correto, funcionam;
    - [ ] `commands.test.ts` assevera args exatos e que nenhum hash/senha volta ao TS (só `defined`/resultado);
    - [ ] Nenhum `invoke` fora de `commands.ts`; gates TS/Rust verdes.
12. **Cenários de validação:** listar clientes bloqueado sem desbloquear (falha) × desbloqueado (ok); senha errada em `verify` (rejeita, continua bloqueado); remover permissão temporariamente → teste de paridade falha.
13. **Status:** Concluída
