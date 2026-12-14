import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";

interface AddProtectedTablesDialogProps {
  onClose: () => void;
  onConfirm: (tableNames: string[]) => Promise<void>;
}

/**
 * Equivalent of the legacy “Add Lista Protegida” memo dialog
 * (`btn_addListaProtegidaClick`): one table name per line. The names are
 * validated/normalized by the Rust backend; this dialog only collects them.
 */
export function AddProtectedTablesDialog({
  onClose,
  onConfirm,
}: AddProtectedTablesDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const isSubmittingRef = useRef(false);
  const [draft, setDraft] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const tableNames = draft
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  const handleClose = useCallback(() => {
    if (!isSubmittingRef.current) {
      onClose();
    }
  }, [onClose]);

  const handleSubmit = useCallback(async () => {
    if (tableNames.length === 0 || isSubmittingRef.current) {
      return;
    }
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirm(tableNames);
      // Success path: release the submitting guard first, then close
      // directly — handleClose() would refuse while the guard is held.
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      onClose();
    } catch (error) {
      setSubmitError(normalizeIpcError(error));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [onClose, onConfirm, tableNames]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4">
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-xl rounded-[var(--radius-surface)] border bg-card p-6 text-card-foreground shadow-xl"
        role="dialog"
        aria-busy={isSubmitting}
      >
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-[-0.02em]" id={titleId}>
            Adicionar tabelas protegidas
          </h2>
          <p className="text-sm leading-6 text-muted-foreground" id={descriptionId}>
            Digite os nomes das tabelas que deseja proteger, um por linha.
            A lista personalizada vale somente nesta sessão; as tabelas
            reservadas do legado já nascem protegidas e só podem deixar a
            proteção por duplo clique, também só nesta sessão.
          </p>
        </div>

        <div className="mt-5 space-y-2">
          <label className="text-xs font-medium" htmlFor={inputId}>
            Tabelas para proteger (uma por linha)
          </label>
          <Textarea
            autoFocus
            id={inputId}
            disabled={isSubmitting}
            onChange={(event) => setDraft(event.currentTarget.value)}
            placeholder={"TABELA1\nTABELA2"}
            rows={8}
            spellCheck={false}
            value={draft}
          />
          <p className="text-xs text-muted-foreground" role="status">
            {tableNames.length} nome(s) informado(s)
          </p>
          {submitError ? (
            <p className="text-sm text-destructive" role="alert">
              {submitError}
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button
            onClick={handleClose}
            disabled={isSubmitting}
            type="button"
            variant="outline"
          >
            Cancelar
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            disabled={tableNames.length === 0 || isSubmitting}
            type="button"
          >
            Adicionar à lista protegida
          </Button>
        </div>
      </div>
    </div>
  );
}
