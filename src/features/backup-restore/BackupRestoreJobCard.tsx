import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, FileText, Square, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BackupRestoreJobSnapshot } from "@/infrastructure/tauri/commands";
import { jobCanBeCancelled } from "./job-state";

function stateLabel(state: BackupRestoreJobSnapshot["state"]): string {
  const labels: Record<BackupRestoreJobSnapshot["state"], string> = {
    starting: "Iniciando",
    running: "Em execução",
    cancellation_requested: "Cancelamento solicitado",
    success: "Concluído",
    completed_with_warnings: "Concluído com avisos",
    failed: "Falhou",
    cancelled_confirmed: "Cancelado",
    outcome_unconfirmed: "Resultado não confirmado",
  };
  return labels[state];
}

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
}

export function BackupRestoreJobCard({ job, onCancel }: BackupRestoreJobCardProps) {
  const [logOpen, setLogOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isLive =
    job.state === "starting" ||
    job.state === "running" ||
    job.state === "cancellation_requested";

  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isLive]);

  const elapsedMs = Math.max(0, nowMs - job.startedAtUnixMs);
  const progressPercent = job.progressPercent ?? null;
  const logDialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = logDialogRef.current;
    if (!dialog) return;
    if (logOpen && !dialog.open) {
      dialog.showModal();
    } else if (!logOpen && dialog.open) {
      dialog.close();
    }
  }, [logOpen]);

  const fullLogText = [
    job.diagnostic
      ? `Erro Oracle${job.diagnostic.code ? ` (${job.diagnostic.code})` : ""}:\n${job.diagnostic.message}`
      : "",
    job.safeOutput ?? "",
  ]
    .filter(Boolean)
    .join("\n");

  const copyJobLog = async () => {
    try {
      await navigator.clipboard.writeText(fullLogText);
    } catch {
      // Clipboard unavailable (permission/context): the log stays selectable.
    }
  };

  return (
    <div className="rounded-[var(--radius-surface)] border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">
              {job.operation === "export" ? "Exportação" : "Restauração"}
            </span>
            <Badge variant="outline">
              {job.mode === "classic" ? "Clássico" : "Data Pump"}
            </Badge>
            <Badge variant={stateVariant(job.state)}>
              {stateLabel(job.state)}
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
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {job.safeOutput || job.diagnostic ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setLogOpen(true)}
            >
              <FileText className="size-3.5" /> Ver log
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
      {logOpen ? (
        <dialog
          aria-labelledby="backup-job-log-title"
          className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-4xl overflow-y-auto rounded-[var(--radius-surface)] border border-border bg-card text-card-foreground shadow-xl"
          onCancel={() => setLogOpen(false)}
          ref={logDialogRef}
          role="dialog"
        >
          <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
            <div>
              <h2
                className="text-base font-semibold"
                id="backup-job-log-title"
              >
                Log do job {job.jobId}
              </h2>
              <p className="text-sm text-muted-foreground">
                {job.operation === "export" ? "Exportação" : "Restauração"} ·{" "}
                {job.mode === "classic" ? "Clássico" : "Data Pump"} ·{" "}
                {stateLabel(job.state)} · Schema: {job.schema}
              </p>
            </div>
            <Button
              aria-label="Fechar janela do log"
              onClick={() => setLogOpen(false)}
              size="icon"
              type="button"
              variant="ghost"
            >
              <X className="size-4" />
            </Button>
          </header>
          <div className="space-y-4 p-5">
            {job.diagnostic ? (
              <div className="rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <p className="font-medium text-destructive">
                  Erro Oracle
                  {job.diagnostic.code ? ` (${job.diagnostic.code})` : ""}
                </p>
                <pre className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                  {job.diagnostic.message}
                </pre>
              </div>
            ) : null}
            <pre className="max-h-[50dvh] overflow-auto rounded-[var(--radius-surface)] bg-muted p-4 text-xs whitespace-pre-wrap break-words">
              {job.safeOutput || "Sem saída capturada ainda."}
            </pre>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-4">
            <Button
              onClick={() => void copyJobLog()}
              type="button"
              variant="outline"
            >
              <Copy className="size-4" /> Copiar log
            </Button>
            <Button onClick={() => setLogOpen(false)} type="button">
              Fechar
            </Button>
          </footer>
        </dialog>
      ) : null}
    </div>
  );
}
