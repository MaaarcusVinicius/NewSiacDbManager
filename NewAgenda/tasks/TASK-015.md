# TASK-015 — E2E, documentação e gates finais

1. **Identificador:** TASK-015
2. **Título:** Fechar o módulo Agenda: E2E nativo do fluxo, atualização de docs e gates completos
3. **Descrição:** (a) Cenário E2E nativo (Selenium/tauri-driver, molde `tests/e2e/run.ps1` + `diagnostics.e2e.mjs`): abrir a Agenda → (se houver senha) desbloquear → criar cliente/profissional → criar compromisso profissional e um pessoal → conferir os dois na consulta unificada → excluir um deles. **Sem** etapas de relatórios (D3) nem de conexão externa (D1). (b) Atualizar `docs/architecture.md` (fluxo IPC/persistência SQLite do módulo, gate de senha) e `docs/security.md` (novos commands, hash da senha do módulo, ausência de login) **no mesmo trabalho**. (c) Atualizar `NewAgenda/README.md` com status por task e desvios (com evidência). (d) Rodar todos os gates.
4. **Justificativa técnica:** padrão de fechamento dos planos em `docs/plans/`; destino cobra paridade command↔capability e docs no mesmo PR.
5. **Referência aos fontes do Agenda:** fluxo de cadastros/agendamento de `02` §5 como roteiro; **decisões D1–D4 prevalecem** sobre o fluxo original onde divergirem (`decisions.md`).
6. **Referência às capturas:** `01` §2 (cadeia da origem) apenas como referência histórica do fluxo original.
7. **Arquivos/componentes no destino:** `tests/e2e/agenda.e2e.mjs`, `docs/architecture.md`, `docs/security.md`, `NewAgenda/README.md` (+ status em `05`/`decisions.md` se algo mudar).
8. **Backend (Rust):** só correções exigidas pelos gates; nenhum feature novo.
9. **Frontend (React):** só correções exigidas pelos gates/E2E.
10. **Dependências:** TASK-007…TASK-012 (013 adiada e 014 cancelada não bloqueiam).
11. **Critérios de aceite:**
    - [ ] E2E do fluxo principal verde (com e sem senha definida, dois cenários ou um com definição no meio);
    - [ ] Gates completos verdes: `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run build`, `cargo test --all-targets --all-features`, `cargo fmt --check`, `cargo clippy -D warnings`;
    - [ ] Docs refletem o código real (commands registrados, hash, SQLite) — conferidos por leitura cruzada, não copiados do plano;
    - [ ] `NewAgenda/README.md` com status final; desvios registrados;
    - [ ] Nenhuma alteração fora de `NewSiacDbManager`.
12. **Cenários de validação:** gates do zero; E2E; diff de docs × commands registrados; `git status` só no destino; grep por texto claro de senha de teste = zero (banco, logs, docs).
13. **Status:** Em andamento
