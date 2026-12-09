# TASK-004 — Adapter de persistência SQLite e auditoria (Rust)

1. **Identificador:** TASK-004
2. **Título:** Implementar o repositório do Agenda em SQLite local com SQL fixo bindado e auditoria de exclusões
3. **Descrição:** Implementar as traits da TASK-003 sobre o **pool SQLite local do app** (SQLx, pool de 1 conexão já existente — sem driver novo, D1): SQL constante bindado p/ CRUD de clientes/profissionais, compromissos (criar/listar por período/tipo/profissional/cliente, consulta de **sobreposição** por profissional+intervalo, excluir), e config. da senha do módulo (ler/gravar hash). Exclusões registram auditoria local JSONL (`agenda-audit.jsonl`: timestamp, entidade, id, resultado — sem valores sensíveis) **antes** de executar; falha de auditoria bloqueia a exclusão (molde DBA). Sem Q20 (`MAX+1`): PK do SQLite.
4. **Justificativa técnica:** D1 + `docs/architecture.md` (SQLite no Rust, nunca no WebView; auditoria em destrutivos); a origem MySQL/FireDAC é referência de campos/queries, não de driver.
5. **Referência aos fontes do Agenda:** campos e semântica de Q1–Q7/Q12–Q16 (`03` §4) adaptados ao modelo D4 (sem slots fixos, sem `usu_id_usuarios`, com início/fim/tipo); FKs `NO ACTION` (`03` §2).
6. **Referência às capturas:** `01` §3.5–§3.9 (listas/campos) — colunas de exibição conferidas com os SELECTs.
7. **Arquivos/componentes no destino:** `src-tauri/src/infrastructure/agenda.rs` (novo) reusando `SqliteDiagnosticsRepository::shared_pool()`/pool do `AppState`; JSONL no log dir.
8. **Backend (Rust):** binds `?` do SQLx; datas/horas como texto ISO (`YYYY-MM-DD HH:MM:SS`) ou tipos do SQLx — **um** formato só, documentado no código, p/ a comparação de sobreposição funcionar; erro do SQLite → DTO tipado (mensagem segura + detalhe sem SQL/valores).
9. **Frontend (React):** nenhuma alteração.
10. **Dependências:** TASK-003. Bloqueia TASK-005.
11. **Critérios de aceite:**
    - [ ] CRUD + sobreposição + excluir compromissos funcionando sobre SQLite real (integração), sem concatenação de valores em SQL;
    - [ ] Excluir cliente/profissional/compromisso grava auditoria; sem auditoria, não exclui;
    - [ ] Excluir cliente/profissional com compromisso falha por FK com erro tipado visível (não genérico silencioso);
    - [ ] Hash da senha do módulo nunca sai do backend (só entra/sai via TASK-009);
    - [ ] `cargo test` verde, sem credencial/SQL com valores em log/auditoria.
12. **Cenários de validação:** sobreposição detectada por consulta (parcial/contida); pessoal sobreposto liberado; CRUD completo; excluir com auditoria indisponível (bloqueado); `agenda-audit.jsonl` sem conteúdo sensível.
13. **Status:** Concluída
