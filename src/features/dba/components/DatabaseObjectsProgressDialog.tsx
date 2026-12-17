import { useId } from "react";
import { RefreshCw } from "lucide-react";

interface DatabaseObjectsProgressDialogProps {
  enabled: boolean;
  total: number;
  processed: number;
  succeededCount: number;
  failedCount: number;
}

export function DatabaseObjectsProgressDialog({
  enabled,
  total,
  processed,
  succeededCount,
  failedCount,
}: DatabaseObjectsProgressDialogProps) {
  const titleId = useId();
  const percent =
    total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : null;
  const title = enabled
    ? "Ativando objetos do banco"
    : "Desativando objetos do banco";
  const actionText = enabled ? "Ativando objetos…" : "Desativando objetos…";

  return (
    <div
      aria-busy="true"
      className="fixed inset-0 z-[80] grid place-items-center bg-background/70 p-4 backdrop-blur-[2px]"
    >
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-md rounded-[var(--radius-surface)] border border-border bg-card p-6 text-card-foreground shadow-xl"
        role="dialog"
      >
        <div className="flex items-start gap-3">
          <RefreshCw
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <h2
              className="text-lg font-semibold tracking-[-0.02em]"
              id={titleId}
            >
              {title}
            </h2>
            <p
              aria-live="polite"
              className="text-sm leading-6 text-muted-foreground"
            >
              {actionText}
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-2">
          <div
            aria-label="Progresso da operação"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={percent ?? undefined}
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
          >
            <div
              className={
                percent === null
                  ? "h-full w-full animate-pulse bg-primary opacity-60 motion-reduce:animate-none"
                  : "h-full bg-primary transition-[width] duration-300"
              }
              style={
                percent === null ? undefined : { width: `${percent}%` }
              }
            />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">
              {percent === null
                ? "Carregando objetos do banco…"
                : `${processed} de ${total} objeto(s) processado(s) (${percent}%)`}
            </span>
            {total > 0 ? (
              <span>
                {succeededCount} com sucesso
                {failedCount > 0 ? ` · ${failedCount} com falha` : ""}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
