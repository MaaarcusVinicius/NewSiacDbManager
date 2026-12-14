import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CompanySelectionPanel } from "@/features/movement/CompanySelectionPanel";
import {
  getCompanies,
  type CompanySummary,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";

export interface CompanyOperationsContext {
  company: CompanySummary;
  companies: CompanySummary[];
}

interface CompanyOperationsShellProps {
  title: string;
  description: string;
  onConnectOracle?: (() => void) | undefined;
  children: (context: CompanyOperationsContext) => ReactNode;
}

function displayValue(value: string | null | undefined) {
  return value?.trim() || "—";
}

function CurrentCompanyField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
        {label}
      </dt>
      <dd
        className={
          mono
            ? "technical-label mt-1 truncate text-sm"
            : "mt-1 truncate text-sm"
        }
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Shared shell of the legacy company screens (Troca Empresa / Deleta
 * Empresa): disconnected and no-selection states, the highlighted selected
 * company banner and the read-only current-company data — mirroring the
 * legacy "Empresa selecionada" header and "Dados da Empresa Atual" block.
 * The fields shown come from the same summary the Home already loads; no
 * address data is invented here.
 */
export function CompanyOperationsShell({
  title,
  description,
  onConnectOracle,
  children,
}: CompanyOperationsShellProps) {
  const connection = useOracleSessionStore((state) => state.connection);
  const connectionRevision = useOracleSessionStore(
    (state) => state.connectionRevision,
  );
  const selectedCompany = useCompanySelectionStore(
    (state) => state.selectedCompany,
  );
  const connected = connection !== null;

  const companiesQuery = useQuery({
    queryKey: ["companies", connectionRevision],
    queryFn: getCompanies,
    enabled: connected,
    retry: false,
    staleTime: 30_000,
  });
  const companies = companiesQuery.data ?? [];

  if (!connected) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <Card>
          <div
            aria-live="polite"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="status"
          >
            <div>
              <p className="font-medium">Oracle desconectado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Conecte-se ao Oracle para trabalhar com as empresas da base.
              </p>
            </div>
            <Button onClick={() => onConnectOracle?.()} size="sm">
              Conectar Oracle
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!selectedCompany) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <CompanySelectionPanel onConnectOracle={onConnectOracle} />
      </div>
    );
  }

  const summary =
    companies.find((company) => company.companyId === selectedCompany.companyId) ??
    ({
      companyId: selectedCompany.companyId,
      active: null,
      legalName: selectedCompany.legalName,
      tradeName: selectedCompany.tradeName,
      employeeCount: null,
      registrationCount: null,
      financialCount: null,
      productCount: null,
      stockQuantity: null,
    } satisfies CompanySummary);
  const companyDisplayName =
    displayValue(summary.legalName) !== "—"
      ? displayValue(summary.legalName)
      : displayValue(summary.tradeName);

  return (
    <div className="space-y-6">
      <div>
        <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
          Empresas / {title}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70">
          <div>
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Empresa selecionada
            </p>
            <CardTitle className="mt-1 text-lg text-primary">
              {displayValue(summary.companyId)}
              {companyDisplayName !== "—" ? ` — ${companyDisplayName}` : ""}
            </CardTitle>
          </div>
          <Badge variant="secondary">
            {summary.active === "S"
              ? "Ativa"
              : summary.active === "N"
                ? "Inativa"
                : displayValue(summary.active)}
          </Badge>
        </CardHeader>
        <CardContent className="p-6">
          <p className="mb-4 text-sm font-medium">Dados da empresa atual</p>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CurrentCompanyField
              label="CNPJ (Empresa ID)"
              value={displayValue(summary.companyId)}
              mono
            />
            <CurrentCompanyField
              label="Razão social"
              value={displayValue(summary.legalName)}
            />
            <CurrentCompanyField
              label="Nome fantasia"
              value={displayValue(summary.tradeName)}
            />
            <CurrentCompanyField
              label="Funcionários"
              value={displayValue(summary.employeeCount)}
            />
            <CurrentCompanyField
              label="Cadastros"
              value={displayValue(summary.registrationCount)}
            />
            <CurrentCompanyField
              label="Financeiro"
              value={displayValue(summary.financialCount)}
            />
            <CurrentCompanyField
              label="Produtos"
              value={displayValue(summary.productCount)}
            />
            <CurrentCompanyField
              label="Estoque"
              value={displayValue(summary.stockQuantity)}
            />
          </dl>
        </CardContent>
      </Card>

      {children({ company: summary, companies })}
    </div>
  );
}
