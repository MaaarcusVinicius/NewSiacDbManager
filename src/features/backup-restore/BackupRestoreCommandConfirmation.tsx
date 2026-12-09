import { useLayoutEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BackupRestoreCommandConfirmationProps {
  /** Redacted command preview built by the backend, or null when closed. */
  preview: string | null;
  busy: boolean;
  onBack: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation dialog shown before a backup/restore job starts, mirroring the
 * legacy "O seguinte comando será executado" prompt. The preview is built by
 * the backend command builder and never contains the operation password.
 */
export function BackupRestoreCommandConfirmation({
  preview,
  busy,
  onBack,
  onConfirm,
}: BackupRestoreCommandConfirmationProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (preview !== null && !dialog.open) {
      dialog.showModal();
      cancelButtonRef.current?.focus();
    } else if (preview === null && dialog.open) {
      dialog.close();
    }
  }, [preview]);

  return (
    <dialog
      aria-busy={busy}
      aria-describedby="backup-restore-command-description"
      aria-labelledby="backup-restore-command-title"
      aria-modal="true"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onBack();
      }}
      ref={dialogRef}
      role="alertdialog"
    >
      <header className="border-b border-border px-5 py-3.5 sm:px-7">
        <h2
          className="technical-label text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase"
          id="backup-restore-command-title"
        >
          Confirmação
        </h2>
      </header>

      <div className="space-y-4 px-5 py-5 sm:px-7">
        <p className="text-sm text-muted-foreground" id="backup-restore-command-description">
          O seguinte comando será executado:
        </p>
        <pre className="max-h-64 overflow-y-auto rounded-[var(--radius-control)] border border-input bg-background px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap">
          {preview}
        </pre>
        <p className="text-xs text-muted-foreground">
          A senha não aparece no comando e será enviada apenas ao prompt interativo do utilitário.
        </p>
      </div>

      <footer className="flex flex-col gap-2 border-t border-border bg-muted/40 px-5 py-4 sm:flex-row sm:justify-end sm:px-7">
        <Button
          disabled={busy}
          onClick={onBack}
          ref={cancelButtonRef}
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
        >
          Cancelar
        </Button>
        <Button
          disabled={busy}
          onClick={onConfirm}
          type="button"
          className="w-full sm:w-auto"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          ) : null}{" "}
          Confirmar
        </Button>
      </footer>
    </dialog>
  );
}
