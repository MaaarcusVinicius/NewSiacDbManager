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
