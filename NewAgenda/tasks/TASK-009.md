# TASK-009 — Senha do módulo Agenda: credencial com hash (D2.1)

1. **Identificador:** TASK-009
2. **Título:** Criar/alterar/verificar/remover a senha única de acesso ao menu Agenda
3. **Descrição:** Substituindo o antigo CRUD de usuários (cancelado por D2): adicionar crate de hash (argon2 recomendado; **nunca MD5/texto claro**) em `src-tauri/Cargo.toml` e implementar no service/adapter: **definir** senha (quando não há senha definida; ou com a atual p/ trocar), **verificar** (desbloqueia a sessão em memória do backend — TASK-010), **alterar** (exige a atual + nova) e **remover/desativar** (exige a atual; ⚠️ confirmar em `decisions.md`). O hash fica na tabela de config. da TASK-002; nenhum hash/senha trafega de volta ao React (só `defined: boolean` e resultados). Sem recuperação de senha nesta entrega (risco registrado no ADR e avisado na tela da TASK-010).
4. **Justificativa técnica:** D2.1 (`decisions.md`); destino não tem crate de hash hoje (verificado em `04` §1) — dependência nova explícita, com versão fixada no `Cargo.lock`.
5. **Referência aos fontes do Agenda:** **nenhum comportamento portado** — a origem tinha login de usuários com MD5 + master hardcoded (`02` §3), ambos rejeitados em `04` §5/D2. Esta task existe só pela decisão D2.1 do usuário.
6. **Referência às capturas:** nenhuma (a origem não tem equivalente; `01` §3.8 mostra o cadastro de usuários antigo, superado).
7. **Arquivos/componentes no destino:** `src-tauri/Cargo.toml` (+lock), service/adapter das TASK-003/004 (casos de uso da senha), tabela da TASK-002.
8. **Backend (Rust):** hash com salt por senha (formato PHC da crate), verificação em tempo constante da crate; bloquear definição duplicada sem a atual; zerar buffers transitórios (`Zeroizing` onde aplicável, padrão existente).
9. **Frontend (React):** nenhum componente nesta task (a tela é a TASK-010); commands TS entram pela TASK-005.
10. **Dependências:** TASK-002 (tabela), TASK-003/004 (service/adapter), TASK-005 (IPC). Pode andar junto à TASK-010.
11. **Critérios de aceite:**
    - [ ] Definir/verificar/alterar/remover funcionando; verificar com senha errada rejeita;
    - [ ] No SQLite só existe o hash (PHC); grep no banco/arquivos por a senha de teste em texto claro = zero;
    - [ ] Nenhum MD5, nenhuma credencial padrão/master no código;
    - [ ] Testes Rust dos casos de uso verdes.
12. **Cenários de validação:** definir → verificar (ok/erro) → alterar com atual errada (rejeita) × certa (troca) → remover (volta a `defined:false`) → definir de novo; reiniciar o app (hash persiste, sessão de desbloqueio **não**).
13. **Status:** Concluída
