import { useEffect, useId } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CompanyCnpjChangeAnimation } from "./CompanyCnpjChangeAnimation";

interface CompanyCnpjChangeConfirmDialogProps {
  companyName: string;
  fromCnpj: string;
  toCnpj: string;
  targetCount: number;
  tableCount: number;
  isExecuting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function CompanyCnpjChangeConfirmDialog({
  companyName,
  fromCnpj,
  toCnpj,
  targetCount,
  tableCount,
  isExecuting,
  onCancel,
  onConfirm,
}: CompanyCnpjChangeConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4">
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[var(--radius-surface)] border bg-card text-card-foreground shadow-xl"
        role="dialog"
      >
        <div className="border-b border-border/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/12 text-primary">
              <Repeat aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2
                className="text-lg font-semibold tracking-[-0.02em]"
                id={titleId}
              >
                Confirmar troca de CNPJ
              </h2>
              <p
                className="mt-1 text-sm leading-5 text-muted-foreground"
                id={descriptionId}
              >
                Confira de qual CNPJ para qual CNPJ os dados da empresa serão
                transferidos.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-5 px-6 py-5">
          <p className="text-sm font-medium text-foreground">{companyName}</p>

          <CompanyCnpjChangeAnimation fromCnpj={fromCnpj} toCnpj={toCnpj} />

          <div className="grid items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-3">
            <section
              aria-label="CNPJ atual, que sai"
              className="rounded-[var(--radius-control)] border border-border bg-muted/40 p-4"
              data-testid="company-cnpj-change-origin"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  CNPJ atual
                </span>
                <span className="rounded-full border border-destructive/25 bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-destructive uppercase">
                  Sai
                </span>
              </div>
              <p className="mt-2 font-mono text-base font-semibold break-all text-foreground">
                {fromCnpj}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Referências antigas que serão substituídas
              </p>
            </section>

            <div className="flex items-center justify-center gap-1 text-primary">
              <ArrowRight
                aria-hidden="true"
                className="size-5 rotate-90 sm:rotate-0"
              />
              <span className="sr-only">passa para</span>
            </div>

            <section
              aria-label="Novo CNPJ, que entra"
              className="rounded-[var(--radius-control)] border border-success/40 bg-success/10 p-4"
              data-testid="company-cnpj-change-destination"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium tracking-wide text-success uppercase">
                  Novo CNPJ
                </span>
                <span className="rounded-full border border-success/30 bg-success/15 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-success uppercase">
                  Entra
                </span>
              </div>
              <p className="mt-2 font-mono text-base font-semibold break-all text-success">
                {toCnpj}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Novo identificador gravado no banco
              </p>
            </section>
          </div>

          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-control)] border border-border/70 bg-muted/30 px-4 py-3 text-sm"
            data-testid="company-cnpj-change-summary"
          >
            <span className="flex items-center gap-2 text-foreground">
              <Database aria-hidden="true" className="size-4 text-primary" />
              <span>
                <strong className="font-semibold">{targetCount}</strong>{" "}
                coluna(s) em{" "}
                <strong className="font-semibold">{tableCount}</strong>{" "}
                tabela(s)
              </span>
            </span>
            <span className="flex items-center gap-1.5 text-success">
              <CheckCircle2 aria-hidden="true" className="size-4" />
              Destino disponível
            </span>
          </div>

          <div className="flex gap-3 rounded-[var(--radius-control)] border border-warning/50 bg-warning/10 p-3.5">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning"
            />
            <p className="text-sm leading-5 text-foreground">
              Esta ação é irreversível: todas as referências ao CNPJ atual serão
              atualizadas para o novo CNPJ. Em caso de falha, a transação é
              revertida.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 px-6 py-4">
          <Button
            disabled={isExecuting}
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            Cancelar
          </Button>
          <Button
            autoFocus
            disabled={isExecuting}
            onClick={onConfirm}
            type="button"
            variant="destructive"
          >
            {isExecuting ? "Trocando…" : "Trocar CNPJ"}
          </Button>
        </div>
      </div>
    </div>
  );
}
