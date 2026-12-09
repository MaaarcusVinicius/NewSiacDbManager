import { useLayoutEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ExitConfirmationDialogProps {
  open: boolean;
  isExiting: boolean;
  errorMessage: string | null;
  confirmLabel?: string | undefined;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function ExitConfirmationDialog({
  open,
  isExiting,
  errorMessage,
  confirmLabel,
  onOpenChange,
  onConfirm,
}: ExitConfirmationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const affirmativeButtonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      affirmativeButtonRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      aria-busy={isExiting}
      aria-describedby="exit-confirmation-description"
      aria-labelledby="exit-confirmation-title"
      aria-modal="true"
      className="exit-confirmation-dialog fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
      onCancel={(event) => {
        event.preventDefault();
        if (!isExiting) onOpenChange(false);
      }}
      ref={dialogRef}
      role="alertdialog"
    >
      <header className="border-b border-border px-5 py-3.5 sm:px-7">
        <h2
          className="technical-label text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase"
          id="exit-confirmation-title"
        >
          Fechar sistema
        </h2>
      </header>

      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-7">
        <span
          aria-hidden="true"
          className="grid size-16 shrink-0 place-items-center rounded-[var(--radius-surface)] bg-primary text-primary-foreground shadow-sm ring-1 ring-primary/30 sm:size-20"
        >
          <AlertTriangle className="size-10 text-primary-foreground sm:size-12" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wide uppercase sm:text-base">
            A função para fechar o sistema foi acionada.
          </p>
          <p
            className="mt-2 text-sm leading-6 text-muted-foreground"
            id="exit-confirmation-description"
          >
            Deseja realmente sair do sistema?
          </p>
        </div>
      </div>

      {errorMessage ? (
        <p className="mx-5 mb-4 text-sm text-destructive sm:mx-7" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <footer className="flex flex-col gap-2 border-t border-border bg-muted/40 px-5 py-4 sm:flex-row sm:justify-end sm:px-7">
        <Button
          disabled={isExiting}
          onClick={onConfirm}
          ref={affirmativeButtonRef}
          size="lg"
          type="button"
          className="w-full sm:w-auto"
        >
          {confirmLabel ?? "Sim (Enter)"}
        </Button>
        <Button
          disabled={isExiting}
          onClick={() => onOpenChange(false)}
          size="lg"
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
        >
          Não (Esc)
        </Button>
      </footer>
    </dialog>
  );
}
