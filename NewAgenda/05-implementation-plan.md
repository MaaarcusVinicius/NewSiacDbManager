# 05 — Plano de implementação (sequência das tasks)

> **Pré-condição cumprida:** TASK-001 concluída em [`decisions.md`](decisions.md)
> (2026-12-09): D1 SQLite local; D2 sem login + senha do menu Agenda; D3 sem
> relatórios nesta entrega; D4 horário livre profissional+pessoal; D5/D6
> pendentes com tratamento explícito (sem edição; CEP manual).
> **Neste plano:** nenhuma task de código foi executada.

## 1. Grafo de dependências

```text
TASK-001  ADR D1–D6 (decisões)                                      [CONCLUÍDA]
   │
   ├─► TASK-002  Schema do destino + migrations
   │      │
   │      ├─► TASK-003  Domínio + Application (Rust)
   │      │      │
   │      │      ├─► TASK-004  Adapter de persistência + auditoria
   │      │      │      │
   │      │      │      └─► TASK-005  IPC (commands/capabilities/commands.ts)
   │      │      │
   │      │      └─► TASK-014  Configuração de conexão — CANCELADA (D1)
   │      │
   │      └─► TASK-006  Componentes de formulário + máscaras/validação (FE)
   │             │
   │             ├─► TASK-007  Clientes (página + seletor)
   │             ├─► TASK-008  Profissionais (página)
   │             ├─► TASK-009  Senha da Agenda (hash) ──► TASK-010 Gate do menu
   │             ├─► TASK-011  Consulta unificada (profissional+pessoal)
   │             ├─► TASK-012  Novo compromisso livre (profissional/pessoal)
   │             └─► TASK-013  Relatórios — ADIADA (D3, fora desta entrega)
   │
   └─► TASK-015  E2E + docs architecture/security + gates finais (sem 013/014)
```

TASK-011 depende de TASK-007/008 (seletores/listas) e TASK-010 (gate).
TASK-012 depende de TASK-007/008/011. TASK-013 (adiada, D3) só seria retomada
com o domínio de agendamento estável.

## 2. Ordem lógica e justificativa

1. **Decidir antes de codar (001):** banco alvo, login, relatórios, horário
   comercial, edição, CEP externo (`04` §6). O ADR é barato e destrava todo o resto.
2. **Schema (002):** SQLite local (D1): tabelas a partir de `03` §2 (tipos pelo
   maior comprimento), PKs do banco (nunca `MAX+1`), modelo de compromisso de
   D4 (tipo, início/fim livres, FKs anuláveis), sem `usuarios` (D2).
3. **Backend em camadas (003→004→005):** mesmo passo-a-passo de `docs/plans/`
   (domínio→application→adapter→IPC) e dos moldes `get_companies`/`create_oracle_user`.
4. **Base de formulário (006)** antes das páginas: hoje não há
   `ui/input|select|textarea|label` — criá-los uma vez, no padrão de tokens,
   evita retrabalho em cada cadastro.
5. **Cadastros simples antes do fluxo (007/008):** clientes e profissionais são
   pré-requisitos dos seletores do compromisso profissional.
6. **Senha e gate (009→010)** antes das páginas do módulo: sem senha abre
   direto; com senha, o gate protege o menu Agenda (autoridade no backend).
7. **Compromissos (011→012):** primeiro a consulta unificada, depois o
   formulário de criação livre (profissional ou pessoal).
8. **Fora desta entrega:** relatórios (013 adiada, D3) e configuração de
   conexão (014 cancelada, D1).
9. **E2E/docs/gates (015)** fecha o ciclo, atualizando `docs/architecture.md`
   e `docs/security.md` no mesmo trabalho (padrão dos planos existentes).

## 3. Critério de pronto global (todas as tasks de código)

- `npm run typecheck`, `npm run lint`, `npm run test:run` (com testes novos
  colocalizados), `npm run build`;
- `cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features`,
  `cargo fmt --check`, `cargo clippy … -D warnings` (gates de `docs/development.md`);
- nenhum SQL/credencial no WebView; diagnóstico do banco preservado até o
  diálogo copiável; nenhuma operação destrutiva sem confirmação + revalidação
  no Rust + auditoria;
- nenhum comportamento de `04` §5 (defeitos não portados) reintroduzido.

## 4. Índice de tasks

| ID | Título | Depende de | Status |
|---|---|---|---|
| TASK-001 | ADR — decisões fundacionais D1–D6 | — | **Concluída** |
| TASK-002 | Schema SQLite local e migrations | 001 | Concluída |
| TASK-003 | Domínio e Application Rust (Agenda) | 002 | Concluída |
| TASK-004 | Adapter SQLite e auditoria | 003 | Concluída |
| TASK-005 | IPC: commands, capabilities e camada TS | 004 | Concluída |
| TASK-006 | Componentes de formulário e máscaras/validação | 002 | Concluída |
| TASK-007 | Clientes: consulta, cadastro e seletor | 005, 006 | Concluída |
| TASK-008 | Profissionais: cadastro e lista | 005, 006 | Concluída |
| TASK-009 | Senha da Agenda: credencial com hash (D2.1) | 005, 006 | Concluída |
| TASK-010 | Gate de acesso ao menu Agenda | 009 | Concluída |
| TASK-011 | Consulta unificada (profissional+pessoal) | 007, 008, 010 | Concluída |
| TASK-012 | Novo compromisso livre | 007, 008, 011 | Concluída |
| TASK-013 | Relatórios de agendamentos | 011 | **Adiada (D3)** |
| TASK-014 | Configuração de conexão do Agenda | 003, 005 | **Cancelada (D1)** |
| TASK-015 | E2E, documentação e gates finais | 007–012 | Concluída (2026-12-09, piloto automático) |

Detalhe executável de cada uma em `tasks/TASK-XXX.md`.
