import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CompanySelectionPanel } from "./CompanySelectionPanel";
import { FinancialMovementsPanel } from "./FinancialMovementsPanel";

interface FinancialPageProps {
  onConnectOracle?: (() => void) | undefined;
}

export function FinancialPage({ onConnectOracle }: FinancialPageProps) {
  return (
    <section aria-labelledby="movement-financial-title" className="space-y-6">
      <header className="max-w-3xl space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Movimento / Financeiro
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
            id="movement-financial-title"
          >
            Financeiro
          </h1>
          <Badge variant="outline">Legado completo</Badge>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Consulta e mantém os títulos financeiros da empresa selecionada,
          com filtros legados de tipo de movimento, status e período.
          Exclusão/alteração em lote e créditos exigem confirmação e são
          auditados.
        </p>
      </header>

      <CompanySelectionPanel onConnectOracle={onConnectOracle} />
      <FinancialMovementsPanel />

      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-base">Escopo desta tela</CardTitle>
          <CardDescription>
            A consulta mantém limite configurável (máx. 5.000), ordenação por
            vencimento e erros Oracle originais. Exclusão/alteração em lote
            atuam somente sobre os títulos exibidos, em transação auditada.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-xs leading-5 text-muted-foreground">
            A seleção da empresa fica apenas em memória e é limpa a cada
            conectar/desconectar Oracle.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
