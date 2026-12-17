import { useEffect, useMemo, useState } from "react";
import { FileText, Square, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BackupRestoreJobSnapshot } from "@/infrastructure/tauri/commands";
import { JobLogPanel } from "./JobLogWindow";
import { extractJobProgressLine } from "./job-progress-line";
import {
  jobCanBeCancelled,
  jobCanBeDismissed,
  jobStateLabel,
} from "./job-state";
import { openJobLogWindow } from "./job-log-window";
import { LibraryTransferAnimation } from "./LibraryTransferAnimation";

function stateVariant(
  state: BackupRestoreJobSnapshot["state"],
): "default" | "secondary" | "destructive" | "outline" {
  if (state === "success") return "default";
  if (
    state === "completed_with_warnings" ||
    state === "outcome_unconfirmed" ||
    state === "cancellation_requested"
  ) {
    return "secondary";
  }
  if (state === "failed") return "destructive";
  return "outline";
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface BackupRestoreJobCardProps {
  job: BackupRestoreJobSnapshot;
  onCancel: (jobId: string) => void;
  onDismiss: (jobId: string) => Promise<void> | void;
}

export function BackupRestoreJobCard({
  job,
  onCancel,
  onDismiss,
}: BackupRestoreJobCardProps) {
  // Fallback only: shown when a detached Tauri window cannot be created
  // (plain browser dev). Never modal — the app stays operable behind it.
  const [logPanelOpen, setLogPanelOpen] = useState(false);
  const [openingLog, setOpeningLog] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isLive =
    job.state === "starting" ||
    job.state === "running" ||
    job.state === "cancellation_requested";
  const progressLine = useMemo(
    () => (isLive ? extractJobProgressLine(job.safeOutput) : null),
    [isLive, job.safeOutput],
  );

  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isLive]);

  const elapsedMs = Math.max(0, nowMs - job.startedAtUnixMs);
  const progressPercent = job.progressPercent ?? null;

  const dismiss = async () => {
    setDismissing(true);
    try {
      await onDismiss(job.jobId);
    } finally {
      setDismissing(false);
    }
  };

  const openLog = async () => {
    setOpeningLog(true);
    try {
      const opened = await openJobLogWindow(job.jobId);
      if (!opened) {
        setLogPanelOpen(true);
      }
    } finally {
      setOpeningLog(false);
    }
  };

  return (
    <div className="rounded-[var(--radius-surface)] border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">
              {job.operation === "export" ? "Exportação" : "Restauração"}
            </span>
            <Badge variant="outline">
              {job.mode === "classic" ? "Clássico" : "Data Pump"}
            </Badge>
            <Badge variant={stateVariant(job.state)}>
              {jobStateLabel(job.state)}
            </Badge>
            <span className="text-xs text-muted-foreground">{job.jobId}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Schema: <span className="font-mono text-foreground">{job.schema}</span>{" "}
            · Alvo:{" "}
            <span className="font-mono text-foreground">
              {job.targetLabel || "*"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            Conexão: {job.connection.username}@{job.connection.serverIp}/
            {job.connection.service} (geração {job.connection.generation})
          </p>
          <p className="text-xs text-muted-foreground">Etapa: {job.stage}</p>
          {isLive ? (
            <div className="mt-2 space-y-1">
              <div
                aria-label="Progresso do job"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={progressPercent ?? undefined}
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
              >
                <div
                  className={`h-full bg-primary ${
                    progressPercent == null
                      ? "w-full animate-pulse opacity-60"
                      : "transition-[width] duration-300"
                  }`}
                  style={
                    progressPercent == null
                      ? undefined
                      : { width: `${progressPercent}%` }
                  }
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {job.stage === "compacting" && progressPercent != null
                  ? `Compactando… ${progressPercent}%`
                  : job.stage}
                {" · decorrido "}
                {formatElapsed(elapsedMs)}
                {job.stage === "compacting" &&
                progressPercent != null &&
                progressPercent > 0 &&
                progressPercent < 100
                  ? ` · restante aprox. ${formatElapsed(
                      (elapsedMs * (100 - progressPercent)) / progressPercent,
                    )}`
                  : ""}
              </p>
              {progressLine ? (
                <p
                  className="max-w-full truncate font-mono text-xs text-muted-foreground"
                  title={progressLine}
                >
                  {progressLine}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex items-center gap-2">
            {job.safeOutput || job.diagnostic ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void openLog()}
                disabled={openingLog}
              >
                <FileText className="size-3.5" /> Ver log
              </Button>
            ) : null}
            {jobCanBeDismissed(job.state) ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void dismiss()}
                disabled={dismissing}
                aria-label={`Fechar job ${job.jobId}`}
                title="Fechar e remover do histórico"
              >
                <X className="size-3.5" /> Fechar
              </Button>
            ) : null}
            {jobCanBeCancelled(job.state) ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onCancel(job.jobId)}
                disabled={job.state === "cancellation_requested"}
              >
                <Square className="size-3.5" />{" "}
                {job.state === "cancellation_requested"
                  ? "Cancelando..."
                  : "Cancelar"}
              </Button>
            ) : null}
          </div>
          {isLive ? (
            <LibraryTransferAnimation operation={job.operation} />
          ) : null}
        </div>
      </div>
      {job.diagnostic ? (
        <div className="mt-3 rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <p className="font-medium text-destructive">
            Erro Oracle{job.diagnostic.code ? ` (${job.diagnostic.code})` : ""}
          </p>
          <pre className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
            {job.diagnostic.message}
          </pre>
        </div>
      ) : null}
      {job.safeOutput ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Saída segura (redigida)
          </summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-[var(--radius-surface)] bg-muted p-3 text-xs whitespace-pre-wrap break-words">
            {job.safeOutput}
          </pre>
        </details>
      ) : null}
      {job.state === "outcome_unconfirmed" ? (
        <p className="mt-3 text-xs text-warning">
          Resultado não confirmado. Este job continua ocupando uma das 2 vagas.
          Não presuma sucesso nem cancelamento; valide no Oracle/logs antes de
          repetir.
        </p>
      ) : null}
      {logPanelOpen ? (
        // Inline fallback, only when no detached Tauri window is available.
        // Non-modal and CSS-resizable (`resize-both`): the app behind it
        // stays fully operable and the size is adjusted by dragging.
        <div
          aria-label={`Log do job ${job.jobId}`}
          aria-modal="false"
          className="fixed inset-x-4 top-16 bottom-4 z-50 mx-auto w-auto max-w-6xl min-w-80 resize overflow-hidden rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
          role="dialog"
        >
          <JobLogPanel job={job} onClose={() => setLogPanelOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
