# TASK-014 — Configuração de conexão do Agenda

> **Cancelada por D1 (2026-12-09):** todos os dados ficam no SQLite local —
> não há servidor/conexão externa a configurar. O diagnóstico do SQLite já
> existe na página Diagnóstico técnico do app.

1. **Identificador:** TASK-014
2. **Título:** Tela de configuração da conexão do módulo Agenda (teste + salvar com DPAPI, sem mostrar senha)
3. **Descrição:** Página/formulário "Configuração do servidor" do módulo **conceitualmente** equivalente à origem (servidor/caminho, porta, base, login, senha), mas pelo mecanismo do destino: campos do banco de D1, botão **Testar conexão** (command nomeado que tenta conectar sem persistir), **Salvar** (credencial cifrada DPAPI reaproveitando `secret_protection.rs`/padrão de conexões salvas ou serviço paralelo do Agenda) e status da conexão atual **sem exibir senha** (nem atual, nem salva). Senha digitada é transitória (`Zeroizing`), limpa do estado após salvar/testar. Se D1 for SQLite local, esta task vira só "status/caminho do banco local" (sem servidor/senha) — registrar no ADR.
4. **Justificativa técnica:** `02` §9 (fluxo) com correções de `04` §5 (INI/XOR e senha em claro **não** portados); o destino já tem o molde completo em `saved_oracle_connections`.
5. **Referência aos fontes do Agenda:** `unit_configurarServidor` (2 painéis, `btn_confirmaClick` l.84-123), `classe.conexao` (INI, `fnc_conectar_banco_dados`) — como **contra-exemplo** de armazenamento/exibição.
6. **Referência às capturas:** `01` §3.10 (dois painéis; senha atual visível na foto — **não reproduzir**; valores omitidos).
7. **Arquivos/componentes no destino:** `src/features/agenda/ConnectionSettingsPage.tsx` (ou seção da página Agenda), commands da TASK-005 p/ testar/salvar/status, migration da TASK-002 se houver tabela de config. própria, `src-tauri/src/infrastructure/secret_protection.rs` (reuso).
8. **Backend (Rust):** ciclo de vida da conexão do Agenda **separado** do pool Oracle (não reutilizar `generation`/sessão Oracle); connect serializado, falha mantém a conexão anterior (molde Oracle); erro de conexão preservado no detalhe.
9. **Frontend (React):** formulário com estados (testando/ok/erro); nunca pré-preencher senha salva; guardar só via command.
10. **Dependências:** TASK-003 (service de conexão), TASK-005 (IPC) + D1.
11. **Critérios de aceite:**
    - [ ] Testar conexão válida/inválida apresenta sucesso/erro com diagnóstico do banco, sem salvar;
    - [ ] Salvar persiste só o BLOB DPAPI (se aplicável); listagem/status **nunca** expõem senha;
    - [ ] Reiniciar o app reconecta pela config. salva (se D1/MySQL-Oracle) sem digitar a senha;
    - [ ] Senha não aparece em log/auditoria/preview em nenhum caminho (grep/teste);
    - [ ] Testes verdes nos dois lados.
12. **Cenários de validação:** salvar com servidor errado (erro claro, nada persistido); salvar correto → reiniciar → reconectar; tentar ler a config. pela UI/DB e confirmar ausência de texto claro; trocar de usuário Windows (DPAPI de outro perfil falha com mensagem p/ salvar de novo — molde `docs/security.md`).
13. **Status:** Cancelada
