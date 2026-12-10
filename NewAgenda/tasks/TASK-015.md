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
    - [x] E2E do fluxo principal verde (perfil limpo, sem senha definida: entra direto, cria profissional/cliente, cria compromisso profissional e um pessoal, confere os dois na consulta unificada e exclui o pessoal com confirmação);
    - [x] Gates completos verdes: `npm run typecheck`, `npm run lint`, `npm run test:run` (204 testes), `npm run build`, `cargo test --all-targets --all-features`, `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings`;
    - [x] Docs refletem o código real (commands registrados, hash, SQLite) — conferidos por leitura cruzada, não copiados do plano;
    - [x] `NewAgenda/README.md` com status final; desvios registrados;
    - [x] Nenhuma alteração fora de `NewSiacDbManager`.
12. **Cenários de validação:** gates do zero; E2E; diff de docs × commands registrados; `git status` só no destino; grep por texto claro de senha de teste = zero (banco, logs, docs).
13. **Status:** Concluída (2026-12-09, piloto automático)

### Desvios registrados (piloto automático, 2026-12-09)

- **Cenário “com senha definida no meio do fluxo” não executado.** O critério
  aceitava “dois cenários ou um com definição no meio”. O E2E principal roda
  no perfil limpo isolado (`NEW_SIAC_DATA_DIR`, criado/removido por
  `tests/e2e/run.ps1`) e entra direto, sem senha. Se um perfil reaproveitado
  já tiver senha, o gate de desbloqueio é exercitado apenas quando a tela de
  bloqueio aparece, usando a credencial de `NEW_SIAC_E2E_AGENDA_PASSWORD`;
  sem ela, o teste falha explicitamente. Definir/alterar a senha via UI com
  envio de e-mail (SMTP) ficou fora por não haver credencial SMTP de teste
  autorizada neste ambiente — não foi simulado nem inventado.
- **Isolamento do perfil:** `LOCALAPPDATA` do processo filho do `tauri-driver`
  não isola o SQLite (o Tauri resolve `%LOCALAPPDATA%\<identifier>` via
  `FOLDERID_LocalAppData`). Foi adicionado o override `NEW_SIAC_DATA_DIR` no
  setup Rust (lido uma vez; ausente/vazia = comportamento padrão), usado só
  pelo runner E2E. `docs/architecture.md` e `docs/security.md` foram
  atualizados no mesmo trabalho.
- **Gates Rust locais exigiram workaround de ambiente (sem alteração de
  código):** `target/debug` local com DLLs de proc-macro travadas
  (`LNK1104`) e um crash do `rustc` (`STATUS_STACK_BUFFER_OVERRUN`) sob
  paralelismo alto. A validação verde foi obtida com
  `CARGO_TARGET_DIR` novo em `%TEMP%` e `CARGO_BUILD_JOBS=2`; nenhum arquivo
  do repositório foi alterado por esse workaround.
- **E2E descoberto durante a escrita:** nome de profissional gravado em
  maiúsculas (como na origem) e filtros `type=date` que não aceitam
  `sendKeys` como texto único — o cenário usa setter nativo + eventos e
  confere as linhas dentro da grade (`Compromissos agendados`), não apenas
  o texto do corpo (os `<select>` de filtro também listam os nomes).
