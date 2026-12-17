import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, Circle, FileText, Hand, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LocalLogsDialog } from "./LocalLogsDialog";
import { UserDeletionShredderAnimation } from "./UserDeletionShredderAnimation";

export type UserDeletionStepStatus =
  | "pending"
  | "active"
  | "complete"
  | "failed"
  | "cancelled";

export interface UserDeletionProgressStep {
  id: string;
  title: string;
  description: string;
  status: UserDeletionStepStatus;
  errorMessage?: string;
}

export type UserDeletionStatus =
  | "running"
  | "cancelling"
  | "complete"
  | "failed"
  | "cancelled";

export interface UserDeletionProgress {
  username: string;
  steps: UserDeletionProgressStep[];
  status: UserDeletionStatus;
}

interface UserDeletionProgressDialogProps {
  progress: UserDeletionProgress;
  canCancel: boolean;
  onCancel: () => void;
  onClose: () => void;
}

const stepStatusLabel: Record<UserDeletionStepStatus, string> = {
  pending: "Na fila",
  active: "Em andamento",
  complete: "Concluída",
  failed: "Falhou",
  cancelled: "Interrompida",
};

function stepIcon(status: UserDeletionStepStatus) {
  if (status === "active") {
    return <RefreshCw aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />;
  }
  if (status === "complete") {
    return <Check aria-hidden="true" className="size-3.5" />;
  }
  if (status === "failed") {
    return <X aria-hidden="true" className="size-3.5" />;
  }
  if (status === "cancelled") {
    return <X aria-hidden="true" className="size-3.5" />;
  }

  return <Circle aria-hidden="true" className="size-2 fill-current" />;
}

export function UserDeletionProgressDialog({
  progress,
  canCancel,
  onCancel,
  onClose,
}: UserDeletionProgressDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const timelineRef = useRef<HTMLOListElement>(null);
  const timelineStepRefs = useRef(new Map<string, HTMLLIElement>());
  const [isLogDialogOpen, setIsLogDialogOpen] = useState(false);
  const isLogDialogOpenRef = useRef(false);
  isLogDialogOpenRef.current = isLogDialogOpen;
  const closeLogDialog = useCallback(() => setIsLogDialogOpen(false), []);
  const completedSteps = progress.steps.filter(
    (step) => step.status === "complete",
  ).length;
  const totalSteps = progress.steps.length;
  const activeStepIndex = progress.steps.findIndex(
    (step) => step.status === "active" || step.status === "failed",
  );
  const lastCompletedStepIndex = progress.steps.reduce(
    (lastIndex, step, index) =>
      step.status === "complete" ? index : lastIndex,
    -1,
  );
  const followStepIndex =
    activeStepIndex >= 0
      ? activeStepIndex
      : Math.max(lastCompletedStepIndex, 0);
  const followStepId = progress.steps[followStepIndex]?.id;
  const followTimelineEnd =
    totalSteps > 0 && completedSteps / totalSteps > 0.5;
  const percentComplete =
    totalSteps === 0 ? 0 : Math.round((completedSteps / totalSteps) * 100);
  const statusMessage = (() => {
    switch (progress.status) {
      case "cancelling":
        return "Interrupção solicitada. A etapa atual será concluída antes de parar.";
      case "cancelled":
        return "Processo interrompido pelo usuário. O usuário não foi excluído.";
      case "complete":
        return "Exclusão concluída.";
      case "failed":
        return "A exclusão foi interrompida. As etapas já concluídas não foram revertidas.";
      case "running":
        return `${completedSteps} de ${totalSteps} etapas concluídas.`;
    }
  })();
  const isRunning =
    progress.status === "running" || progress.status === "cancelling";
  const isWaitingForDropUser =
    progress.status === "running" &&
    progress.steps.some(
      (step) => step.id === "drop-user" && step.status === "active",
    );

  useLayoutEffect(() => {
    const timeline = timelineRef.current;
    if (!timeline) {
      return;
    }

    const scrollToProgress = () => {
      const maxScrollTop = timeline.scrollHeight - timeline.clientHeight;
      if (maxScrollTop <= 0) {
        return;
      }

      let nextScrollTop: number;
      if (followTimelineEnd) {
        nextScrollTop = maxScrollTop;
      } else {
        const followStep = followStepId
          ? timelineStepRefs.current.get(followStepId)
          : undefined;
        if (!followStep) {
          return;
        }

        const timelineBounds = timeline.getBoundingClientRect();
        const stepBounds = followStep.getBoundingClientRect();
        const timelineCenter = timelineBounds.top + timelineBounds.height / 2;
        const stepCenter = stepBounds.top + stepBounds.height / 2;
        nextScrollTop = timeline.scrollTop + stepCenter - timelineCenter;
        nextScrollTop = Math.max(0, Math.min(maxScrollTop, nextScrollTop));
      }

      if (Math.abs(nextScrollTop - timeline.scrollTop) < 1) {
        return;
      }

      const prefersReducedMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      timeline.scrollTo({
        top: nextScrollTop,
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    };

    scrollToProgress();
    window.addEventListener("resize", scrollToProgress);
    return () => window.removeEventListener("resize", scrollToProgress);
  }, [followStepId, followTimelineEnd]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (closeButtonRef.current ?? dialogRef.current)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isLogDialogOpenRef.current) {
        return;
      }

      if (event.key === "Escape") {
        if (!isRunning) {
          event.preventDefault();
          onClose();
        }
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
  }, [isRunning, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-foreground/50 p-4"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !isRunning &&
          !isLogDialogOpen
        ) {
          onClose();
        }
      }}
    >
      <div
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        aria-busy={isRunning}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="space-y-3 border-b p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="technical-label text-[10px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
                Administração / Usuários Oracle
              </p>
              <h2
                className="text-lg font-semibold tracking-[-0.02em]"
                id={titleId}
              >
                Exclusão de usuário
              </h2>
            </div>
            {!isRunning ? (
              <Button
                aria-label="Fechar progresso da exclusão"
                onClick={onClose}
                ref={closeButtonRef}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>

          <p
            className="text-sm leading-6 text-muted-foreground"
            id={descriptionId}
          >
            Usuário:{" "}
            <span className="technical-label font-semibold text-foreground">
              {progress.username}
            </span>
          </p>
          <div aria-live="polite" className="flex items-center justify-between gap-4">
            <p className="text-sm font-medium">{statusMessage}</p>
            {canCancel && progress.status === "running" ? (
              <Button
                aria-label="Interromper processo de exclusão"
                className="border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20"
                onClick={onCancel}
                size="icon"
                title="Interromper processo"
                type="button"
                variant="destructive"
              >
                <span
                  aria-hidden="true"
                  className="relative grid size-6 place-items-center"
                >
                  <Hand className="size-5 fill-destructive text-destructive" />
                  <span className="absolute h-[3px] w-6 rotate-45 rounded-full bg-destructive-foreground" />
                </span>
              </Button>
            ) : progress.status === "cancelling" ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                Interrompendo após a etapa atual
              </span>
            ) : isRunning ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                Operação em andamento
              </span>
            ) : null}
          </div>
        </header>

        <ol
          aria-label="Etapas da exclusão"
          className="timeline-scrollbar max-h-[48vh] space-y-0 overflow-y-auto px-5 py-5 sm:px-6"
          data-timeline-scroll
          ref={timelineRef}
        >
          {progress.steps.map((step, index) => {
            const isLastStep = index === progress.steps.length - 1;
            const indicatorClass =
              step.status === "complete"
                ? "border-primary bg-primary text-primary-foreground"
                : step.status === "active"
                  ? "border-primary bg-primary/10 text-primary"
                  : step.status === "failed"
                    ? "border-destructive bg-destructive/10 text-destructive"
                    : "border-border bg-card text-muted-foreground";

            return (
              <li
                aria-current={step.status === "active" ? "step" : undefined}
                className="flex min-h-[64px] gap-3"
                data-timeline-step={step.id}
                key={step.id}
                ref={(element) => {
                  if (element) {
                    timelineStepRefs.current.set(step.id, element);
                  } else {
                    timelineStepRefs.current.delete(step.id);
                  }
                }}
              >
                <div className="flex w-7 shrink-0 flex-col items-center">
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full border ${indicatorClass}`}
                  >
                    {stepIcon(step.status)}
                  </span>
                  {!isLastStep ? (
                    <span
                      aria-hidden="true"
                      className={`my-1 w-px flex-1 transition-colors duration-300 motion-reduce:transition-none ${
                        step.status === "complete" ? "bg-primary" : "bg-border"
                      }`}
                      data-step-connector={step.status}
                    />
                  ) : null}
                </div>

                <div className="min-w-0 flex-1 pb-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p
                      className={
                        step.status === "active"
                          ? "text-sm font-semibold text-foreground"
                          : "text-sm font-medium text-foreground"
                      }
                    >
                      {step.title}
                    </p>
                    <span
                      className={
                        step.status === "failed"
                          ? "text-xs font-medium text-destructive"
                          : "text-xs text-muted-foreground"
                      }
                    >
                      {stepStatusLabel[step.status]}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                    {step.description}
                  </p>
                  {step.errorMessage ? (
                    <div className="mt-2 space-y-2">
                      <p className="text-xs leading-5 text-destructive">
                        {step.errorMessage}
                      </p>
                      <Button
                        aria-haspopup="dialog"
                        onClick={() => setIsLogDialogOpen(true)}
                        size="xs"
                        type="button"
                        variant="outline"
                      >
                        <FileText aria-hidden="true" />
                        Visualizar log
                      </Button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        {isWaitingForDropUser ? (
          <div className="border-t px-5 py-4 sm:px-6">
            <UserDeletionShredderAnimation />
          </div>
        ) : null}

        <footer className="space-y-3 border-t p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
            <span>Progresso</span>
            <span>
              {completedSteps} de {totalSteps} etapas
            </span>
          </div>
          <div
            aria-label="Progresso da exclusão"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={percentComplete}
            aria-valuetext={`${completedSteps} de ${totalSteps} etapas concluídas`}
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${percentComplete}%` }}
            />
          </div>
          {!isRunning ? (
            <div className="flex justify-end pt-1">
              <Button
                onClick={onClose}
                ref={closeButtonRef}
                type="button"
                variant="outline"
              >
                Fechar
              </Button>
            </div>
          ) : null}
        </footer>
      </div>
      {isLogDialogOpen ? (
        <LocalLogsDialog onClose={closeLogDialog} />
      ) : null}
    </div>,
    document.body,
  );
}
