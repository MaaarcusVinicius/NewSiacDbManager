# TASK-001 — ADR: decisões fundacionais D1–D6

> **Concluída em 2026-12-09** — ver [`../decisions.md`](../decisions.md)
> (D1 SQLite local; D2 sem login + D2.1 senha da Agenda; D3 sem relatórios;
> D4 horário livre profissional+pessoal; D5/D6 pendentes com tratamento).

1. **Identificador:** TASK-001
2. **Título:** Registrar as decisões que destravam a implementação do módulo Agenda
3. **Descrição:** Produzir um ADR em `NewAgenda/` (ex.: `NewAgenda/decisions.md` ou ADRs numerados) decidindo D1–D6 de `04-architecture-mapping.md` §6, com alternativas, critérios e consequência arquitetural de cada uma. Nenhum código nesta task.
4. **Justificativa técnica:** D1 muda driver/schema/config; D2 muda sessão/gate/crate de hash; D3 muda dependências de relatório. Codar antes = retrabalho. Ver `04` §6.
5. **Referência aos fontes do Agenda:** diferenças MySQL × Oracle (`Script Banco de dados/MySQL|Oracle`, `03` §2); login/`cd_permissao` morta (`02` §3/§6); `Preview` FortesReport (`02` §8); slots hardcoded (`classe.agendamento.fnc_montar_agenda`); sem UPDATE de agendamento (Q15/Q16); `ACBrCEP` externo (`unit_cliente_cadastro.medt_cepExit`).
6. **Referência às capturas:** nenhuma direta (decisões de arquitetura/segurança); contexto visual em `01` §3.8 (usuários), §3.10 (config. servidor), §4 (relatórios sem captura).
7. **Arquivos/componentes no destino:** apenas documentação (`NewAgenda/`). Impacto futuro: `src-tauri/Cargo.toml` (driver/hash/PDF), `src-tauri/migrations/`, `docs/architecture.md`, `docs/security.md`.
8. **Backend (Rust):** nenhuma alteração de código; registrar crates/features necessárias por decisão (ex.: sqlx `mysql` ou crate MySQL; argon2/bcrypt; crate PDF se D3-PDF).
9. **Frontend (React):** nenhuma alteração; registrar se haverá página de login/gate (D2) e formato de relatório (D3).
10. **Dependências:** nenhuma. **Bloqueia:** TASK-002…TASK-015.
11. **Critérios de aceite:**
    - [ ] ADR criado em `NewAgenda/` cobrindo D1, D2, D3, D4, D5, D6 com decisão + justificativa + alternativa rejeitada;
    - [ ] D1 explicita banco, geração de PK, unicidade de horário e coexistência com a sessão Oracle atual;
    - [ ] D2 explicita se há login/gate, modelo de papéis e o destino de `usu_id_usuarios`/`cd_permissao` se não houver login;
    - [ ] D3 explicita formato de saída (tela/imprimir/PDF/CSV) e dependência nova, se houver;
    - [ ] D4/D5/D6 registrados (preservar constantes da origem é decisão válida, desde que explícita).
12. **Cenários de validação:** revisão do ADR contra `04` §6 (checklist D1–D6 completo); confirmação de que nenhuma decisão foi presumida a partir só de aparência (capturas).
13. **Status:** Concluída
