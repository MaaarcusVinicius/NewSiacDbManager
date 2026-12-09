# TASK-002 — Schema do destino e migrations (SQLite local)

1. **Identificador:** TASK-002
2. **Título:** Criar o schema do módulo Agenda no SQLite local (decisão D1)
3. **Descrição:** Nova migration versionada (3+) no SQLite local (`app_local_data_dir`) com: `clientes` (15 campos de `03` §2, tipos pelo maior comprimento entre script/dump), `profissionais` (4 campos), `agendamentos` **no modelo decidido em D4**: `id` PK gerada pelo banco, `tipo` (`profissional`|`pessoal`), `titulo` (obrigatório p/ pessoal — ⚠️ ver `decisions.md`), `cli_id_cliente`/`pro_id_profissional` FKs **anuláveis**, `inicio`/`fim` DATETIME (horário livre), `ds_obs`. Sem tabela `usuarios` e sem `cd_permissao` (D2). Tabela de configuração do módulo p/ a senha da Agenda (D2.1): ex. `agenda_access(password_hash TEXT NULL, updated_at)` — hash argon2/bcrypt (TASK-009), nunca texto claro. Sem constraint de unicidade de horário (intervalos livres não têm unicidade exata — conflito é regra do service, TASK-003).
4. **Justificativa técnica:** D1 (`decisions.md`); destino já usa SQLite local + migrations (`docs/architecture.md` — Persistência, `schemaVersion` sobe sozinho).
5. **Referência aos fontes do Agenda:** `Script Banco de dados/MySQL/Sql Criação Banco.txt` (l.20-96) + dumps `Dump20250507/` (tipos ampliados). Diferenças p/ a origem (sem `usuarios`, FKs anuláveis, início/fim, tipo/título) vêm de D2/D4, registradas no ADR — não são leitura da origem.
6. **Referência às capturas:** `01` §3.5–§3.9 (campos de cliente/profissional) e §3.2–§3.4 (agendamento da origem, superado por D4).
7. **Arquivos/componentes no destino:** `src-tauri/migrations/<timestamp>_agenda.sql`; não tocar nas migrations 1–2. Ajustar o teste de `schemaVersion` em `src-tauri/src/infrastructure/sqlite.rs` se ele fixar o nº 2.
8. **Backend (Rust):** nenhuma lógica; `MIGRATOR` embute a pasta (padrão atual) e `schemaVersion` passa a 3+.
9. **Frontend (React):** nenhuma alteração.
10. **Dependências:** TASK-001 (concluída — `decisions.md`). Bloqueia TASK-003/004.
11. **Critérios de aceite:**
    - [ ] Tabelas `clientes`/`profissionais`/`agendamentos` + config. da senha criadas com PK/FK/índices; FKs `NO ACTION` sem cascade implícito;
    - [ ] `agendamentos`: `tipo`, `titulo`, FKs anuláveis, `inicio`/`fim` — compromisso pessoal sem cliente/profissional inserível; profissional sem cliente inserível conforme ⚠️ de D4;
    - [ ] PK gerada pelo banco (sem `MAX+1`); tipos = maior comprimento (registrar);
    - [ ] Migration aplicada do zero em SQLite limpo sem erro; nenhum dado pessoal/credencial na migration;
    - [ ] Nenhuma tabela `usuarios`, nenhuma coluna `cd_permissao`/`usu_id_usuarios`.
12. **Cenários de validação:** subir SQLite limpo → migrations → inserir cliente/profissional → inserir compromisso pessoal (sem FKs) e profissional (com profissional, sem cliente) → excluir cliente com compromisso profissional (FK bloqueia).
13. **Status:** Concluída
