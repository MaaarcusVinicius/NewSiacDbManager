import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileX2,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataGrid } from "@/components/ui/data-grid";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import {
  alterCompanyFinancialMovements,
  deleteCompanyFinancialCredits,
  deleteCompanyFinancialMovements,
  getCompanyFinancialMovements,
} from "@/infrastructure/tauri/commands";
import type {
  CompanyFinancialMovement,
  CompanyFinancialMovementsFilters,
  FinancialAccountTypeFilter,
  FinancialDocumentIdMode,
  FinancialPeriodDateType,
  FinancialStatusFilter,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useToastStore } from "@/stores/toast-store";

type FinancialProcedure = "delete" | "alter";
type FinancialAction = "delete-titles" | "alter-titles" | "delete-credits" | null;

const PAGE_SIZE = 50;

function displayValue(value: string | null) {
  return value?.trim() || "—";
}

function validatePeriod(
  enabled: boolean,
  start: string,
  end: string,
): string | null {
  if (!enabled) return null;
  if (!start || !end) return "Informe a data inicial e a data final do período.";
  if (end < start) {
    return "A data final do período deve ser igual ou posterior à inicial.";
  }
  return null;
}

function FinancialMovementRow({
  movement,
}: {
  movement: CompanyFinancialMovement;
}) {
  return (
    <tr className="transition-colors hover:bg-muted/50">
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.companyId)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.accountType)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.documentType)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.registrationId)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.complementId)}
      </td>
      <td className="min-w-44 text-sm">{displayValue(movement.clientName)}</td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.documentId)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(movement.titleValue)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.orderId)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.status)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.registrationDate)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.issueDate)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.dueDate)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.settlementDate)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.rowId)}
      </td>
    </tr>
  );
}

export function FinancialMovementsPanel() {
  const connection = useOracleSessionStore((state) => state.connection);
  const connectionRevision = useOracleSessionStore(
    (state) => state.connectionRevision,
  );
  const selectedCompany = useCompanySelectionStore(
    (state) => state.selectedCompany,
  );
  const clearSelection = useCompanySelectionStore(
    (state) => state.clearSelection,
  );
  const showToast = useToastStore((state) => state.showToast);
  const selectedCompanyId = selectedCompany?.companyId ?? null;

  const [accountType, setAccountType] =
    useState<FinancialAccountTypeFilter>("ALL");
  const [status, setStatus] = useState<FinancialStatusFilter>("ALL");
  const [applyPeriod, setApplyPeriod] = useState(false);
  const [periodDateType, setPeriodDateType] =
    useState<FinancialPeriodDateType>("DUE");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [page, setPage] = useState(1);
  const [procedure, setProcedure] = useState<FinancialProcedure>("delete");
  const [clearOrderId, setClearOrderId] = useState(false);
  const [clearOurNumber, setClearOurNumber] = useState(false);
  const [alterDocumentId, setAlterDocumentId] = useState(false);
  const [documentIdText, setDocumentIdText] = useState("");
  const [documentIdMode, setDocumentIdMode] =
    useState<FinancialDocumentIdMode>("SUFFIX");
  const [deleteCredits, setDeleteCredits] = useState(false);
  const [filterCreditsByPeriod, setFilterCreditsByPeriod] = useState(false);
  const [creditStart, setCreditStart] = useState("");
  const [creditEnd, setCreditEnd] = useState("");
  const [filterError, setFilterError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<FinancialAction>(null);
  const [isWriting, setIsWriting] = useState(false);

  const activeFilters: CompanyFinancialMovementsFilters = {
    accountType,
    status,
    period: applyPeriod
      ? {
          dateType: periodDateType,
          startDate: periodStart.trim(),
          endDate: periodEnd.trim(),
        }
      : null,
    page,
    pageSize: PAGE_SIZE,
  };

  const titlesPeriodError = validatePeriod(
    applyPeriod,
    periodStart.trim(),
    periodEnd.trim(),
  );

  // Voltar para a primeira página sempre que empresa/filtros mudam (o
  // ajuste durante a renderização evita buscar a página antiga com o
  // filtro novo antes do reset).
  const filterKey = JSON.stringify([
    selectedCompanyId,
    accountType,
    status,
    applyPeriod,
    periodDateType,
    periodStart.trim(),
    periodEnd.trim(),
  ]);
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey);
    setPage(1);
  }

  const movementsQuery = useQuery({
    queryKey: [
      "company-financial-movements",
      connectionRevision,
      selectedCompanyId,
      activeFilters,
    ],
    queryFn: () =>
      getCompanyFinancialMovements(selectedCompanyId ?? "", activeFilters),
    enabled:
      connection !== null &&
      selectedCompanyId !== null &&
      titlesPeriodError === null,
    retry: false,
    staleTime: 30_000,
  });

  const movements = movementsQuery.data?.items ?? [];
  const totalCount = movementsQuery.data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  // Se o total encolher (ex.: após excluir títulos da última página),
  // volta para a última página válida e busca essa página. Só com a
  // query em sucesso: durante o carregamento de uma página nova o total
  // ainda não chegou e não deve clampá-la de volta.
  useEffect(() => {
    if (movementsQuery.isSuccess && page > totalPages) {
      setPage(totalPages);
    }
  }, [movementsQuery.isSuccess, page, totalPages]);
  const writableRowIds = movements
    .map((movement) => movement.rowId?.trim())
    .filter((rowId): rowId is string => Boolean(rowId));
  const selectedLabel =
    selectedCompany?.legalName ??
    selectedCompany?.tradeName ??
    selectedCompanyId ??
    "—";

  const handleProcess = (event: FormEvent) => {
    event.preventDefault();
    const periodError = validatePeriod(applyPeriod, periodStart, periodEnd);
    if (periodError) {
      setFilterError(periodError);
      return;
    }
    setFilterError(null);
    void movementsQuery.refetch();
  };

  const alterationSummary = [
    clearOrderId ? "remover o vínculo do PEDIDO" : null,
    clearOurNumber ? "remover o vínculo NOSSO NÚMERO" : null,
    alterDocumentId
      ? `${documentIdMode === "PREFIX" ? "prefixar" : "sufixar"} "${documentIdText.trim()}" no DOCUMENTO_ID`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  const hasAlterationOption =
    clearOrderId || clearOurNumber || (alterDocumentId && documentIdText.trim().length > 0);

  const handleConfirmAction = async () => {
    if (!selectedCompanyId || !pendingAction || isWriting) return;

    setIsWriting(true);
    try {
      if (pendingAction === "delete-titles") {
        const result = await deleteCompanyFinancialMovements(
          selectedCompanyId,
          writableRowIds,
        );
        showToast({
          title: "Títulos excluídos",
          description: `${result.affectedRows} registro(s) excluído(s).`,
        });
      } else if (pendingAction === "alter-titles") {
        const result = await alterCompanyFinancialMovements(
          selectedCompanyId,
          writableRowIds,
          {
            clearOrderId,
            clearOurNumber,
            documentIdText: alterDocumentId ? documentIdText.trim() : null,
            documentIdMode: documentIdMode,
          },
        );
        showToast({
          title: "Títulos alterados",
          description: `${result.affectedRows} alteração(ões) aplicada(s).`,
        });
      } else {
        const periodError = validatePeriod(
          filterCreditsByPeriod,
          creditStart,
          creditEnd,
        );
        if (periodError) {
          setFilterError(periodError);
          setPendingAction(null);
          return;
        }
        const result = await deleteCompanyFinancialCredits(
          selectedCompanyId,
          filterCreditsByPeriod
            ? {
                dateType: "REGISTRATION",
                startDate: creditStart.trim(),
                endDate: creditEnd.trim(),
              }
            : null,
        );
        showToast({
          title: "Créditos excluídos",
          description: `${result.deletedCredits} crédito(s) excluído(s).`,
        });
      }
      setPendingAction(null);
      await movementsQuery.refetch();
    } catch (error) {
      setPendingAction(null);
      setFilterError(normalizeIpcError(error));
      showToast({
        title: "Falha na operação financeira",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsWriting(false);
    }
  };

  const confirmation =
    pendingAction === "delete-titles"
      ? {
          title: "Excluir títulos",
          description: `Deseja realmente excluir ${movements.length} título(s) desta página da empresa ${selectedLabel}? Os registros vinculados em FINANCEIRO_FLUXO também serão removidos. A operação é transacional e auditada.`,
          confirmLabel: "Excluir títulos",
        }
      : pendingAction === "alter-titles"
        ? {
            title: "Alterar títulos",
            description: `Aplicar ${alterationSummary} em ${movements.length} título(s) desta página da empresa ${selectedLabel}? A operação é transacional e auditada.`,
            confirmLabel: "Aplicar alterações",
          }
        : pendingAction === "delete-credits"
          ? {
              title: "Excluir créditos",
              description: filterCreditsByPeriod
                ? `Excluir os créditos da empresa ${selectedLabel} no período informado? Os movimentos vinculados também serão removidos. A operação é transacional e auditada.`
                : `Excluir todos os créditos da empresa ${selectedLabel}? Esta é uma exclusão ampla, sem filtro de período, e será auditada.`,
              confirmLabel: "Excluir créditos",
            }
          : null;

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/70">
          <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
            Configuração Base para Exclusão dos Títulos
          </p>
          <CardTitle className="text-xl">
            Configuração dos títulos financeiros
          </CardTitle>
          <CardDescription>
            {selectedCompany
              ? `${selectedLabel} · consulta somente leitura paginada (50 títulos por página).`
              : "Selecione uma empresa para processar os títulos."}
          </CardDescription>
        </CardHeader>

        {!selectedCompany ? (
          <p className="p-6 text-sm text-muted-foreground sm:p-8" role="status">
            Nenhuma empresa selecionada. Use “Selecionar” em uma linha da grade
            de empresas para consultar o movimento financeiro dela.
          </p>
        ) : (
          <form className="space-y-5 p-6 sm:p-8" onSubmit={handleProcess}>
            <div className="grid gap-5 xl:grid-cols-2">
              <fieldset className="space-y-4 rounded-[var(--radius-surface)] border border-border/70 p-4">
                <legend className="px-1 text-sm font-medium">Tipo Movimento - Títulos</legend>
                <div className="flex flex-wrap gap-5 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      checked={accountType === "ALL"}
                      name="finance-account-type"
                      onChange={() => setAccountType("ALL")}
                      type="radio"
                    />
                    Todos Títulos
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      checked={accountType === "RECEIVABLE"}
                      name="finance-account-type"
                      onChange={() => setAccountType("RECEIVABLE")}
                      type="radio"
                    />
                    Contas à Receber
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      checked={accountType === "PAYABLE"}
                      name="finance-account-type"
                      onChange={() => setAccountType("PAYABLE")}
                      type="radio"
                    />
                    Contas à Pagar
                  </label>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <fieldset className="space-y-2 rounded-[var(--radius-surface)] border border-border/70 p-3">
                    <legend className="px-1 text-sm font-medium">Status dos Títulos</legend>
                    {(
                      [
                        ["ALL", "Todos"],
                        ["OPEN", "Abertos"],
                        ["SETTLED_OR_CANCELLED", "Baixado/Cancelado"],
                        ["DISCOUNTED", "Descontado"],
                        ["EXTENDED", "Prorrogado"],
                      ] as const
                    ).map(([value, label]) => (
                      <label className="flex items-center gap-2 text-sm" key={value}>
                        <input
                          checked={status === value}
                          name="finance-status"
                          onChange={() => setStatus(value)}
                          type="radio"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>

                  <fieldset className="space-y-3 rounded-[var(--radius-surface)] border border-border/70 p-3">
                    <legend className="px-1 text-sm font-medium">Filtro por Período</legend>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        checked={!applyPeriod}
                        name="finance-period-mode"
                        onChange={() => setApplyPeriod(false)}
                        type="radio"
                      />
                      Não filtrar por Período
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        checked={applyPeriod}
                        name="finance-period-mode"
                        onChange={() => setApplyPeriod(true)}
                        type="radio"
                      />
                      Filtrar por Período
                    </label>
                    <div className="space-y-2">
                      <Label htmlFor="finance-period-type">Tipo de data</Label>
                      <Select
                        disabled={!applyPeriod}
                        id="finance-period-type"
                        onChange={(event) =>
                          setPeriodDateType(
                            event.target.value as FinancialPeriodDateType,
                          )
                        }
                        value={periodDateType}
                      >
                        <option value="REGISTRATION">Cadastramento</option>
                        <option value="ISSUE">Emissão</option>
                        <option value="DUE">Vencimento</option>
                        <option value="SETTLEMENT">Baixa</option>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor="finance-period-start">Data inicial</Label>
                        <Input
                          disabled={!applyPeriod}
                          id="finance-period-start"
                          onChange={(event) => setPeriodStart(event.target.value)}
                          type="date"
                          value={periodStart}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="finance-period-end">Data final</Label>
                        <Input
                          disabled={!applyPeriod}
                          id="finance-period-end"
                          onChange={(event) => setPeriodEnd(event.target.value)}
                          type="date"
                          value={periodEnd}
                        />
                      </div>
                    </div>
                  </fieldset>
                </div>

                <fieldset className="space-y-3 rounded-[var(--radius-surface)] border border-border/70 p-3">
                  <legend className="px-1 text-sm font-medium">Tipo Procedimento</legend>
                  <div className="flex flex-wrap gap-5 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        checked={procedure === "delete"}
                        name="finance-procedure"
                        onChange={() => setProcedure("delete")}
                        type="radio"
                      />
                      Deletar Movimento
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        checked={procedure === "alter"}
                        name="finance-procedure"
                        onChange={() => setProcedure("alter")}
                        type="radio"
                      />
                      Alterar Movimento
                    </label>
                  </div>
                </fieldset>

                <fieldset className="space-y-3 rounded-[var(--radius-surface)] border border-border/70 p-3">
                  <legend className="px-1 text-sm font-medium">Opções para Alterações</legend>
                  <div className="space-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        checked={clearOrderId}
                        disabled={procedure !== "alter"}
                        onChange={(event) => setClearOrderId(event.target.checked)}
                        type="checkbox"
                      />
                      Remover vínculo do PEDIDO nos Títulos
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        checked={clearOurNumber}
                        disabled={procedure !== "alter"}
                        onChange={(event) => setClearOurNumber(event.target.checked)}
                        type="checkbox"
                      />
                      Remover vínculo NOSSO NÚMERO dos Títulos
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        checked={alterDocumentId}
                        disabled={procedure !== "alter"}
                        onChange={(event) => setAlterDocumentId(event.target.checked)}
                        type="checkbox"
                      />
                      Alterar número do DOCUMENTO_ID
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
                    <div className="space-y-2">
                      <span className="text-sm font-medium">Adicionar Texto</span>
                      <div className="flex gap-4 text-sm">
                        <label className="flex items-center gap-2">
                          <input
                            checked={documentIdMode === "SUFFIX"}
                            disabled={procedure !== "alter" || !alterDocumentId}
                            name="finance-document-mode"
                            onChange={() => setDocumentIdMode("SUFFIX")}
                            type="radio"
                          />
                          Sufixo
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            checked={documentIdMode === "PREFIX"}
                            disabled={procedure !== "alter" || !alterDocumentId}
                            name="finance-document-mode"
                            onChange={() => setDocumentIdMode("PREFIX")}
                            type="radio"
                          />
                          Prefixo
                        </label>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="finance-document-text">Texto Adicional</Label>
                      <Input
                        disabled={procedure !== "alter" || !alterDocumentId}
                        id="finance-document-text"
                        onChange={(event) => setDocumentIdText(event.target.value)}
                        placeholder="Ex.: 01E"
                        value={documentIdText}
                      />
                      <p className="text-xs text-muted-foreground" role="status">
                        Exemplo: DOC atual{" "}
                        <strong>1234/01</strong> + texto <strong>X</strong> ={" "}
                        {documentIdMode === "PREFIX" ? "X 1234/01" : "1234/01 X"}
                      </p>
                    </div>
                  </div>
                </fieldset>

              </fieldset>

              <fieldset className="space-y-4 self-start rounded-[var(--radius-surface)] border border-border/70 p-4">
                <legend className="px-1 text-sm font-medium">
                  Configuração Base para Exclusão dos Créditos
                </legend>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    checked={deleteCredits}
                    onChange={(event) => setDeleteCredits(event.target.checked)}
                    type="checkbox"
                  />
                  Excluir créditos do sistema
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    checked={filterCreditsByPeriod}
                    disabled={!deleteCredits}
                    onChange={(event) => setFilterCreditsByPeriod(event.target.checked)}
                    type="checkbox"
                  />
                  Filtrar por Período
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="finance-credit-start">Data inicial</Label>
                    <Input
                      disabled={!deleteCredits || !filterCreditsByPeriod}
                      id="finance-credit-start"
                      onChange={(event) => setCreditStart(event.target.value)}
                      type="date"
                      value={creditStart}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="finance-credit-end">Data final</Label>
                    <Input
                      disabled={!deleteCredits || !filterCreditsByPeriod}
                      id="finance-credit-end"
                      onChange={(event) => setCreditEnd(event.target.value)}
                      type="date"
                      value={creditEnd}
                    />
                  </div>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  Sem período, a exclusão abrange todos os créditos da empresa
                  selecionada. Com período, usa a data de cadastramento.
                </p>
                <Button
                  disabled={!deleteCredits || isWriting}
                  onClick={() => setPendingAction("delete-credits")}
                  type="button"
                  variant="destructive"
                >
                  <Trash2 aria-hidden="true" />
                  Excluir Créditos
                </Button>
              </fieldset>
            </div>

            {filterError ? (
              <p className="text-sm text-destructive" role="alert">
                {filterError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
              <Button disabled={movementsQuery.isFetching} type="submit">
                <Play aria-hidden="true" />
                Processar
              </Button>
              <Button
                disabled={
                  procedure !== "delete" ||
                  movements.length === 0 ||
                  writableRowIds.length === 0 ||
                  isWriting
                }
                onClick={() => setPendingAction("delete-titles")}
                type="button"
                variant="destructive"
              >
                <FileX2 aria-hidden="true" />
                Excluir Títulos
              </Button>
              <Button
                disabled={
                  procedure !== "alter" ||
                  movements.length === 0 ||
                  writableRowIds.length === 0 ||
                  !hasAlterationOption ||
                  isWriting
                }
                onClick={() => setPendingAction("alter-titles")}
                type="button"
                variant="outline"
              >
                <Pencil aria-hidden="true" />
                Alterar Títulos
              </Button>
              <span className="ml-auto flex items-center gap-2 text-sm text-warning">
                <AlertTriangle aria-hidden="true" className="size-4" />
                Atenção
              </span>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              As ações atuam somente sobre os títulos exibidos. Excluir remove
              também os vínculos em FINANCEIRO_FLUXO; alterar/limpar atua por
              ROWID. Todas as gravações são transacionais, confirmadas e
              auditadas.
            </p>
          </form>
        )}
      </Card>

      {selectedCompany ? (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
            <div className="space-y-1">
              <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                Títulos Listados
              </p>
              <CardTitle className="text-xl">
                Movimento financeiro da empresa selecionada
              </CardTitle>
              <CardDescription>
                {selectedLabel} · {PAGE_SIZE} títulos por página por
                vencimento.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {movementsQuery.isSuccess ? (
                <Badge variant="secondary">
                  {totalCount}{" "}
                  {totalCount === 1 ? "título" : "títulos"}
                </Badge>
              ) : null}
              <Button
                disabled={movementsQuery.isFetching}
                onClick={() => void movementsQuery.refetch()}
                size="sm"
                variant="outline"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={movementsQuery.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
                />
                Atualizar títulos
              </Button>
              <Button onClick={clearSelection} size="sm" variant="ghost">
                Limpar seleção
              </Button>
            </div>
          </CardHeader>

          {titlesPeriodError ? (
            <p className="p-8 text-sm text-muted-foreground" role="status">
              {titlesPeriodError}
            </p>
          ) : movementsQuery.isPending ? (
            <p className="p-8 text-sm text-muted-foreground" role="status">
              Carregando movimento financeiro da empresa selecionada…
            </p>
          ) : movementsQuery.isError ? (
            <div
              aria-live="assertive"
              className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
              role="alert"
            >
              <p className="text-sm text-destructive">
                {normalizeIpcError(movementsQuery.error)}
              </p>
              <Button
                onClick={() => void movementsQuery.refetch()}
                size="sm"
                variant="outline"
              >
                Tentar novamente
              </Button>
            </div>
          ) : movements.length === 0 ? (
            <p className="p-8 text-sm text-muted-foreground" role="status">
              Nenhum título financeiro encontrado para a empresa selecionada.
            </p>
          ) : (
            <DataGrid
              aria-label="Movimento financeiro da empresa selecionada"
              className="min-w-[1580px]"
            >
              <thead>
                <tr>
                  {[
                    "Empresa ID",
                    "Tipo",
                    "Tipo doc.",
                    "Cadastro ID",
                    "Compl.",
                    "Cliente",
                    "Documento",
                    "Valor título",
                    "Pedido",
                    "Status",
                    "Cadastro",
                    "Emissão",
                    "Vencimento",
                    "Baixa",
                    "ROWID",
                  ].map((label) => (
                    <th
                      className={`technical-label whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground uppercase ${label === "Valor título" || label === "Pedido" ? "text-right" : ""}`}
                      key={label}
                      scope="col"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {movements.map((movement, index) => (
                  <FinancialMovementRow
                    key={`${movement.rowId ?? movement.documentId ?? "titulo"}-${index}`}
                    movement={movement}
                  />
                ))}
              </tbody>
            </DataGrid>
          )}

          {movementsQuery.isSuccess && totalCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 sm:px-6">
              <p className="text-xs text-muted-foreground" role="status">
                {(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, totalCount)} de {totalCount}{" "}
                títulos
              </p>
              <div className="flex items-center gap-2">
                <Button
                  aria-label="Página anterior"
                  disabled={currentPage <= 1 || movementsQuery.isFetching}
                  onClick={() => setPage(currentPage - 1)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <ChevronLeft aria-hidden="true" />
                  Anterior
                </Button>
                <span aria-live="polite" className="text-sm tabular-nums">
                  Página {currentPage} de {totalPages}
                </span>
                <Button
                  aria-label="Próxima página"
                  disabled={
                    currentPage >= totalPages || movementsQuery.isFetching
                  }
                  onClick={() => setPage(currentPage + 1)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Próxima
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {confirmation ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel={confirmation.confirmLabel}
          description={confirmation.description}
          onCancel={() => !isWriting && setPendingAction(null)}
          onConfirm={() => void handleConfirmAction()}
          title={confirmation.title}
        />
      ) : null}
    </div>
  );
}
