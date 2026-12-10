# NewAgenda — Engenharia reversa do Agenda p/ NewSiacDBManager

Repositório central da engenharia reversa do projeto **Agenda** (Delphi/VCL/MySQL,
`C:\SiacDBManager\Agenda`) e do planejamento da sua reprodução no
**NewSiacDBManager** (React + Tauri + Rust).

> **Fase atual:** implementação concluída (2026-12-09) nas telas sob **Agenda**
> na sidebar — Agendamentos, Clientes e Profissionais — no SQLite local, com a
> senha única do módulo (D1/D2.1/D4). Relatórios seguem adiados (D3); a edição
> de compromissos (D5) foi decidida e implementada no piloto automático de
> 2026-12-09. O projeto Agenda original não foi alterado.
> **TASK-015 concluída em 2026-12-09 (piloto automático):** E2E nativo do fluxo
> principal verde (`tests/e2e/agenda.e2e.mjs`, perfil isolado via
> `NEW_SIAC_DATA_DIR`), docs `architecture.md`/`security.md` atualizadas no
> mesmo trabalho e gates §2 verdes. Desvios registrados em `tasks/TASK-015.md`
> (cenário com definição de senha no meio do fluxo não executado; o caminho
> com senha já definida é exercitado apenas no perfil reaproveitado).

## Objetivo

Compreender fielmente o que existe no Agenda (funcional, técnico e visual),
com rastreabilidade aos fontes, e planejar a adaptação à arquitetura do
NewSiacDbManager — sem inventar regras, sem copiar defeitos (lista em `04` §5).

## Estrutura documental

| Arquivo | Conteúdo | Estado |
|---|---|---|
| [`00-inventory.md`](00-inventory.md) | Inventário: estrutura, stack, ponto de entrada, DB, dependências, artefatos mortos | Concluído (2026-12-09) |
| [`01-visual-analysis.md`](01-visual-analysis.md) | As 11 capturas correlacionadas aos `.dfm`; padrões de UI; lacunas visuais | Concluído (2026-12-09) |
| [`02-functional-analysis.md`](02-functional-analysis.md) | Funcionalidades, fluxos e regras de negócio comprovadas (com "o que não existe") | Concluído (2026-12-09) |
| [`03-technical-analysis.md`](03-technical-analysis.md) | Classes, as 20 queries Q1–Q20, conexão/INI, erros, defeitos codificados | Concluído (2026-12-09) |
| [`04-architecture-mapping.md`](04-architecture-mapping.md) | Origem × destino: reaproveitar/reimplementar/criar; defeitos não portados; decisões D1–D6 | Concluído (2026-12-09) |
| [`decisions.md`](decisions.md) | ADR D1–D6 com as decisões do usuário de 2026-12-09 (SQLite local, senha da Agenda, sem relatórios/login, horário livre) | Concluído (2026-12-09) |
| [`05-implementation-plan.md`](05-implementation-plan.md) | Sequência/grafo das tasks e critério de pronto global | Concluído (2026-12-09) |
| [`tasks/`](tasks/) | Tasks executáveis TASK-001…TASK-015 (13 campos cada) | 001–012 e 015 concluídas; 013 adiada; 014 cancelada |

## Tasks

| ID | Título | Depende de | Status |
|---|---|---|---|
| TASK-001 | ADR — decisões fundacionais D1–D6 | — | Concluída (`decisions.md`) |
| TASK-002 | Schema do destino e migrations | 001 | Concluída |
| TASK-003 | Domínio e Application Rust (Agenda) | 002 | Concluída |
| TASK-004 | Adapter de persistência e auditoria | 003 | Concluída |
| TASK-005 | IPC: commands, capabilities e camada TS | 004 | Concluída |
| TASK-006 | Componentes de formulário e máscaras/validação | 002 | Concluída |
| TASK-007 | Clientes: consulta, cadastro e seletor | 005, 006 | Concluída |
| TASK-008 | Profissionais: cadastro e lista | 005, 006 | Concluída |
| TASK-009 | Senha do módulo Agenda: credencial com hash (D2.1) | 005, 006 | Concluída |
| TASK-010 | Gate de acesso ao menu Agenda (sem login de usuário) | 009 | Concluída |
| TASK-011 | Consulta de agendamentos (grade de slots) | 007, 008 | Concluída |
| TASK-012 | Novo agendamento: wizard e seletor de horário | 007, 008, 011 | Concluída |
| TASK-013 | Relatórios de agendamentos | 011 (+D3) | **Adiada** (D3: fora desta entrega) |
| TASK-014 | Configuração de conexão do Agenda | 003, 005 | **Cancelada** (D1: SQLite local) |
| TASK-015 | E2E, documentação e gates finais | 007–014 | **Concluída** (2026-12-09, piloto automático; desvios registrados) |

## Conclusões-chave (resumo executivo)

- **Origem:** desktop VCL/FireDAC/**MySQL**, 4 tabelas (`clientes`,
  `profissionais`, `usuarios`, `agendamento`), CRUD + agendamento por
  profissional (grade 08:00–17:45) + 3 relatórios FortesReport. Login com
  credencial master hardcoded e senha MD5; `cd_permissao` morta; PK por
  `MAX+1`; sem edição de agendamento, transações, testes ou auditoria.
- **Destino:** já tem o **slot de navegação** `agenda` (placeholder estático,
  sem backend) e a fundação completa (IPC nomeado, `DataGrid`, temas/tokens,
  DPAPI, auditoria JSONL, diagnóstico original de erro, confirmações).
  **Faltam** o schema/dados do Agenda no SQLite local, a senha do módulo
  (hash), componentes de formulário e o domínio de agendamento/calendário.
  Relatórios/PDF ficaram fora por decisão (D3).
- **Não portar (defeitos):** master hardcoded, senha em claro/XOR no INI, MD5,
  `MAX+1`, estado vazado de singletons, exclusão só por DELETE/duplo-clique,
  comparação de datas como texto (lista completa em `04` §5).

## Decisões (TASK-001 concluída — ver `decisions.md`)

| ID | Decisão | Onde |
|---|---|---|
| D1 | **SQLite local** p/ todos os dados do módulo | `decisions.md` |
| D2 | **Sem tela de login**; **D2.1:** recurso p/ criar senha de acesso ao menu Agenda | `decisions.md` |
| D3 | **Não criar relatórios ainda** (TASK-013 adiada) | `decisions.md` |
| D4 | **Horário livre**; compromissos **profissionais e pessoais juntos** | `decisions.md` |
| D5 | Editar agendamento: **implementado no piloto automático** (2026-12-09) | `decisions.md` |
| D6 | CEP externo: **não respondido** (manual, sem integração, até decidir) | `decisions.md` |

## Lacunas registradas (não presumidas)

- Sem capturas de **login** e de **relatórios** — layout só pelos `.dfm` (`01` §6).
- Scripts Oracle da origem sem runtime correspondente — intenção não esclarecida (`00` §5).
- Versão exata do Delphi só com indícios (`00` §1).
- Comportamento concorrente multiestação na origem não tratado no código (`04` §8).
- Dumps de 2025-05-07 são dados de teste — não presumir base de produção (`03` §2).

## Regras deste diretório

1. Toda a documentação da engenharia reversa vive **só aqui** (`NewAgenda/`);
   não criar cópias paralelas em outros diretórios do destino.
2. Toda conclusão indica arquivo/procedimento da origem (rastreabilidade).
3. Credenciais literais **nunca** são transcritas — apenas o mecanismo
   (hardcoded/configurável/presente) e a correção planejada.
4. Atualizar este índice quando uma análise for revisada ou uma task mudar de status.
5. A implementação segue as tasks revisadas por `decisions.md` (D1–D4 decididos; D5/D6 pendentes com tratamento explícito).
