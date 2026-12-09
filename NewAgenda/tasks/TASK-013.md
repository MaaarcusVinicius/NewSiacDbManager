# TASK-013 — Relatórios de agendamentos

> **Adiada por D3 (2026-12-09):** "Não criar ainda parte de relatórios."
> Mantida como backlog documentado (Q17–Q19 em `03`); não faz parte desta
> entrega e não bloqueia nenhuma outra task.

1. **Identificador:** TASK-013
2. **Título:** Hub e telas dos 3 relatórios (período, cliente, profissional) com total
3. **Descrição:** Página de relatórios com tipo (Período/Cliente/Profissional — habilita/desabilita os campos como na origem), datas inicial/final (calendários; validação por **data tipada** início≤fim — não comparação de texto), seletor de cliente (TASK-007) e combo de profissional, botão para gerar: executa Q17/Q18/Q19 (TASK-005) e exibe `DataGrid`/tabela com as colunas impressas da origem (Período: Data/Hora/Profissional/Cliente/Agendado por; Cliente: Data/Hora/Profissional/Agendado por; Profissional: Data/Hora/Cliente/Agendado por) + total de registros + título do período. Saída final (só tela / imprimir / PDF / CSV-XLSX) conforme **D3** — se D3 incluir PDF/impressão, implementar só o formato decidido (crate/plugin novos são parte desta task, com registro no ADR).
4. **Justificativa técnica:** `02` §8; destino não tem PDF/impressão hoje (`04` §4.5) — por isso D3 é pré-condição.
5. **Referência aos fontes do Agenda:** `unit_relatorios` (`btn_confirmaClick` l.72-189, `cmb_tipo_relatorioCloseUp`), `classe.relatorios` Q17–Q19, DFMs dos 3 `TRLReport` (bandas/títulos/colunas — `03` §6).
6. **Referência às capturas:** nenhuma (lacuna `01` §6 — sem imagem de relatório; layout só pelos `.dfm`).
7. **Arquivos/componentes no destino:** `src/features/agenda/ReportsPage.tsx` (+ componentes de resultado), commands read-only da TASK-005; dependência/formatador de D3 se aplicável.
8. **Backend (Rust):** nenhum command novo além dos read-only da TASK-005; se D3=PDF no Rust, geração no adapter/service desta task (sem senha/SQL no preview, molde backup).
9. **Frontend (React):** página acima; estados carregando/vazio ("nenhum agendamento no período")/erro; total sempre visível quando há resultado.
10. **Dependências:** TASK-011 + D3 (TASK-001). 
11. **Critérios de aceite:**
    - [ ] Os 3 modos geram as colunas exatas de `02` §8 com "Agendado por" (`DS_USUARIO`);
    - [ ] Período invertido e seleção ausente em modo cliente/profissional são rejeitados com erro por campo (a origem tolerava id 0 — **não** reproduzir, `04` §5);
    - [ ] Total confere com o nº de linhas; vazio apresenta mensagem explícita;
    - [ ] Formato de saída = D3 (tela/imprimir/PDF/CSV) funcionando ou explicitamente fora, conforme ADR;
    - [ ] Testes Vitest/Rust verdes.
12. **Cenários de validação:** período com lançamentos conhecidos (conferir ordem data/hora e total); modo cliente sem selecionar (bloqueio); período vazio; datas invertidas (`05/01/2026` × `03/01/2026` — o bug de texto da origem reprovaria certo por acidente; aqui deve reprovar por data tipada).
13. **Status:** Adiada
