import { useEffect, useRef, useState } from "react";
import { Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getBackupRestoreJob,
  type BackupRestoreJobSnapshot,
} from "@/infrastructure/tauri/commands";
import {
  listenBackupRestoreJobEvent,
  type BackupRestoreJobEventPayload,
} from "@/infrastructure/tauri/events";
import {
  formatIpcErrorDetails,
  normalizeIpcError,
} from "@/infrastructure/tauri/errors";
import { buildJobLogText, jobStateLabel } from "./job-state";

/**
 * Presentational log view shared by the detached log window and by the
 * inline fallback panel (plain-browser dev, where Tauri windows do not
 * exist). The log area is `flex-1` so it fills whatever size the window —
 * or panel — currently has, instead of a fixed `max-h` box.
 */
export function JobLogPanel({
  job,
  onClose,
}: {
  job: BackupRestoreJobSnapshot;
  onClose?: () => void;
}) {
  const logRef = useRef<HTMLPreElement>(null);
  const stickToBottomRef = useRef(true);
  const fullLogText = buildJobLogText(job);

  useEffect(() => {
    const el = logRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [job.safeOutput]);

  const handleScroll = () => {
    const el = logRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const copyJobLog = async () => {
    try {
      await navigator.clipboard.writeText(fullLogText);
    } catch {
      // Clipboard unavailable (permission/context): the log stays selectable.
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-card-foreground">
      <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold">Log do job {job.jobId}</h2>
          <p className="text-sm text-muted-foreground">
            {job.operation === "export" ? "Exportação" : "Restauração"} ·{" "}
            {job.mode === "classic" ? "Clássico" : "Data Pump"} ·{" "}
            {jobStateLabel(job.state)} · Schema: {job.schema}
          </p>
        </div>
        {onClose ? (
          <Button
            aria-label="Fechar janela do log"
            onClick={onClose}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-5">
        {job.diagnostic ? (
          <div className="shrink-0 rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">
              Erro Oracle
              {job.diagnostic.code ? ` (${job.diagnostic.code})` : ""}
            </p>
            <pre className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
              {job.diagnostic.message}
            </pre>
          </div>
        ) : null}
        <pre
          aria-label="Saída do job"
          className="min-h-0 flex-1 overflow-auto rounded-[var(--radius-surface)] bg-muted p-4 font-mono text-xs whitespace-pre-wrap break-words"
          onScroll={handleScroll}
          ref={logRef}
        >
          {job.safeOutput || "Sem saída capturada ainda."}
        </pre>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4">
        <p className="text-xs text-muted-foreground">Etapa: {job.stage}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            onClick={() => void copyJobLog()}
            type="button"
            variant="outline"
          >
            <Copy className="size-4" /> Copiar log
          </Button>
          {onClose ? (
            <Button onClick={onClose} type="button">
              Fechar
            </Button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}

function applyJobEvent(
  current: BackupRestoreJobSnapshot | null,
  event: BackupRestoreJobEventPayload,
): BackupRestoreJobSnapshot | null {
  if (!current) return null;
  if (event.sequence < current.sequence) return current;
  return {
    ...current,
    state: event.state,
    sequence: event.sequence,
    stage: event.stage,
    safeOutput: event.safeOutput ?? current.safeOutput ?? null,
    diagnostic: event.diagnostic ?? current.diagnostic ?? null,
    progressPercent: event.progressPercent ?? current.progressPercent ?? null,
    finishedAtUnixMs:
      event.state === "success" ||
      event.state === "completed_with_warnings" ||
      event.state === "failed" ||
      event.state === "cancelled_confirmed"
        ? event.timestampUnixMs
        : current.finishedAtUnixMs ?? null,
  };
}

async function closeCurrentTauriWindow(): Promise<void> {
  try {
    const { getCurrentWebviewWindow } = await import(
      "@tauri-apps/api/webviewWindow"
    );
    await getCurrentWebviewWindow().close();
  } catch {
    // Not inside Tauri (browser dev/preview): closing the tab is the analogue.
    window.close();
  }
}

/**
 * Standalone content of the detached log window (`?view=job-log&jobId=...`).
 * Hydrates from `get_backup_restore_job` and follows live updates through
 * `backup-restore://job-event` (the backend emits it to every window, so
 * this window tracks the job without touching the main window's state).
 * Closing this window never cancels the job.
 */
export function JobLogWindow({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<BackupRestoreJobSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const jobRef = useRef<BackupRestoreJobSnapshot | null>(null);
  jobRef.current = job;

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      try {
        const snapshot = await getBackupRestoreJob(jobId);
        if (cancelled) return;
        if (snapshot) {
          setJob((current) =>
            current && current.sequence > snapshot.sequence
              ? current
              : snapshot,
          );
          setErrorText(null);
        } else if (!jobRef.current) {
          setErrorText("Este job não foi encontrado. Atualize a lista de jobs.");
        }
      } catch (error) {
        if (!cancelled && !jobRef.current) {
          setErrorText(
            `${normalizeIpcError(error)}\n\n${formatIpcErrorDetails("get_backup_restore_job", error)}`,
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void refresh();

    let unlisten: (() => void) | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    void listenBackupRestoreJobEvent((event) => {
      if (event.jobId !== jobId) return;
      const next = applyJobEvent(jobRef.current, event);
      if (next) {
        setJob(next);
        setLoading(false);
      } else {
        // Event raced ahead of the initial snapshot: refetch the full job.
        void refresh();
      }
    }).then(
      (dispose) => {
        if (cancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      },
      () => {
        // No event bus (browser dev): fall back to polling while mounted.
        if (!cancelled) {
          pollTimer = setInterval(() => void refresh(), 2000);
        }
      },
    );

    return () => {
      cancelled = true;
      unlisten?.();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [jobId]);

  const handleClose = () => {
    void closeCurrentTauriWindow();
  };

  if (loading && !job) {
    return (
      <main className="flex h-dvh items-center justify-center bg-background p-6 text-card-foreground">
        <p className="text-sm text-muted-foreground">
          Carregando log do job {jobId}…
        </p>
      </main>
    );
  }

  if (!job) {
    return (
      <main className="flex h-dvh flex-col bg-background text-card-foreground">
        <div className="flex flex-1 flex-col items-start justify-center gap-4 p-6">
          <div className="max-w-2xl space-y-3">
            <h1 className="text-base font-semibold">Log do job {jobId}</h1>
            <pre className="rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-4 text-xs whitespace-pre-wrap break-words text-muted-foreground">
              {errorText ?? "Este job não foi encontrado. Atualize a lista de jobs."}
            </pre>
          </div>
          <Button onClick={handleClose} type="button">
            Fechar
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="h-dvh">
      <JobLogPanel job={job} onClose={handleClose} />
    </main>
  );
}
