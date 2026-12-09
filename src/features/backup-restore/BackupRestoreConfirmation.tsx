import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BackupRestoreConfirmationProps {
  /** Conflicting active job id, or null when there is no overlap dialog. */
  conflictJobId: string | null;
  destinationSchema: string;
  busy: boolean;
  onBack: () => void;
  onConfirm: () => void;
}

/**
 * Overlap confirmation for imports: an active import already targets the same
 * destination schema with potentially overlapping tables. The user either
 * goes back or explicitly proceeds with `forceOverlap`.
 */
export function BackupRestoreConfirmation({
  conflictJobId,
  destinationSchema,
  busy,
  onBack,
  onConfirm,
}: BackupRestoreConfirmationProps) {
  if (!conflictJobId) {
    return null;
  }
  return (
    <div
      className="space-y-3 rounded-[var(--radius-surface)] border border-warning/50 bg-warning/10 p-4"
      role="alertdialog"
      aria-labelledby="import-conflict-title"
      aria-describedby="import-conflict-description"
    >
      <p id="import-conflict-title" className="font-medium text-warning">
        Sobreposição com importação ativa
      </p>
      <p
        id="import-conflict-description"
        className="text-sm text-muted-foreground"
      >
        Já existe uma importação ativa para o schema destino{" "}
        {destinationSchema} (job {conflictJobId}) com tabelas que podem se
        sobrepor às selecionadas. Voltar ou iniciar mesmo assim?
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          disabled={busy}
        >
          Voltar
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          ) : null}{" "}
          Iniciar mesmo assim
        </Button>
      </div>
    </div>
  );
}
