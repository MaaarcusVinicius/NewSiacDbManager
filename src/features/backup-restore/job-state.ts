import type { BackupRestoreJobSnapshot } from "@/infrastructure/tauri/commands";

export type BackupRestoreJobStateValue = BackupRestoreJobSnapshot["state"];

/** Mirrors the backend registry: `outcome_unconfirmed` is not terminal and keeps occupying one of the two job slots. */
export function jobOccupiesSlot(state: BackupRestoreJobStateValue): boolean {
  return (
    state === "starting" ||
    state === "running" ||
    state === "cancellation_requested" ||
    state === "outcome_unconfirmed"
  );
}

/** Only jobs whose local process is still alive can be cancelled; an unconfirmed job already ended locally. */
export function jobCanBeCancelled(state: BackupRestoreJobStateValue): boolean {
  return (
    state === "starting" ||
    state === "running" ||
    state === "cancellation_requested"
  );
}

/** Mirrors the backend `JobState::is_terminal`: only confirmed endings can be closed from history. */
export function jobCanBeDismissed(state: BackupRestoreJobStateValue): boolean {
  return (
    state === "success" ||
    state === "completed_with_warnings" ||
    state === "failed" ||
    state === "cancelled_confirmed"
  );
}

const STATE_LABELS: Record<BackupRestoreJobStateValue, string> = {
  starting: "Iniciando",
  running: "Em execução",
  cancellation_requested: "Cancelamento solicitado",
  success: "Concluído",
  completed_with_warnings: "Concluído com avisos",
  failed: "Falhou",
  cancelled_confirmed: "Cancelado",
  outcome_unconfirmed: "Resultado não confirmado",
};

export function jobStateLabel(state: BackupRestoreJobStateValue): string {
  return STATE_LABELS[state];
}

/**
 * Full copyable log text: the original Oracle diagnostic (code + message,
 * AGENTS §6) followed by the redacted safe output. Empty when neither exists.
 */
export function buildJobLogText(job: BackupRestoreJobSnapshot): string {
  return [
    job.diagnostic
      ? `Erro Oracle${job.diagnostic.code ? ` (${job.diagnostic.code})` : ""}:\n${job.diagnostic.message}`
      : "",
    job.safeOutput ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}
