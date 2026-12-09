# TASK-003 — Domínio e Application Rust (Agenda)

1. **Identificador:** TASK-003
2. **Título:** Criar domínio/ports/services do módulo Agenda em Rust, com as regras decididas (D4)
3. **Descrição:** Em `src-tauri/src/domain/agenda.rs` e `src-tauri/src/application/agenda.rs` (traits `AgendaRepository` por entidade, DTOs `Serialize camelCase`, enums de erro, `AgendaService<R>`): regras de clientes/profissionais como em `02` §4–§5 (obrigatórios efetivos, normalizações) **mais o modelo D4**: compromisso com `tipo` profissional|pessoal, `inicio`/`fim` livres (fim ≥ início), título obrigatório p/ pessoal, cliente/profissional conforme tipo (⚠️ `decisions.md`), e **sobreposição** como regra de conflito: mesmo profissional com intervalos sobrepostos bloqueia; pessoal não bloqueia nem é bloqueado (leitura adotada de D4, revisável). Senha do módulo: regras de definição/verificação ficam na Application (hash na infra/service dedicado da TASK-004/009 — a Application só orquestra os casos de uso: definir (sem senha prévia ou com a atual), verificar, alterar, remover).
4. **Justificativa técnica:** padrão em camadas do destino (`docs/architecture.md`); D4 substitui a regra de slot fixo da origem (`fnc_validar_agendamento`/`fnc_montar_agenda` viram referência histórica — ver `02` §7).
5. **Referência aos fontes do Agenda:** `classe.clientes/profissionais/agendamento.pas` (campos/validações de `03` §5); `02` §4.3/§5/§10.1 p/ obrigatórios. `usuarios`/`fnc_valida_login` **não** entram (D2).
6. **Referência às capturas:** `01` §3.5–§3.9 (rótulos/campos) — sem deduzir regra só da imagem; layout de agendamento da origem (`01` §3.2–§3.4) superado por D4.
7. **Arquivos/componentes no destino:** `src-tauri/src/domain/agenda.rs` + `mod.rs`; `src-tauri/src/application/agenda.rs` + `mod.rs`; campo em `AppState` (`lib.rs`), construído no `setup` de `run()`, reusando o pool SQLite local existente.
8. **Backend (Rust):** traits `impl Future + Send`; validações deste arquivo no service; erros tipados por entidade com mensagem segura pt-BR (+ detalhe do SQLite quando houver, sem SQL/valores — molde `errors.ts`).
9. **Frontend (React):** nenhuma alteração nesta task.
10. **Dependências:** TASK-002. Paralela à TASK-006. Bloqueia TASK-004/005.
11. **Critérios de aceite:**
    - [ ] Ports/DTOs/erros compilam sem SQL no código (SQL só na TASK-004); sem nenhum conceito de login de usuário/papéis;
    - [ ] Testes unitários com fake: obrigatórios, normalizações, compromisso pessoal sem FKs, profissional sem cliente, `fim < início` rejeitado, sobreposição do mesmo profissional (bloqueia) × profissionais diferentes (libera) × pessoal sobreposto (libera);
    - [ ] Nenhuma regra inventada além das de D4 registradas no ADR (sem unicidade de CPF/login, sem data passada, etc. — `02` §11);
    - [ ] `cargo test` do módulo verde.
12. **Cenários de validação:** sobreposição parcial/total/contida (bloqueia p/ mesmo profissional); intervalos encostados (`fim` de um = `inicio` de outro — definir e testar a convenção, proposto: não é sobreposição); pessoal no mesmo horário de profissional (libera); título ausente em pessoal (rejeita).
13. **Status:** Concluída
