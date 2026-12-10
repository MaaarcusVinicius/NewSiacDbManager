# Filtros legados da consulta financeira (FUNC 000014) — especificação

**Status:** especificada em 2026-12-09 (Issue #3, parte “especificação”).
**Origem:** `docs/legacy-migration-assessment.md` (FUNC 000014) e
`Fontes/Classe.MovimentoFinanceiro.pas` (`CarregarMovimentoFinanceiro`,
linhas 199–297) + `Fontes/uViewMain.pas` (`btn_processarFinanceiroClick`,
linhas 1757+) + `Fontes/uViewMain.dfm` (radio groups da aba financeira).
**Pré-requisito:** consulta atual `get_company_financial_movements(companyId)`
(`docs/plans/2026-12-09-company-selection-financial-readonly.md`), que hoje
filtra somente por empresa, sem tipo/status/período e com teto fixo de 200.

Esta especificação **não implementa** os filtros. Ela define o comportamento
esperado a partir do legado, sem presumir comportamento não documentado,
para a Issue de implementação seguinte.

## 1. Evidência no legado

### 1.1 Controles e índices (`uViewMain.dfm`)

A chamada é `CarregarMovimentoFinanceiro(grid, vGbl_Empresa_id,
rg_tipoCrCp.ItemIndex, rg_selecionarStatusExcluir.ItemIndex,
rg_filtroPeriodoFinanceiro.ItemIndex)` (`uViewMain.pas:1764-1770`).

| Controle | Caption (DFM) | ItemIndex | Opções (DFM) |
|---|---|---|---|
| `rg_tipoCrCp` | “Tipo Movimento - Títulos” | 0 (default) | 0 “Todos Títulos”; 1 “Contas a Receber”; 2 “Contas a Pagar” |
| `rg_selecionarStatusExcluir` | “Status dos Títulos” | 0 (default) | 0 “Todos”; 1 “Abertos”; 2 “Baixado/Cancelado”; 3 “Descontado”; 4 “Prorrogado” |
| `rg_filtroPeriodoFinanceiro` | “Filtro por Período” | 0 (default) | 0 “Não filtrar por Período”; 1 “Filtrar por Período” |

O grupo “Período para Exclusão/Alteração” traz 4 checkboxes com pares de
datas: cadastro, emissão, vencimento e baixa. Os checkboxes são mutuamente
exclusivos por handler (`HandleCheckBoxClick`,
`Classe.MovimentoFinanceiro.pas:118-123`): marcar um desmarca os outros.
Só o tipo de data marcado fica com os campos de data habilitados
(`AtualizarMaskEdits`, linhas 138–141).

### 1.2 SQL gerado (`CarregarMovimentoFinanceiro`, linhas 207–294)

Base fixa:

```sql
SELECT F.EMPRESA_ID, F.TIPO_CONTA, F.TIPO_DOC, F.CADASTRO_ID,
       F.COMPL_CADASTRO_ID AS COMPL,
       NVL(NVL(C.FANTASIA, C.RAZAO_SOCIAL), 'CADASTRO NÃO ENCONTRADO') AS CLIENTE,
       F.DOCUMENTO_ID, F.PEDIDO_ID, F.VLR_TITULO, F.STATUS,
       TRUNC(F.DT_CADASTRAMENTO) AS DT_CADASTRAMENTO,
       F.DT_EMISSAO, F.DT_VENCTO, F.DT_BAIXA, F.ROWID
  FROM FINANCEIRO F, CADASTROS C
 WHERE F.CADASTRO_ID = C.CADASTRO_ID (+)
   AND F.COMPL_CADASTRO_ID = C.COMPL_CADASTRO_ID (+)
   AND F.EMPRESA_ID = :vEMPRESA_ID
```

- **Tipo de conta** (`ATipoContaIndex`, linhas 231–235):
  `0` → `AND F.TIPO_CONTA IN ('CR','CP')`;
  `1` → `AND F.TIPO_CONTA = 'CR'`;
  `2` → `AND F.TIPO_CONTA = 'CP'`.
  Índice fora de 0–2 não adiciona predicado.
- **Status** (`AStatusIndex`, linhas 238–243; o `case` começa em 1, então
  `0`/“Todos” não adiciona predicado):
  `1` → `AND F.STATUS = 'A'`; `2` → `AND F.STATUS IN ('B','C')`;
  `3` → `AND F.STATUS = 'D'`; `4` → `AND F.STATUS = 'P'`.
  O rótulo “Abertos” (índice 1), “Baixado/Cancelado” (2), “Descontado” (3) e
  “Prorrogado” (4) vem do DFM; o significado dos códigos `A/B/C/D/P` em si
  **não** está documentado no código — a especificação preserva os códigos
  como estão e não inventa semântica nova.
- **Período** (só quando `AFiltroPeriodoIndex = 1`, linhas 246–292):
  - Nenhum checkbox marcado → `MessageDlg('Selecione pelo menos um tipo de
    data.')` e `Exit` (nenhuma consulta).
  - Percorre os checkboxes na ordem 0→3 (cadastro, emissão, vencimento,
    baixa) e usa **o primeiro marcado com datas válidas**:
    `AND F.<coluna> BETWEEN :pDataIni AND :pDataFim`, com `BREAK` — somente
    um tipo de data por consulta.
  - Nenhum par válido → `MessageDlg('Informe uma data inicial e final
    válidas.')` e `Exit`.
- **Ordenação:** `ORDER BY F.DT_VENCTO` (linha 294). Sem teto de linhas —
  o `DataGrid` legado recebe tudo.

### 1.3 O que o legado faz com o resultado (fora do escopo dos filtros)

`btn_processarFinanceiroClick` (`uViewMain.pas:1772-1792`) desabilita os
botões de excluir/alterar quando o dataset vem vazio. A escrita (alteração/
exclusão em lote, FUNC 000014 escrita) **não** faz parte desta
especificação nem da consulta atual.

## 2. Comportamento esperado (para a Issue de implementação)

### 2.1 Contrato do comando

Estender `get_company_financial_movements` com filtros opcionais tipados,
mantendo o SQL fixo no adapter Rust (§3 do `AGENTS.md`). Proposta de
contrato (a Issue de implementação confirma nomes finais):

```ts
type FinancialAccountTypeFilter = "ALL" | "RECEIVABLE" | "PAYABLE";
type FinancialStatusFilter = "ALL" | "A" | "B_C" | "D" | "P";
type FinancialPeriodFilter =
  | { apply: false }
  | {
      apply: true;
      dateType: "REGISTRATION" | "ISSUE" | "DUE" | "SETTLEMENT";
      startDate: string; // YYYY-MM-DD
      endDate: string;   // YYYY-MM-DD
    };

getCompanyFinancialMovements(
  companyId: string,
  filters?: {
    accountType?: FinancialAccountTypeFilter;
    status?: FinancialStatusFilter;
    period?: FinancialPeriodFilter;
  },
): Promise<CompanyFinancialMovement[]>
```

- Defaults (omissão) = comportamento atual: todos os tipos, todos os
  status, sem período, teto de 200, ordenação por vencimento.
- O frontend nunca monta SQL nem envia predicados literais: envia apenas
  enums tipados e datas; o adapter Rust deriva os predicados fixos.

### 2.2 Mapeamento filtro → predicado (adapter Rust)

| Filtro | Valor | Predicado fixo no adapter |
|---|---|---|
| `accountType` | `ALL` (default) | `AND F.TIPO_CONTA IN ('CR','CP')` |
| | `RECEIVABLE` | `AND F.TIPO_CONTA = 'CR'` |
| | `PAYABLE` | `AND F.TIPO_CONTA = 'CP'` |
| `status` | `ALL` (default) | *(nenhum)* |
| | `A` | `AND F.STATUS = 'A'` |
| | `B_C` | `AND F.STATUS IN ('B','C')` |
| | `D` | `AND F.STATUS = 'D'` |
| | `P` | `AND F.STATUS = 'P'` |
| `period` | `apply=false` (default) | *(nenhum)* |
| | `apply=true` | `AND F.<DT_CADASTRAMENTO\|DT_EMISSAO\|DT_VENCTO\|DT_BAIXA> BETWEEN :ini AND :fim` (um único tipo por consulta, como no legado) |

Validação no boundary Rust (antes de qualquer SQL):

- `startDate`/`endDate` no formato `YYYY-MM-DD`, datas reais de calendário;
  `endDate >= startDate`. Inválidas → erro tipado
  `ORACLE_INVALID_PERIOD` (mensagem segura no frontend; nenhum acesso ao
  banco).
- `period.apply=true` sem `dateType`/datas → mesmo erro tipado (equivalente
  moderno aos dois `MessageDlg` de validação do legado, linhas 259/288).
- `accountType`/`status` fora dos enums → erro tipado
  `ORACLE_INVALID_FILTER` (nunca montar predicado a partir de texto livre).
- Empresa continua validada por `normalize_company_id`
  (`ORACLE_INVALID_COMPANY_ID`), sem acesso ao banco quando inválida.

### 2.3 Semântica de datas — decisão registrada

O legado compara `F.DT_* BETWEEN :ini AND :fim` com binds `TDateTime`
(meia-noite), ou seja, o limite superior exclui qualquer hora do dia final
para colunas com componente de hora (a menos que o oracle armazene só
datas — não verificado). Para não presumir:

- **Critério explícito da implementação:** adotar comparação por dia
  (`TRUNC(F.<coluna>) BETWEEN :ini AND :fim`) **ou** reproduzir o
  `BETWEEN` cru do legado — a escolha é registrada na Issue de
  implementação com base na POC (#3, parte executada): se as colunas
  `DT_*` forem `DATE` puro no Oracle, as duas formas são equivalentes e a
  dúvida desaparece.
- Até lá, nenhum comportamento é presumido como “correto”.

### 2.4 Teto de linhas e ordenação

- Manter o teto atual de 200 linhas (`ROWNUM <= :2`) e a ordenação por
  `DT_VENCTO` — a consulta atual já é limitada; remover o teto para
  reproduzir o legado exigiria decisão separada (risco de scan grande no
  WebView) e fica **fora** desta especificação.

### 2.5 UI (Movimento / Financeiro)

> Atualização de 2026-12-10: o painel saiu da Home para o menu
> **Movimento → Financeiro** (pai `movement`, filha `movement-financial`),
> com **Movimentação** (`movement-history`) ao lado. A tela reproduz o
> layout legado da foto: configuração dos títulos, configuração de créditos,
> Processar/Excluir/Alterar/Excluir Créditos/Atenção e grade com
> `COMPL`/`ROWID`. Exclusão e alteração em lote são transacionais, com
> confirmação e auditoria em `financial-audit.jsonl`; créditos usam DELETE
> por empresa/período (nunca o `TRUNCATE` total do legado).

- Controles de filtro no painel “Movimento financeiro da empresa
  selecionada”: tipo de movimento (Todos/Receber/Pagar), status
  (Todos/Abertos/Baixado-Cancelado/Descontado/Prorrogado — mesmos rótulos
  do DFM), “filtrar por período” com um único tipo de data
  (cadastro/emissão/vencimento/baixa) e datas inicial/final.
- Sem empresa selecionada, nenhum filtro dispara consulta (comportamento
  atual preservado). Alterar filtro com empresa selecionada reconsulta.
- Estados vazio/carregando/erro preservados; erro de validação de filtro
  exibido como mensagem segura; erros Oracle preservam código e mensagem
  originais (§6 do `AGENTS.md`), sem SQL/binds/credenciais.

## 3. Critérios de aceite da Issue de implementação

- [x] Filtros de tipo/status/período correspondem 1:1 aos predicados do
      legado (matriz da §2.2 coberta por testes focais Rust + frontend).
- [x] Defaults reproduzem exatamente a consulta atual (sem filtro).
- [x] Período inválido/ausente é rejeitado no boundary sem acesso ao banco.
- [x] Nenhum SQL, identificador dinâmico ou texto livre do frontend chega
      ao adapter; predicados derivam só dos enums tipados.
- [x] Erros Oracle preservados com código/mensagem originais (§6).
- [x] Validação §2 verde (npm + cargo) registrada no PR.

**Implementação (2026-12-09, piloto automático, Issue #3):** contrato
`get_company_financial_movements(companyId, filters?)` com enums tipados
(`ALL|RECEIVABLE|PAYABLE`, `ALL|OPEN|SETTLED_OR_CANCELLED|DISCOUNTED|EXTENDED`,
período com um único tipo de data). Decisão da §2.3: comparação por dia
(`TRUNC(F.<col>) BETWEEN TO_DATE(...) AND TO_DATE(...)`), registrada aqui
porque a POC executada não confirmou os tipos das colunas `DT_*`; se forem
`DATE` puro, é equivalente ao `BETWEEN` cru do legado. Erros tipados
`ORACLE_INVALID_FILTER`/`ORACLE_INVALID_PERIOD` no boundary, incidentes
mapeados em `saved_oracle_connections.rs` como `InvalidConnectionDetails`
(inalcançáveis naquele fluxo). Gate pendente inalterado: POC em Oracle real
autorizado (Issue #3) — fora do escopo desta implementação.

## 4. Fora do escopo

- POC em Oracle real autorizada (parte executada da Issue #3 — depende de
  base/conta indicada pelo usuário; inclui confirmar tipos das colunas
  `FINANCEIRO.DT_*` para fechar a decisão da §2.3).
- Escrita financeira (000014 escrita), limpeza de movimento (000013),
  autorização por ação (000018), login SOAP (000001).
- Remoção do teto de 200 linhas.

## 5. Referências

- `Fontes/Classe.MovimentoFinanceiro.pas:188-297`
- `Fontes/uViewMain.pas:1757-1770`
- `Fontes/uViewMain.dfm` — `rg_tipoCrCp`, `rg_selecionarStatusExcluir`,
  `rg_filtroPeriodoFinanceiro`
- `docs/plans/2026-12-09-company-selection-financial-readonly.md`
- `docs/legacy-migration-assessment.md` — FUNC 000014
