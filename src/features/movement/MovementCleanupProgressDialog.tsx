import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { MovementCleanupAnimation } from "./MovementCleanupAnimation";

interface MovementCleanupProgressDialogProps {
  tableNames: string[];
  rowCount: number;
}

function formatTablePreview(tableNames: string[]): string {
  if (tableNames.length <= 3) {
    return tableNames.join(", ");
  }
  return `${tableNames.slice(0, 3).join(", ")} +${tableNames.length - 3}`;
}

export function MovementCleanupProgressDialog({
  tableNames,
  rowCount,
}: MovementCleanupProgressDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-foreground/50 p-4">
      <div
        aria-busy="true"
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="w-full max-w-xl rounded-[var(--radius-surface)] border border-border bg-card p-5 text-card-foreground shadow-xl sm:p-6"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <p className="technical-label text-[10px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
          Movimento / Movimentação
        </p>
        <h2
          className="mt-1 text-lg font-semibold tracking-[-0.02em]"
          id={titleId}
        >
          Limpeza da movimentação
        </h2>
        <p
          className="mt-2 text-sm leading-6 text-muted-foreground"
          id={descriptionId}
        >
          Limpeza solicitada para{" "}
          <strong className="font-semibold text-foreground">
            {tableNames.length} tabela(s)
          </strong>{" "}
          ({rowCount.toLocaleString("pt-BR")} linha(s)):{" "}
          <span className="technical-label font-semibold text-foreground">
            {formatTablePreview(tableNames)}
          </span>
          .
        </p>

        <div className="mt-4 border-t border-border/70 pt-4">
          <MovementCleanupAnimation />
        </div>

        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          A sessão Oracle permanece ocupada até a resposta do banco; não feche o
          aplicativo durante a limpeza.
        </p>
      </div>
    </div>,
    document.body,
  );
}
