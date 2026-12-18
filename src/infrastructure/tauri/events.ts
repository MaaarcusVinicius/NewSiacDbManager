import { listen } from "@tauri-apps/api/event";

export interface BackendReadyEvent {
  databaseStatus: "connected" | "unavailable";
  schemaVersion: number;
}

export function listenBackendReady(
  handler: (payload: BackendReadyEvent) => void,
): Promise<() => void> {
  return listen<BackendReadyEvent>("system:backend-ready", ({ payload }) => {
    handler(payload);
  });
}
export interface BackupRestoreJobEventPayload {
  jobId: string;
  sequence: number;
  timestampUnixMs: number;
  stage: string;
  state:
    | "starting"
    | "running"
    | "cancellation_requested"
    | "success"
    | "completed_with_warnings"
    | "failed"
    | "cancelled_confirmed"
    | "outcome_unconfirmed";
  safeOutput?: string | null;
  diagnostic?: { code?: string | null; message: string } | null;
  progressPercent?: number | null;
}

export function listenBackupRestoreJobEvent(
  handler: (payload: BackupRestoreJobEventPayload) => void,
): Promise<() => void> {
  return listen<BackupRestoreJobEventPayload>("backup-restore://job-event", ({ payload }) => {
    handler(payload);
  });
}

export interface DatabaseObjectsProgressEvent {
  enabled: boolean;
  total: number;
  processed: number;
  succeededCount: number;
  failedCount: number;
}

export function listenDatabaseObjectsProgress(
  handler: (payload: DatabaseObjectsProgressEvent) => void,
): Promise<() => void> {
  return listen<DatabaseObjectsProgressEvent>(
    "database-objects://progress",
    ({ payload }) => {
      handler(payload);
    },
  );
}

export type CompanyOperationKind = "change_company_cnpj" | "delete_company";

export type CompanyOperationStage =
  | "validating"
  | "discovering"
  | "updating"
  | "committing"
  | "rolling_back";

export interface CompanyOperationProgressEvent {
  operation: CompanyOperationKind;
  stage: CompanyOperationStage;
  total: number;
  processed: number;
  tablesTotal: number;
  tablesCompleted: number;
  currentTable: string | null;
  currentColumn: string | null;
  affectedRows: number;
}

export function listenCompanyOperationProgress(
  handler: (payload: CompanyOperationProgressEvent) => void,
): Promise<() => void> {
  return listen<CompanyOperationProgressEvent>(
    "company-operations://progress",
    ({ payload }) => {
      handler(payload);
    },
  );
}
