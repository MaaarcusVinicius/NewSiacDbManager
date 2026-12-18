import { invoke } from "@tauri-apps/api/core";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { useToastStore } from "@/stores/toast-store";
import {
  formatIpcErrorDetails,
  getIpcErrorCode,
  normalizeIpcError,
} from "./errors";

interface InvokeBackendOptions {
  hideLoadingOverlay?: boolean;
}

async function invokeBackend<T>(
  command: string,
  args?: Record<string, unknown>,
  options?: InvokeBackendOptions,
): Promise<T> {
  const finishCommand = useBackendActivityStore
    .getState()
    .beginCommand(
      options?.hideLoadingOverlay === true ? { hideOverlay: true } : undefined,
    );

  try {
    return args === undefined
      ? await invoke<T>(command)
      : await invoke<T>(command, args);
  } catch (error) {
    // Senha errada da Agenda é erro de digitação explicado inline por quem
    // chama (gate/painel de senha); sem toast nem diagnóstico técnico aqui.
    if (getIpcErrorCode(error) !== "AGENDA_INVALID_PASSWORD") {
      useToastStore.getState().showToast({
        title: "Falha na operação",
        description: normalizeIpcError(error),
        details: formatIpcErrorDetails(command, error),
        variant: "destructive",
        duration: 10_000,
        fadeOutDuration: 5_000,
      });
    }
    throw error;
  } finally {
    finishCommand();
  }
}

export interface DiagnosticsResponse {
  appName: string;
  appVersion: string;
  operatingSystem: string;
  architecture: string;
  database: {
    status: "connected" | "unavailable";
    schemaVersion: number;
  };
  /** Snapshot somente leitura da estação; `null` quando a coleta falhou. */
  station: StationInfo | null;
}

export interface StationInfo {
  hostName: string | null;
  operatingSystemName: string | null;
  osVersion: string | null;
  kernelVersion: string | null;
  uptimeSeconds: number;
  bootTimeSeconds: number;
  processor: ProcessorInfo;
  memory: MemoryInfo;
  disks: DiskInfo[];
}

export interface ProcessorInfo {
  name: string | null;
  vendorId: string | null;
  frequencyMhz: number | null;
  physicalCores: number | null;
  logicalCores: number;
  usagePercent: number;
  perCpuUsagePercent: number[];
  processCount: number;
}

export interface MemoryInfo {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  freeBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
}

export interface DiskInfo {
  mountPoint: string;
  name: string;
  fileSystem: string;
  kind: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  isRemovable: boolean;
  isSystemVolume: boolean;
}

export interface OracleConnectionRequest {
  username: string;
  password: string;
  serverIp: string;
}

export interface OracleConnectionResponse {
  serverVersion: string;
  username: string;
  schema: string;
  serverIp: string;
  port: number;
  service: string;
  connectionGeneration: number;
}

interface OracleConnectionResponseFromBackend
  extends Omit<OracleConnectionResponse, "connectionGeneration"> {
  generation: number;
}

function mapOracleConnectionResponse(
  response: OracleConnectionResponseFromBackend,
): OracleConnectionResponse {
  const { generation, ...connection } = response;
  return {
    ...connection,
    connectionGeneration: generation,
  };
}

export interface ActiveProduct {
  productId: string | null;
  name: string | null;
  purchaseCost: string | null;
  price: string | null;
}

export interface CompanySummary {
  companyId: string | null;
  active: string | null;
  legalName: string | null;
  tradeName: string | null;
  employeeCount: string | null;
  registrationCount: string | null;
  financialCount: string | null;
  productCount: string | null;
  stockQuantity: string | null;
}

export interface DbaSession {
  sid: number;
  serial: number;
  username: string | null;
  status: string | null;
  osUser: string | null;
  machine: string | null;
  terminal: string | null;
  program: string | null;
  module: string | null;
  logonTime: string | null;
}

export interface DbaUser {
  username: string;
  creationDate: string | null;
  lastLogin: string | null;
  daysWithoutLogin: string | null;
  sizeGb: string | null;
  activeSessions: DbaSession[];
}

export interface CreateOracleUserRequest {
  username: string;
}

export interface CreateOracleUserResponse {
  username: string;
  completedSteps: number;
  totalSteps: number;
  auditWarning: boolean;
}

export interface OracleInstanceInfo {
  versionBanner: string;
  globalName: string;
  startupTime: string;
  daysOnline: string;
}

export interface TablespaceSummary {
  tablespaceName: string;
  totalMb: string;
  usedMb: string;
  freeMb: string;
  usedPercent: string;
  freePercent: string;
}

export interface OracleDatafile {
  tablespaceName: string;
  fileName: string;
  sizeGb: string;
  onlineStatus: string;
  autoExtensible: string;
}

export interface OracleParameter {
  parameter: string;
  value: string;
}

export interface DropOracleUserRequest {
  username: string;
  killSessions: boolean;
}

export interface KillOracleSessionRequest {
  username: string;
  sid: number;
  serial: number;
}

export interface SavedOracleConnection {
  id: number;
  username: string;
  serverIp: string;
  updatedAt: string;
}

export interface SaveOracleConnectionRequest {
  username: string;
  password: string;
  serverIp: string;
}

export function getDiagnostics(): Promise<DiagnosticsResponse> {
  return invokeBackend<DiagnosticsResponse>("get_diagnostics");
}

export interface LocalLogFile {
  name: string;
  modifiedAtUnixMs: number | null;
  sizeBytes: number;
  truncated: boolean;
  content: string;
}

export interface LocalLogsSnapshot {
  files: LocalLogFile[];
}

export function getLocalLogs(): Promise<LocalLogsSnapshot> {
  return invokeBackend<LocalLogsSnapshot>("read_local_logs");
}

export function connectOracle(
  request: OracleConnectionRequest,
): Promise<OracleConnectionResponse> {
  return invokeBackend<OracleConnectionResponseFromBackend>("connect_oracle", {
    username: request.username,
    password: request.password,
    serverIp: request.serverIp,
  }).then(mapOracleConnectionResponse);
}

export function disconnectOracle(): Promise<void> {
  return invokeBackend<void>("disconnect_oracle");
}

export function getActiveProducts(): Promise<ActiveProduct[]> {
  return invokeBackend<ActiveProduct[]>("get_active_products");
}

export function getCompanies(): Promise<CompanySummary[]> {
  return invokeBackend<CompanySummary[]>("get_companies");
}

export interface CompanyFinancialMovement {
  companyId: string | null;
  accountType: string | null;
  documentType: string | null;
  registrationId: string | null;
  complementId: string | null;
  clientName: string | null;
  documentId: string | null;
  orderId: string | null;
  titleValue: string | null;
  status: string | null;
  registrationDate: string | null;
  issueDate: string | null;
  dueDate: string | null;
  settlementDate: string | null;
  rowId: string | null;
}

export interface CompanyFinancialMovementsPage {
  items: CompanyFinancialMovement[];
  totalCount: number;
  page: number;
  pageSize: number;
}

/// Typed legacy financial filters (FUNC 000014). The frontend sends only
/// these enums/dates; the Rust adapter derives fixed predicates from them.
export type FinancialAccountTypeFilter = "ALL" | "RECEIVABLE" | "PAYABLE";
export type FinancialStatusFilter =
  | "ALL"
  | "OPEN"
  | "SETTLED_OR_CANCELLED"
  | "DISCOUNTED"
  | "EXTENDED";
export type FinancialPeriodDateType =
  | "REGISTRATION"
  | "ISSUE"
  | "DUE"
  | "SETTLEMENT";

export interface FinancialPeriodFilter {
  dateType: FinancialPeriodDateType;
  startDate: string;
  endDate: string;
}

export interface CompanyFinancialMovementsFilters {
  accountType?: FinancialAccountTypeFilter;
  status?: FinancialStatusFilter;
  period?: FinancialPeriodFilter | null;
  page?: number | null;
  pageSize?: number | null;
}

export type FinancialDocumentIdMode = "SUFFIX" | "PREFIX";

export interface FinancialMovementAlteration {
  clearOrderId?: boolean;
  clearOurNumber?: boolean;
  documentIdText?: string | null;
  documentIdMode?: FinancialDocumentIdMode;
}

export interface FinancialMovementWriteResult {
  affectedRows: number;
}

export interface FinancialCreditDeletionResult {
  deletedCredits: number;
}

export function getCompanyFinancialMovements(
  companyId: string,
  filters?: CompanyFinancialMovementsFilters,
): Promise<CompanyFinancialMovementsPage> {
  return invokeBackend<CompanyFinancialMovementsPage>(
    "get_company_financial_movements",
    { companyId, filters: filters ?? null },
  );
}

export function deleteCompanyFinancialMovements(
  companyId: string,
  rowIds: string[],
): Promise<FinancialMovementWriteResult> {
  return invokeBackend<FinancialMovementWriteResult>(
    "delete_company_financial_movements",
    { companyId, rowIds },
  );
}

export function alterCompanyFinancialMovements(
  companyId: string,
  rowIds: string[],
  alteration: FinancialMovementAlteration,
): Promise<FinancialMovementWriteResult> {
  return invokeBackend<FinancialMovementWriteResult>(
    "alter_company_financial_movements",
    { companyId, rowIds, alteration },
  );
}

export function deleteCompanyFinancialCredits(
  companyId: string,
  period?: FinancialPeriodFilter | null,
): Promise<FinancialCreditDeletionResult> {
  return invokeBackend<FinancialCreditDeletionResult>(
    "delete_company_financial_credits",
    { companyId, period: period ?? null },
  );
}

export interface MovementCleanupTable {
  tableName: string;
  rowCount: string;
  protectedTable: boolean;
}

export interface MovementCleanupAnalysis {
  tables: MovementCleanupTable[];
  protectedTables: string[];
  customProtectedTables: string[];
  suspendedReservedTables: string[];
  protectedCount: number;
  deletableCount: number;
  deletableRowCount: string;
}

export interface MovementCleanupResult {
  deletedRows: number;
  cleanedTables: number;
}

export interface MovementProtectedTablesResult {
  customProtectedTables: string[];
  suspendedReservedTables: string[];
  addedCount: number;
  removedCount: number;
}

export interface MovementSelectionTable {
  tableName: string;
  rowCount: string;
}

export interface MovementSelectionEntity {
  id: string;
  label: string;
  primaryTables: string[];
  tables: MovementSelectionTable[];
}

export interface MovementSelectionAnalysis {
  entities: MovementSelectionEntity[];
  defaultPreservedTables: string[];
  tables: MovementSelectionTable[];
}

export function analyzeMovementCleanup(): Promise<MovementCleanupAnalysis> {
  return invokeBackend<MovementCleanupAnalysis>("analyze_movement_cleanup", {});
}

export function cleanMovementTables(
  tableNames: string[],
): Promise<MovementCleanupResult> {
  return invokeBackend<MovementCleanupResult>(
    "clean_movement_tables",
    { tableNames },
    { hideLoadingOverlay: true },
  );
}

export function analyzeMovementSelection(): Promise<MovementSelectionAnalysis> {
  return invokeBackend<MovementSelectionAnalysis>(
    "analyze_movement_selection",
    {},
  );
}

export function cleanMovementSelection(
  preservedTables: string[],
): Promise<MovementCleanupResult> {
  return invokeBackend<MovementCleanupResult>(
    "clean_movement_selection",
    { preservedTables },
    { hideLoadingOverlay: true },
  );
}

export function addMovementProtectedTables(
  tableNames: string[],
): Promise<MovementProtectedTablesResult> {
  return invokeBackend<MovementProtectedTablesResult>(
    "add_movement_protected_tables",
    { tableNames },
  );
}

export function removeMovementProtectedTables(
  tableNames: string[],
): Promise<MovementProtectedTablesResult> {
  return invokeBackend<MovementProtectedTablesResult>(
    "remove_movement_protected_tables",
    { tableNames },
  );
}

/// One `(table, column)` pair reached by the legacy company operations
/// (FUNC 000004/000005), discovered by the Rust adapter from the connected
/// schema dictionary — identifiers never come from the frontend.
export interface CompanyOperationTarget {
  tableName: string;
  columnName: string;
}

export interface CompanyCnpjChangePreview {
  companyId: string;
  newCompanyId: string;
  targets: CompanyOperationTarget[];
  targetCount: number;
  destinationExists: boolean;
}

export interface CompanyCnpjChangeResult {
  updatedTables: number;
  affectedRows: number;
}

export interface CompanyDeletionValidation {
  companyId: string;
  registrationsCount: number;
  employeesCount: number;
  stockTransferReferencesCount: number;
  isDefaultCompany: boolean;
  defaultReplacementCompanyId: string | null;
  canDelete: boolean;
}

export interface CompanyDeletionResult {
  deletedTables: number;
  deletedRows: number;
  defaultReassignedTo: string | null;
}

export interface CompanyTransferPreview {
  originCompanyId: string;
  destinationCompanyId: string;
  destinationExists: boolean;
  registrationsCount: number;
  employeesCount: number;
}

export interface CompanyTransferRequest {
  originCompanyId: string;
  destinationCompanyId: string;
  transferRegistrations: boolean;
  deactivateRegistrations: boolean;
  transferEmployees: boolean;
  deactivateEmployees: boolean;
}

export interface CompanyTransferResult {
  registrationsAffected: number;
  employeesAffected: number;
}

export interface DatabaseTriggerInfo {
  name: string;
  status: string;
}

export interface DatabaseConstraintInfo {
  name: string;
  tableName: string;
  constraintType: string;
  status: string;
}

export interface DatabaseObjectsPreview {
  triggers: DatabaseTriggerInfo[];
  constraints: DatabaseConstraintInfo[];
}

export interface DatabaseObjectOracleError {
  code: string | null;
  message: string;
}

export interface DatabaseObjectOperationOutcome {
  kind: string;
  name: string;
  tableName: string | null;
  success: boolean;
  oracleError?: DatabaseObjectOracleError | null;
}

export interface DatabaseObjectsSetResult {
  enabled: boolean;
  items: DatabaseObjectOperationOutcome[];
  succeededCount: number;
  failedCount: number;
}

export function previewCompanyCnpjChange(
  companyId: string,
  newCompanyId: string,
): Promise<CompanyCnpjChangePreview> {
  return invokeBackend<CompanyCnpjChangePreview>("preview_company_cnpj_change", {
    companyId,
    newCompanyId,
  });
}

export function changeCompanyCnpj(
  companyId: string,
  newCompanyId: string,
): Promise<CompanyCnpjChangeResult> {
  return invokeBackend<CompanyCnpjChangeResult>(
    "change_company_cnpj",
    {
      companyId,
      newCompanyId,
    },
    { hideLoadingOverlay: true },
  );
}

export function validateCompanyDeletion(
  companyId: string,
): Promise<CompanyDeletionValidation> {
  return invokeBackend<CompanyDeletionValidation>(
    "validate_company_deletion",
    { companyId },
    { hideLoadingOverlay: true },
  );
}

export function deleteCompany(companyId: string): Promise<CompanyDeletionResult> {
  return invokeBackend<CompanyDeletionResult>(
    "delete_company",
    { companyId },
    { hideLoadingOverlay: true },
  );
}

export function previewCompanyTransfer(
  originCompanyId: string,
  destinationCompanyId: string,
): Promise<CompanyTransferPreview> {
  return invokeBackend<CompanyTransferPreview>("preview_company_transfer", {
    originCompanyId,
    destinationCompanyId,
  });
}

export function transferCompanyRegistrations(
  request: CompanyTransferRequest,
): Promise<CompanyTransferResult> {
  return invokeBackend<CompanyTransferResult>("transfer_company_registrations", {
    originCompanyId: request.originCompanyId,
    destinationCompanyId: request.destinationCompanyId,
    transferRegistrations: request.transferRegistrations,
    deactivateRegistrations: request.deactivateRegistrations,
    transferEmployees: request.transferEmployees,
    deactivateEmployees: request.deactivateEmployees,
  });
}

export function previewDatabaseObjects(): Promise<DatabaseObjectsPreview> {
  return invokeBackend<DatabaseObjectsPreview>("preview_database_objects", {});
}

export function setDatabaseObjectsEnabled(
  enabled: boolean,
): Promise<DatabaseObjectsSetResult> {
  return invokeBackend<DatabaseObjectsSetResult>(
    "set_database_objects_enabled",
    { enabled },
    { hideLoadingOverlay: true },
  );
}

export function getDbaUsers(): Promise<DbaUser[]> {
  return invokeBackend<DbaUser[]>("get_dba_users");
}

export function createOracleUser(
  request: CreateOracleUserRequest,
): Promise<CreateOracleUserResponse> {
  return invokeBackend<CreateOracleUserResponse>("create_oracle_user", {
    username: request.username,
  });
}

export function dropOracleUser(
  request: DropOracleUserRequest,
): Promise<void> {
  return invokeBackend<void>("drop_oracle_user", {
    username: request.username,
    killSessions: request.killSessions,
  });
}

export function killOracleSession(
  request: KillOracleSessionRequest,
): Promise<void> {
  return invokeBackend<void>("kill_oracle_session", {
    username: request.username,
    sid: request.sid,
    serial: request.serial,
  });
}

export function getOracleInstanceInfo(): Promise<OracleInstanceInfo> {
  return invokeBackend<OracleInstanceInfo>("get_oracle_instance_info");
}

export function getTablespaceSummary(): Promise<TablespaceSummary[]> {
  return invokeBackend<TablespaceSummary[]>("get_oracle_tablespace_summary");
}

export function getOracleDatafiles(): Promise<OracleDatafile[]> {
  return invokeBackend<OracleDatafile[]>("get_oracle_datafiles");
}

export function getOracleParameters(): Promise<OracleParameter[]> {
  return invokeBackend<OracleParameter[]>("get_oracle_parameters");
}

export function listSavedOracleConnections(): Promise<SavedOracleConnection[]> {
  return invokeBackend<SavedOracleConnection[]>("list_saved_oracle_connections");
}

export function saveOracleConnection(
  request: SaveOracleConnectionRequest,
): Promise<SavedOracleConnection> {
  return invokeBackend<SavedOracleConnection>("save_oracle_connection", {
    username: request.username,
    password: request.password,
    serverIp: request.serverIp,
  });
}

export function connectSavedOracleConnection(
  id: number,
): Promise<OracleConnectionResponse> {
  return invokeBackend<OracleConnectionResponseFromBackend>(
    "connect_saved_oracle_connection",
    { id },
  ).then(mapOracleConnectionResponse);
}

export function deleteSavedOracleConnection(id: number): Promise<void> {
  return invokeBackend<void>("delete_saved_oracle_connection", { id });
}
export type BackupRestoreMode = "classic" | "data_pump";

export type BackupRestoreJobState =
  | "starting"
  | "running"
  | "cancellation_requested"
  | "success"
  | "completed_with_warnings"
  | "failed"
  | "cancelled_confirmed"
  | "outcome_unconfirmed";

export interface BackupRestoreToolCapability {
  name: string;
  available: boolean;
  path: string | null;
}

export interface BackupRestoreCapabilities {
  tools: BackupRestoreToolCapability[];
}

export interface BackupRestoreConnectionSnapshot {
  generation: number;
  username: string;
  serverIp: string;
  service: string;
  port: number;
}

export interface BackupRestoreJobSnapshot {
  jobId: string;
  operation: "export" | "import";
  mode: BackupRestoreMode;
  schema: string;
  targetLabel: string;
  connection: BackupRestoreConnectionSnapshot;
  state: BackupRestoreJobState;
  sequence: number;
  stage: string;
  safeOutput?: string | null;
  diagnostic?: { code?: string | null; message: string } | null;
  progressPercent?: number | null;
  startedAtUnixMs: number;
  finishedAtUnixMs?: number | null;
}

export interface BackupRestoreJobEvent {
  jobId: string;
  sequence: number;
  timestampUnixMs: number;
  stage: string;
  state: BackupRestoreJobState;
  safeOutput?: string | null;
  diagnostic?: { code?: string | null; message: string } | null;
  progressPercent?: number | null;
}

export interface OracleDirectoryOption {
  directoryName: string;
  directoryPath: string;
}

export type BackupRestoreTableFilter =
  | { kind: "tables"; tables: string[] }
  | { kind: "exclude"; tables: string[] };

export interface BackupRestoreExportOptions {
  constraints: boolean;
  grants: boolean;
  indexes: boolean;
  triggers: boolean;
  statistics: "none" | "estimate" | "compute";
}

export type BackupRestoreCompressionFormat = "zip";

export type BackupRestoreExportDestination =
  | { location: "local"; dumpPath: string; logPath: string }
  | { location: "oracle_directory"; directory: string; dumpFilename: string; logFilename: string };

export type BackupRestoreImportSource =
  | { location: "local"; dumpPath: string; logPath: string }
  | { location: "oracle_directory"; directory: string; dumpFilename: string; logFilename: string };

export type BackupRestoreRequest =
  | {
      operation: "export";
      request: {
        mode: BackupRestoreMode;
        schema: string;
        filter?: BackupRestoreTableFilter | null;
        destination: BackupRestoreExportDestination;
        overwriteExisting?: boolean;
        exportOptions?: BackupRestoreExportOptions;
        compression?: BackupRestoreCompressionFormat | null;
      };
    }
  | {
      operation: "import";
      request: {
        mode: BackupRestoreMode;
        sourceSchema: string;
        destinationSchema: string;
        filter?: BackupRestoreTableFilter | null;
        source: BackupRestoreImportSource;
        replaceExisting?: boolean;
      };
    };

export interface StartBackupRestoreJobRequest {
  request: BackupRestoreRequest;
  password: string;
  expectedGeneration: number;
  forceOverlap?: boolean;
}

export interface BackupRestoreJobStartResponse {
  jobId: string;
  snapshot: BackupRestoreJobSnapshot;
}

export function getBackupRestoreCapabilities(): Promise<BackupRestoreCapabilities> {
  return invokeBackend<BackupRestoreCapabilities>("get_backup_restore_capabilities");
}

export function listBackupRestoreSchemas(): Promise<string[]> {
  return invokeBackend<string[]>("list_backup_restore_schemas");
}

export function listBackupRestoreTables(schema: string): Promise<string[]> {
  return invokeBackend<string[]>("list_backup_restore_tables", { schema });
}

export function listBackupRestoreDirectories(): Promise<OracleDirectoryOption[]> {
  return invokeBackend<OracleDirectoryOption[]>("list_backup_restore_directories");
}

export function startBackupRestoreJob(
  request: StartBackupRestoreJobRequest,
): Promise<BackupRestoreJobStartResponse> {
  // The Rust command takes a single `payload` argument
  // (`start_backup_restore_job(payload: StartBackupRestoreJobRequest)` in lib.rs).
  return invokeBackend<BackupRestoreJobStartResponse>("start_backup_restore_job", {
    payload: {
      request: request.request,
      password: request.password,
      expectedGeneration: request.expectedGeneration,
      forceOverlap: request.forceOverlap ?? false,
    },
  });
}

export function previewBackupRestoreCommand(
  request: BackupRestoreRequest,
  expectedGeneration: number,
): Promise<string> {
  return invokeBackend<string>("preview_backup_restore_command", {
    request,
    expectedGeneration,
  });
}

export function getBackupRestoreJob(jobId: string): Promise<BackupRestoreJobSnapshot | null> {
  return invokeBackend<BackupRestoreJobSnapshot | null>("get_backup_restore_job", { jobId });
}

export function listBackupRestoreJobs(): Promise<BackupRestoreJobSnapshot[]> {
  return invokeBackend<BackupRestoreJobSnapshot[]>("list_backup_restore_jobs");
}

export function cancelBackupRestoreJob(jobId: string): Promise<BackupRestoreJobSnapshot> {
  return invokeBackend<BackupRestoreJobSnapshot>("cancel_backup_restore_job", { jobId });
}

export function dismissBackupRestoreJob(jobId: string): Promise<void> {
  return invokeBackend<void>("dismiss_backup_restore_job", { jobId });
}

export function cancelAllBackupRestoreJobs(): Promise<boolean> {
  return invokeBackend<boolean>("cancel_all_backup_restore_jobs");
}

export function hasActiveBackupRestoreJobs(): Promise<boolean> {
  return invokeBackend<boolean>("has_active_backup_restore_jobs");
}

// ---------------------------------------------------------------------------
// Módulo Agenda (SQLite local — ver NewAgenda/decisions.md)
// ---------------------------------------------------------------------------

export interface AgendaClient {
  id: number;
  name: string;
  birthDate: string | null;
  cpf: string | null;
  rg: string | null;
  cep: string | null;
  address: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  uf: string | null;
  phone: string | null;
  phone2: string | null;
  note: string | null;
}

export interface AgendaClientInput {
  id?: number | null;
  name: string;
  birthDate?: string | null;
  cpf?: string | null;
  rg?: string | null;
  cep?: string | null;
  address?: string | null;
  number?: string | null;
  complement?: string | null;
  district?: string | null;
  city?: string | null;
  uf?: string | null;
  phone?: string | null;
  phone2?: string | null;
  note?: string | null;
}

export interface AgendaProfessional {
  id: number;
  name: string;
  specialty: string | null;
  contact: string | null;
}

export interface AgendaProfessionalInput {
  id?: number | null;
  name: string;
  specialty?: string | null;
  contact?: string | null;
}

export type AgendaAppointmentKind = "professional" | "personal";

export interface AgendaAppointment {
  id: number;
  kind: AgendaAppointmentKind;
  title: string | null;
  clientId: number | null;
  clientName: string | null;
  professionalId: number | null;
  professionalName: string | null;
  startsAt: string;
  endsAt: string;
  note: string | null;
}

export interface AgendaAppointmentInput {
  kind: AgendaAppointmentKind;
  title?: string | null;
  clientId?: number | null;
  professionalId?: number | null;
  startsAt: string;
  endsAt: string;
  note?: string | null;
}

export interface AgendaAppointmentFilter {
  from?: string | null;
  to?: string | null;
  kind?: AgendaAppointmentKind | null;
  professionalId?: number | null;
  clientId?: number | null;
}

export interface AgendaPasswordStatus {
  defined: boolean;
  unlocked: boolean;
  recoveryEmail: string | null;
}

export interface AgendaSmtpConfig {
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  hasPassword: boolean;
}

export interface AgendaSmtpConfigInput {
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  password?: string | null;
}

export function listAgendaClients(search?: string | null): Promise<AgendaClient[]> {
  return invokeBackend<AgendaClient[]>("list_agenda_clients", {
    search: search ?? null,
  });
}

export function saveAgendaClient(input: AgendaClientInput): Promise<AgendaClient> {
  return invokeBackend<AgendaClient>("save_agenda_client", { input });
}

export function deleteAgendaClient(id: number): Promise<void> {
  return invokeBackend<void>("delete_agenda_client", { id });
}

export function listAgendaProfessionals(): Promise<AgendaProfessional[]> {
  return invokeBackend<AgendaProfessional[]>("list_agenda_professionals");
}

export function saveAgendaProfessional(
  input: AgendaProfessionalInput,
): Promise<AgendaProfessional> {
  return invokeBackend<AgendaProfessional>("save_agenda_professional", { input });
}

export function deleteAgendaProfessional(id: number): Promise<void> {
  return invokeBackend<void>("delete_agenda_professional", { id });
}

export function listAgendaAppointments(
  filter: AgendaAppointmentFilter,
): Promise<AgendaAppointment[]> {
  return invokeBackend<AgendaAppointment[]>("list_agenda_appointments", { filter });
}

export function createAgendaAppointment(
  input: AgendaAppointmentInput,
): Promise<AgendaAppointment> {
  return invokeBackend<AgendaAppointment>("create_agenda_appointment", { input });
}

export function updateAgendaAppointment(
  id: number,
  input: AgendaAppointmentInput,
): Promise<AgendaAppointment> {
  return invokeBackend<AgendaAppointment>("update_agenda_appointment", { id, input });
}

export function deleteAgendaAppointment(id: number): Promise<void> {
  return invokeBackend<void>("delete_agenda_appointment", { id });
}

export function getAgendaPasswordStatus(): Promise<AgendaPasswordStatus> {
  return invokeBackend<AgendaPasswordStatus>("get_agenda_password_status");
}

export function setAgendaPassword(
  password: string,
  recoveryEmail: string,
): Promise<AgendaPasswordStatus> {
  return invokeBackend<AgendaPasswordStatus>("set_agenda_password", {
    password,
    recoveryEmail,
  });
}

export function verifyAgendaPassword(password: string): Promise<AgendaPasswordStatus> {
  return invokeBackend<AgendaPasswordStatus>("verify_agenda_password", { password });
}

export function changeAgendaPassword(
  currentPassword: string,
  newPassword: string,
  recoveryEmail: string,
): Promise<AgendaPasswordStatus> {
  return invokeBackend<AgendaPasswordStatus>("change_agenda_password", {
    currentPassword,
    newPassword,
    recoveryEmail,
  });
}

export function sendAgendaPasswordConfirmation(): Promise<string> {
  return invokeBackend<string>("send_agenda_password_confirmation");
}

export function sendAgendaPasswordRecovery(): Promise<string> {
  return invokeBackend<string>("send_agenda_password_recovery");
}

export function getAgendaSmtpConfig(): Promise<AgendaSmtpConfig> {
  return invokeBackend<AgendaSmtpConfig>("get_agenda_smtp_config");
}

export function saveAgendaSmtpConfig(
  input: AgendaSmtpConfigInput,
): Promise<AgendaSmtpConfig> {
  return invokeBackend<AgendaSmtpConfig>("save_agenda_smtp_config", { input });
}

export function removeAgendaPassword(
  currentPassword: string,
): Promise<AgendaPasswordStatus> {
  return invokeBackend<AgendaPasswordStatus>("remove_agenda_password", {
    currentPassword,
  });
}

export function lockAgenda(): Promise<void> {
  return invokeBackend<void>("lock_agenda");
}
