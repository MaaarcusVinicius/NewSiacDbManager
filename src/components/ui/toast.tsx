import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";
import {
  AlertCircle,
  AlertTriangle,
  Info,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import {
  useToastStore,
  type ToastItem,
  type ToastVariant,
} from "@/stores/toast-store";

const variantConfig: Record<
  ToastVariant,
  {
    icon: LucideIcon;
    iconClassName: string;
    borderClassName: string;
  }
> = {
  default: {
    icon: Info,
    iconClassName: "bg-muted text-muted-foreground",
    borderClassName: "border-border",
  },
  warning: {
    icon: AlertTriangle,
    iconClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    borderClassName: "border-amber-500/30",
  },
  destructive: {
    icon: AlertCircle,
    iconClassName: "bg-destructive/10 text-destructive",
    borderClassName: "border-destructive/30",
  },
};

function ToastCard({ toast }: { toast: ToastItem }) {
  const dismissToast = useToastStore((state) => state.dismissToast);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const config = variantConfig[toast.variant];
  const Icon = config.icon;
  const closeDetails = useCallback(() => setDetailsOpen(false), []);

  useEffect(() => {
    if (toast.duration <= 0 || detailsOpen) {
      setIsFadingOut(false);
      return;
    }

    setIsFadingOut(false);
    let fadeTimer: number | undefined;
    const holdTimer = window.setTimeout(() => {
      if (toast.fadeOutDuration <= 0) {
        dismissToast(toast.id);
        return;
      }

      setIsFadingOut(true);
      fadeTimer = window.setTimeout(
        () => dismissToast(toast.id),
        toast.fadeOutDuration,
      );
    }, toast.duration);

    return () => {
      window.clearTimeout(holdTimer);
      if (fadeTimer !== undefined) {
        window.clearTimeout(fadeTimer);
      }
    };
  }, [
    detailsOpen,
    dismissToast,
    toast.duration,
    toast.fadeOutDuration,
    toast.id,
  ]);

  return (
    <div
      aria-atomic="true"
      className={cn(
        "toast-enter pointer-events-auto flex w-full max-w-sm gap-3 rounded-[var(--radius-toast)] border bg-card p-4 text-card-foreground shadow-lg",
        isFadingOut && "toast-fade-out",
        toast.highlightTarget === "oracle-connection" &&
          "toast-connection-glow",
        config.borderClassName,
      )}
      role={toast.variant === "destructive" ? "alert" : "status"}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)]",
          config.iconClassName,
        )}
      >
        <Icon className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{toast.title}</p>
        {toast.description ? (
          <p className="mt-1 select-text whitespace-pre-wrap break-words text-sm leading-5 text-muted-foreground">
            {toast.description}
          </p>
        ) : null}
        {toast.details ? (
          <Button
            aria-haspopup="dialog"
            className="mt-2 h-auto justify-start px-0 text-xs"
            onClick={() => setDetailsOpen(true)}
            size="xs"
            variant="link"
          >
            Show in details
          </Button>
        ) : null}
        {toast.action ? (
          <Button
            className="mt-3"
            onClick={() => {
              toast.action?.onClick();
              dismissToast(toast.id);
            }}
            size="sm"
            variant="outline"
          >
            {toast.action.label}
          </Button>
        ) : null}
      </div>

      <button
        aria-label="Fechar notificação"
        className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-control)] text-muted-foreground transition hover:bg-muted hover:text-foreground"
        onClick={() => dismissToast(toast.id)}
        type="button"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
      {detailsOpen && toast.details ? (
        <ErrorDetailsDialog
          details={toast.details}
          onClose={closeDetails}
        />
      ) : null}
    </div>
  );
}

function ErrorDetailsDialog({
  details,
  onClose,
}: {
  details: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusableElements = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);

      if (!firstElement || !lastElement) {
        event.preventDefault();
        dialogRef.current?.focus();
      } else if (
        event.shiftKey &&
        document.activeElement === firstElement
      ) {
        event.preventDefault();
        lastElement.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === lastElement
      ) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-foreground/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-[var(--radius-surface)] border bg-card text-card-foreground shadow-xl"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex items-start justify-between gap-4 border-b p-5">
          <div className="space-y-1">
            <p className="technical-label text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
              Diagnóstico do backend
            </p>
            <h2
              className="text-lg font-semibold tracking-[-0.02em]"
              id={titleId}
            >
              Detalhes da falha
            </h2>
          </div>
          <button
            aria-label="Fechar detalhes"
            className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <div className="space-y-3 overflow-y-auto p-5">
          <p
            className="text-sm leading-6 text-muted-foreground"
            id={descriptionId}
          >
            Erro original retornado pelo backend ou Oracle. Selecione o texto
            para copiá-lo.
          </p>
          <pre className="max-h-[55vh] overflow-auto select-text whitespace-pre-wrap break-words rounded-[var(--radius-control)] border bg-muted/40 p-4 font-mono text-xs leading-5 text-foreground">
            {details}
          </pre>
        </div>

        <footer className="flex justify-end border-t p-4">
          <Button onClick={onClose} type="button" variant="outline">
            Fechar
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts);
  const isBackendBusy = useBackendActivityStore(
    (state) => state.pendingCount > 0,
  );

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
      inert={isBackendBusy || undefined}
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
