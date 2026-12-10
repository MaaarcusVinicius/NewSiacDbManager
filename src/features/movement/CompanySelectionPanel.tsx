import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { getCompanies } from "@/infrastructure/tauri/commands";
import type { CompanySummary } from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";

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
    </tr>
  );
}

interface CompanySelectionPanelProps {
  onConnectOracle?: (() => void) | undefined;
}

export function CompanySelectionPanel({
  onConnectOracle,
}: CompanySelectionPanelProps) {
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
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
        <div className="space-y-1">
          <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
            Base Oracle / Empresas
          </p>
          <CardTitle className="text-xl">Empresas da base</CardTitle>
          <CardDescription>
            Selecione a empresa antes de consultar os títulos financeiros.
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
          <Button onClick={() => onConnectOracle?.()} size="sm">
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
                Seleção
              </th>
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
  );
}
