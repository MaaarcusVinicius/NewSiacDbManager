import { invoke } from "@tauri-apps/api/core";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { useToastStore } from "@/stores/toast-store";
import { formatIpcErrorDetails, normalizeIpcError } from "./errors";

async function invokeBackend<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const finishCommand = useBackendActivityStore.getState().beginCommand();

  try {
    return args === undefined
      ? await invoke<T>(command)
      : await invoke<T>(command, args);
  } catch (error) {
    useToastStore.getState().showToast({
      title: "Falha na operação",
      description: normalizeIpcError(error),
      details: formatIpcErrorDetails(command, error),
      variant: "destructive",
      duration: 10_000,
      fadeOutDuration: 5_000,
    });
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
}

export interface OracleConnectionRequest {
  username: string;
  password: string;
  serverIp: string;
}

export interface OracleConnectionResponse {
  serverVersion: string;
  username: string;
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
