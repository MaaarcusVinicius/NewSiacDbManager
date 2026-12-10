import { useState } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Database,
  Landmark,
  ListRestart,
  RefreshCw,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataGrid } from "@/components/ui/data-grid";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { AppView } from "@/app/routes";
import {
  getCompanies,
  getCompanyFinancialMovements,
} from "@/infrastructure/tauri/commands";
import type {
  CompanyFinancialMovement,
  CompanyFinancialMovementsFilters,
  CompanySummary,
  FinancialAccountTypeFilter,
  FinancialPeriodDateType,
  FinancialStatusFilter,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";

interface OverviewPageProps {
  onNavigate: (view: AppView) => void;
}

const plannedGoals = [
  {
    icon: ListRestart,
    title: "Limpeza de movimentações",
    description:
      "Preparar rotinas controladas para remover movimentações conforme regras aprovadas.",
  },
  {
    icon: UsersRound,
    title: "Preservação cadastral",
    description:
      "Manter os dados cadastrais protegidos durante os processos de limpeza.",
  },
  {
    icon: Landmark,
    title: "Ajustes financeiros",
    description:
      "Planejar a revisão dos dados financeiros com critérios e conferência.",
  },
] as const;

function displayValue(value: string | null) {
  return value?.trim() || "—";
}

function displayActiveStatus(value: string | null) {
  if (value === "S") return "Ativa";
  if (value === "N") return "Inativa";
  return displayValue(value);
}

function CompanyRow({ company }: { company: CompanySummary }) {
  const selectedCompany = useCompanySelectionStore(
    (state) => state.selectedCompany,
  );
  const selectCompany = useCompanySelectionStore(
    (state) => state.selectCompany,
  );
  const trimmedCompanyId = company.companyId?.trim() || null;
  const isSelected =
    trimmedCompanyId !== null &&
    selectedCompany?.companyId === trimmedCompanyId;

  return (
    <tr className="transition-colors hover:bg-muted/50">
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(company.companyId)}
      </td>
      <td>
        <Badge
          className={
            company.active === "S"
              ? "border-primary/20 bg-primary/10 text-primary"
              : "border-border bg-muted text-muted-foreground"
          }
          variant="outline"
        >
          {displayActiveStatus(company.active)}
        </Badge>
      </td>
      <td className="min-w-56 text-sm font-medium">
        {displayValue(company.legalName)}
      </td>
      <td className="min-w-44 text-sm text-muted-foreground">
        {displayValue(company.tradeName)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(company.employeeCount)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(company.registrationCount)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(company.financialCount)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(company.productCount)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(company.stockQuantity)}
      </td>
      <td>
        {isSelected ? (
          <Badge variant="secondary">Selecionada</Badge>
        ) : (
          <Button
            aria-label={`Selecionar empresa ${displayValue(company.legalName ?? company.tradeName ?? company.companyId)}`}
            disabled={trimmedCompanyId === null}
            onClick={() => selectCompany(company)}
            size="sm"
            variant="outline"
          >
            Selecionar
          </Button>
        )}
      </td>
    </tr>
  );
}

function FinancialMovementRow({
  movement,
}: {
  movement: CompanyFinancialMovement;
}) {
  return (
    <tr className="transition-colors hover:bg-muted/50">
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.accountType)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs">
        {displayValue(movement.documentType)}
      </td>
      <td className="min-w-44 text-sm">{displayValue(movement.clientName)}</td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.documentId)}
      </td>
      <td className="technical-label whitespace-nowrap text-xs tabular-nums">
        {displayValue(movement.orderId)}
      </td>
      <td className="technical-label text-right text-sm tabular-nums">
        {displayValue(movement.titleValue)}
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
    </tr>
  );
}

function FinancialMovementsPanel() {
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
  const selectedCompanyId = selectedCompany?.companyId ?? null;

  // Filtros legados (FUNC 000014): tipo de movimento, status e período por
  // um único tipo de data. Defaults reproduzem a consulta anterior.
  const [accountType, setAccountType] =
    useState<FinancialAccountTypeFilter>("ALL");
  const [status, setStatus] = useState<FinancialStatusFilter>("ALL");
  const [applyPeriod, setApplyPeriod] = useState(false);
  const [periodDateType, setPeriodDateType] =
    useState<FinancialPeriodDateType>("DUE");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [filterError, setFilterError] = useState<string | null>(null);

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
  };

  const movementsQuery = useQuery({
    queryKey: [
      "company-financial-movements",
      connectionRevision,
      selectedCompanyId,
      activeFilters,
    ],
    queryFn: () =>
      getCompanyFinancialMovements(selectedCompanyId ?? "", activeFilters),
    enabled: connection !== null && selectedCompanyId !== null,
    retry: false,
    staleTime: 30_000,
  });

  const handleApplyFilters = (event: FormEvent) => {
    event.preventDefault();
    if (applyPeriod) {
      if (!periodStart || !periodEnd) {
        setFilterError("Informe a data inicial e a data final do período.");
        return;
      }
      if (periodEnd < periodStart) {
        setFilterError(
          "A data final do período deve ser igual ou posterior à inicial.",
        );
        return;
      }
    }
    setFilterError(null);
    void movementsQuery.refetch();
  };

  const movements = movementsQuery.data ?? [];
  const selectedLabel =
    selectedCompany?.legalName ??
    selectedCompany?.tradeName ??
    selectedCompanyId ??
    "—";

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
        <div className="space-y-1">
          <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
            Base Oracle / Financeiro
          </p>
          <CardTitle className="text-xl">
            Movimento financeiro da empresa selecionada
          </CardTitle>
          <CardDescription>
            {selectedCompany
              ? `${selectedLabel} · somente leitura — primeiros 200 títulos por vencimento.`
              : "Somente leitura. Selecione uma empresa na grade acima para consultar os títulos."}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {movementsQuery.isSuccess ? (
            <Badge variant="secondary">
              {movements.length}{" "}
              {movements.length === 1 ? "título" : "títulos"}
            </Badge>
          ) : null}
          {selectedCompany ? (
            <>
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
              <Button
                onClick={clearSelection}
                size="sm"
                variant="ghost"
              >
                Limpar seleção
              </Button>
            </>
          ) : null}
        </div>
      </CardHeader>

      {!selectedCompany ? (
        <p className="p-6 text-sm text-muted-foreground sm:p-8" role="status">
          Nenhuma empresa selecionada. Use “Selecionar” em uma linha da grade
          de empresas para consultar o movimento financeiro dela.
        </p>
      ) : (
        <>
          <form
            className="flex flex-wrap items-end gap-3 border-b border-border/70 px-6 py-4 sm:px-8"
            onSubmit={handleApplyFilters}
          >
            <div className="space-y-2">
              <Label htmlFor="finance-account-type">Tipo de movimento</Label>
              <Select
                id="finance-account-type"
                onChange={(event) =>
                  setAccountType(
                    event.target.value as FinancialAccountTypeFilter,
                  )
                }
                value={accountType}
              >
                <option value="ALL">Todos os títulos</option>
                <option value="RECEIVABLE">Contas a receber</option>
                <option value="PAYABLE">Contas a pagar</option>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="finance-status">Status</Label>
              <Select
                id="finance-status"
                onChange={(event) =>
                  setStatus(event.target.value as FinancialStatusFilter)
                }
                value={status}
              >
                <option value="ALL">Todos</option>
                <option value="OPEN">Abertos</option>
                <option value="SETTLED_OR_CANCELLED">Baixado/Cancelado</option>
                <option value="DISCOUNTED">Descontado</option>
                <option value="EXTENDED">Prorrogado</option>
              </Select>
            </div>
            <div className="flex items-center gap-2 pb-2">
              <input
                checked={applyPeriod}
                id="finance-filter-period"
                onChange={(event) => setApplyPeriod(event.target.checked)}
                type="checkbox"
              />
              <Label htmlFor="finance-filter-period">Filtrar por período</Label>
            </div>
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
            <Button
              disabled={movementsQuery.isFetching}
              size="sm"
              type="submit"
              variant="outline"
            >
              Aplicar filtros
            </Button>
            {filterError ? (
              <p className="text-sm text-destructive" role="alert">
                {filterError}
              </p>
            ) : null}
          </form>

          {movementsQuery.isPending ? (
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
              className="min-w-[1180px]"
            >
              <thead>
                <tr>
                  {[
                    "Tipo",
                    "Tipo doc.",
                    "Cliente",
                    "Documento",
                    "Pedido",
                    "Valor título",
                    "Status",
                    "Cadastro",
                    "Emissão",
                    "Vencimento",
                    "Baixa",
                  ].map((label) => (
                    <th
                      className={`technical-label whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground uppercase ${label === "Valor título" ? "text-right" : ""}`}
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
                    key={`${movement.documentId ?? "titulo"}-${movement.dueDate ?? ""}-${index}`}
                    movement={movement}
                  />
                ))}
              </tbody>
            </DataGrid>
          )}
        </>
      )}
    </Card>
  );
}

export function OverviewPage({ onNavigate }: OverviewPageProps) {
  const connection = useOracleSessionStore((state) => state.connection);
  const connectionRevision = useOracleSessionStore(
    (state) => state.connectionRevision,
  );
  const companiesQuery = useQuery({
    queryKey: ["companies", connectionRevision],
    queryFn: getCompanies,
    enabled: connection !== null,
    retry: false,
    staleTime: 30_000,
  });

  const companies = companiesQuery.data ?? [];
  const connected = connection !== null;

  return (
    <div className="space-y-6">
      <section className="surface-grid relative overflow-hidden rounded-[var(--radius-surface)] border border-primary/15 bg-card px-6 py-7 shadow-sm sm:px-9 sm:py-9">
        <div className="relative z-10 grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)] xl:items-end">
          <div className="max-w-3xl space-y-4">
            <p className="technical-label text-[10px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
              SIAC / Governança de dados
            </p>
            <div className="space-y-3">
              <h1 className="max-w-3xl text-3xl leading-[1.05] font-semibold tracking-[-0.05em] sm:text-4xl xl:text-5xl">
                Limpeza e governança SIAC
              </h1>
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                Uma visão central da base Oracle e das frentes de trabalho para
                limpar movimentações, preservar cadastros e revisar dados
                financeiros com segurança.
              </p>
            </div>
          </div>

          <Card className="relative z-10 border-border/80 bg-card/90 shadow-sm" size="sm">
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardDescription>Estado da sessão</CardDescription>
                <CardTitle className="mt-1 text-base">Conexão Oracle</CardTitle>
              </div>
              <Badge
                className={
                  connected
                    ? "gap-1.5 border-primary/25 bg-primary/10 text-primary"
                    : "gap-1.5 border-border bg-muted/70 text-muted-foreground"
                }
                variant="outline"
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${
                    connected ? "bg-primary" : "bg-muted-foreground/60"
                  }`}
                />
                {connected
                  ? `Conectado · Oracle ${connection.serverVersion}`
                  : "Oracle desconectado"}
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button
                onClick={() => onNavigate("oracle")}
                size="sm"
                variant={connected ? "outline" : "default"}
              >
                {connected ? "Gerenciar conexão" : "Conectar Oracle"}
                <ArrowUpRight aria-hidden="true" />
              </Button>
              <Button
                onClick={() => onNavigate("diagnostics")}
                size="sm"
                variant="ghost"
              >
                Diagnóstico
              </Button>
            </CardContent>
          </Card>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-8 bottom-[-86px] hidden size-64 rounded-full border border-primary/10 sm:block"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-16 bottom-[-44px] hidden size-40 rounded-full border border-primary/10 sm:block"
        />
      </section>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
          <div className="space-y-1">
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Base Oracle / Empresas
            </p>
            <CardTitle className="text-xl">Empresas da base</CardTitle>
            <CardDescription>
              Resumo cadastral, financeiro, de produtos e de estoque.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {companiesQuery.isSuccess ? (
              <Badge variant="secondary">
                {companies.length} {companies.length === 1 ? "empresa" : "empresas"}
              </Badge>
            ) : null}
            <Button
              disabled={!connected || companiesQuery.isFetching}
              onClick={() => void companiesQuery.refetch()}
              size="sm"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={companiesQuery.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
              />
              Atualizar lista
            </Button>
          </div>
        </CardHeader>

        {!connected ? (
          <div
            aria-live="polite"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="status"
          >
            <div>
              <p className="font-medium">Oracle desconectado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Conecte-se ao Oracle para consultar as empresas da base.
              </p>
            </div>
            <Button onClick={() => onNavigate("oracle")} size="sm">
              Conectar Oracle
            </Button>
          </div>
        ) : companiesQuery.isPending ? (
          <div
            aria-live="polite"
            className="p-8 text-sm text-muted-foreground"
            role="status"
          >
            Carregando empresas da base Oracle…
          </div>
        ) : companiesQuery.isError ? (
          <div
            aria-live="assertive"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="alert"
          >
            <p className="text-sm text-destructive">
              {normalizeIpcError(companiesQuery.error)}
            </p>
            <Button
              onClick={() => void companiesQuery.refetch()}
              size="sm"
              variant="outline"
            >
              Tentar novamente
            </Button>
          </div>
        ) : companies.length === 0 ? (
          <p
            aria-live="polite"
            className="p-8 text-sm text-muted-foreground"
            role="status"
          >
            Nenhuma empresa foi encontrada.
          </p>
          ) : (
          <DataGrid
            aria-label="Empresas Oracle"
            className="min-w-[1180px]"
          >
              <thead>
                <tr>
                  <th
                    className="technical-label whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Empresa ID
                  </th>
                  <th
                    className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Ativo
                  </th>
                  <th
                    className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Razão social
                  </th>
                  <th
                    className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Fantasia
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-right text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Qtd. funcionários
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-right text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Qtd. cadastros
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-right text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Qtd. financeiro
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-right text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Qtd. produtos
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-right text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Qtd. estoque
                  </th>
                  <th
                    className="technical-label whitespace-nowrap text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                    scope="col"
                  >
                    Seleção
                  </th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company, index) => (
                  <CompanyRow
                    company={company}
                    key={`${company.companyId ?? "empresa"}-${index}`}
                  />
                ))}
              </tbody>
          </DataGrid>
        )}
      </Card>

      <FinancialMovementsPanel />

      <section aria-labelledby="planned-goals-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Próximas frentes
            </p>
            <h2
              className="mt-1 text-xl font-semibold tracking-[-0.03em]"
              id="planned-goals-title"
            >
              Objetivos do sistema
            </h2>
          </div>
          <Badge variant="outline">Planejamento</Badge>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {plannedGoals.map(({ icon: Icon, title, description }, index) => (
            <Card key={title} size="sm">
              <CardHeader>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="grid size-9 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="technical-label text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                    0{index + 1} / Planejado
                  </span>
                </div>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <Card size="sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardDescription>Ferramentas já disponíveis</CardDescription>
            <CardTitle className="mt-1 text-base">
              Acesso às funções implementadas
            </CardTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => onNavigate("oracle")}
              size="sm"
              variant="outline"
            >
              <Database aria-hidden="true" />
              Prévia de produtos ativos
            </Button>
            <Button
              onClick={() => onNavigate("oracle-dba")}
              size="sm"
              variant="outline"
            >
              <ShieldCheck aria-hidden="true" />
              Gestão DBA Oracle
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-xs leading-5 text-muted-foreground">
            A prévia de produtos é somente leitura. As ações de exclusão de
            usuários DBA têm confirmação e validações de segurança.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
