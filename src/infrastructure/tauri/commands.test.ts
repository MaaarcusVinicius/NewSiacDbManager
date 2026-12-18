import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
  analyzeMovementSelection,
  changeCompanyCnpj,
  cleanMovementSelection,
  cleanMovementTables,
  createOracleUser,
  connectSavedOracleConnection,
  deleteCompany,
  deleteSavedOracleConnection,
  dismissBackupRestoreJob,
  getCompanyFinancialMovements,
  getOracleDatafiles,
  getOracleInstanceInfo,
  getOracleParameters,
  getTablespaceSummary,
  killOracleSession,
  listSavedOracleConnections,
  saveOracleConnection,
  setDatabaseObjectsEnabled,
  startBackupRestoreJob,
  validateCompanyDeletion,
  verifyAgendaPassword,
} from "./commands";
import { useToastStore } from "@/stores/toast-store";
import { useBackendActivityStore } from "@/stores/backend-activity-store";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("saved Oracle connection commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBackendActivityStore.setState({ pendingCount: 0 });
  });

  it("lists only saved connection summaries", async () => {
    vi.mocked(invoke).mockResolvedValue([]);

    await listSavedOracleConnections();

    expect(invoke).toHaveBeenCalledWith("list_saved_oracle_connections");
  });

  it("saves the credentials only on the explicit save command", async () => {
    vi.mocked(invoke).mockResolvedValue({
      id: 8,
      username: "ADMIN",
      serverIp: "192.168.0.206",
      updatedAt: "2026-12-04 10:00:00",
    });

    await saveOracleConnection({
      username: "ADMIN",
      password: "typed-secret",
      serverIp: "192.168.0.206",
    });

    expect(invoke).toHaveBeenCalledWith("save_oracle_connection", {
      username: "ADMIN",
      password: "typed-secret",
      serverIp: "192.168.0.206",
    });
  });

  it("connects from the backend using only the saved connection id", async () => {
    vi.mocked(invoke).mockResolvedValue({
      serverVersion: "19.3.0.0.0",
      username: "ADMIN",
      schema: "ADMIN",
      serverIp: "192.168.0.206",
      port: 1521,
      service: "ORCL",
      generation: 42,
    });

    await expect(connectSavedOracleConnection(8)).resolves.toEqual({
      serverVersion: "19.3.0.0.0",
      username: "ADMIN",
      schema: "ADMIN",
      serverIp: "192.168.0.206",
      port: 1521,
      service: "ORCL",
      connectionGeneration: 42,
    });

    expect(invoke).toHaveBeenCalledWith("connect_saved_oracle_connection", {
      id: 8,
    });
  });

  it("deletes a saved connection by id", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);

    await deleteSavedOracleConnection(8);

    expect(invoke).toHaveBeenCalledWith("delete_saved_oracle_connection", {
      id: 8,
    });
  });
});

describe("Oracle DBA information commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBackendActivityStore.setState({ pendingCount: 0 });
  });

  it("requests instance information from the dedicated backend command", async () => {
    vi.mocked(invoke).mockResolvedValue({
      versionBanner: "Oracle Database 19c",
      globalName: "ORCL.ORACLE",
      startupTime: "30/11/2026 07:44:11",
      daysOnline: "4",
    });

    await getOracleInstanceInfo();

    expect(invoke).toHaveBeenCalledWith("get_oracle_instance_info");
  });

  it("requests the tablespace summary independently", async () => {
    vi.mocked(invoke).mockResolvedValue([]);

    await getTablespaceSummary();

    expect(invoke).toHaveBeenCalledWith("get_oracle_tablespace_summary");
  });

  it("requests datafiles independently", async () => {
    vi.mocked(invoke).mockResolvedValue([]);

    await getOracleDatafiles();

    expect(invoke).toHaveBeenCalledWith("get_oracle_datafiles");
  });

  it("requests Oracle parameters from the named read-only backend command", async () => {
    vi.mocked(invoke).mockResolvedValue([
      { parameter: "OPEN_CURSORS", value: "300" },
    ]);

    await getOracleParameters();

    expect(invoke).toHaveBeenCalledWith("get_oracle_parameters");
  });
});

describe("Oracle DBA mutation commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBackendActivityStore.setState({ pendingCount: 0 });
  });

  it("sends only the validated username to the named creation command", async () => {
    const result = {
      username: "NOVO_USER",
      completedSteps: 5,
      totalSteps: 5,
      auditWarning: false,
    };
    vi.mocked(invoke).mockResolvedValue(result);

    await expect(createOracleUser({ username: "NOVO_USER" })).resolves.toEqual(
      result,
    );

    expect(invoke).toHaveBeenCalledWith("create_oracle_user", {
      username: "NOVO_USER",
    });
  });
});

describe("backup/restore commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBackendActivityStore.setState({ pendingCount: 0 });
  });

  it("dismisses a terminal job by id", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);

    await dismissBackupRestoreJob("backup-restore-2");

    expect(invoke).toHaveBeenCalledWith("dismiss_backup_restore_job", {
      jobId: "backup-restore-2",
    });
  });

  it("wraps the start-job arguments in the single `payload` key the Rust command expects", async () => {
    vi.mocked(invoke).mockResolvedValue({ jobId: "br-1", snapshot: {} });
    const request = {
      operation: "export",
      request: {
        mode: "classic",
        schema: "ADMIN",
        destination: {
          location: "local",
          dumpPath: String.raw`D:\Backup\backup.dmp`,
          logPath: String.raw`D:\Backup\backup.log`,
        },
        overwriteExisting: false,
      },
    } as const;

    await startBackupRestoreJob({
      request,
      password: "typed-secret",
      expectedGeneration: 7,
    });

    expect(invoke).toHaveBeenCalledWith("start_backup_restore_job", {
      payload: {
        request,
        password: "typed-secret",
        expectedGeneration: 7,
        forceOverlap: false,
      },
    });
  });
});

describe("backend command error notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    useBackendActivityStore.setState({ pendingCount: 0 });
  });

  it("keeps the loading state active until the backend command resolves", async () => {
    let completeRequest!: (
      result: Awaited<ReturnType<typeof getOracleInstanceInfo>>,
    ) => void;
    const response = {
      versionBanner: "Oracle Database 19c",
      globalName: "ORCL.ORACLE",
      startupTime: "30/11/2026 07:44:11",
      daysOnline: "4",
    };
    const pendingRequest = new Promise<typeof response>((resolve) => {
      completeRequest = resolve;
    });
    vi.mocked(invoke).mockReturnValue(pendingRequest);

    const request = getOracleInstanceInfo();

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);

    completeRequest(response);
    await expect(request).resolves.toEqual(response);

    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
  });

  it("suppresses the generic overlay for the database objects batch", async () => {
    vi.mocked(invoke).mockResolvedValue({
      enabled: false,
      items: [],
      succeededCount: 0,
      failedCount: 0,
    });

    const request = setDatabaseObjectsEnabled(false);

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    await request;

    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("suppresses the generic overlay while movement cleanup waits for Oracle", async () => {
    vi.mocked(invoke).mockResolvedValue({ deletedRows: 42, cleanedTables: 1 });

    const request = cleanMovementTables(["MOVIMENTO_A"]);

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    await expect(request).resolves.toEqual({
      deletedRows: 42,
      cleanedTables: 1,
    });
    expect(invoke).toHaveBeenCalledWith("clean_movement_tables", {
      tableNames: ["MOVIMENTO_A"],
    });
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("suppresses the generic overlay while the company CNPJ change waits for Oracle", async () => {
    vi.mocked(invoke).mockResolvedValue({
      updatedTables: 2,
      affectedRows: 7,
    });

    const request = changeCompanyCnpj(
      "10.654.550/0001-88",
      "01.368.970/0001-07",
    );

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    await expect(request).resolves.toEqual({
      updatedTables: 2,
      affectedRows: 7,
    });
    expect(invoke).toHaveBeenCalledWith("change_company_cnpj", {
      companyId: "10.654.550/0001-88",
      newCompanyId: "01.368.970/0001-07",
    });
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("validates company deletion without showing the generic overlay", async () => {
    vi.mocked(invoke).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      registrationsCount: 0,
      employeesCount: 0,
      stockTransferReferencesCount: 0,
      isDefaultCompany: false,
      defaultReplacementCompanyId: null,
      canDelete: true,
    });

    const request = validateCompanyDeletion("10.654.550/0001-88");

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    await expect(request).resolves.toEqual({
      companyId: "10.654.550/0001-88",
      registrationsCount: 0,
      employeesCount: 0,
      stockTransferReferencesCount: 0,
      isDefaultCompany: false,
      defaultReplacementCompanyId: null,
      canDelete: true,
    });
    expect(invoke).toHaveBeenCalledWith("validate_company_deletion", {
      companyId: "10.654.550/0001-88",
    });
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("suppresses the generic overlay while company deletion waits for Oracle", async () => {
    vi.mocked(invoke).mockResolvedValue({
      deletedTables: 2,
      deletedRows: 11,
      defaultReassignedTo: null,
    });

    const request = deleteCompany("10.654.550/0001-88");

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    await expect(request).resolves.toEqual({
      deletedTables: 2,
      deletedRows: 11,
      defaultReassignedTo: null,
    });
    expect(invoke).toHaveBeenCalledWith("delete_company", {
      companyId: "10.654.550/0001-88",
    });
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("requests the Selection analysis and suppresses the generic overlay during its cleanup", async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      entities: [],
      defaultPreservedTables: [],
      tables: [],
    });
    await expect(analyzeMovementSelection()).resolves.toEqual({
      entities: [],
      defaultPreservedTables: [],
      tables: [],
    });
    expect(invoke).toHaveBeenCalledWith("analyze_movement_selection", {});

    vi.mocked(invoke).mockResolvedValueOnce({
      deletedRows: 1,
      cleanedTables: 1,
    });
    const request = cleanMovementSelection(["CADASTROS"]);
    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);
    await expect(request).resolves.toEqual({
      deletedRows: 1,
      cleanedTables: 1,
    });
    expect(invoke).toHaveBeenLastCalledWith("clean_movement_selection", {
      preservedTables: ["CADASTROS"],
    });
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });

  it("shows original Oracle errors in a persistent toast and still rejects", async () => {
    const oracleMessage = "ORA-01031: insufficient privileges";
    const error = {
      code: "DBA_KILL_SESSION_FAILED",
      oracleError: {
        code: "ORA-01031",
        message: oracleMessage,
      },
    };
    vi.mocked(invoke).mockRejectedValue(error);

    await expect(
      killOracleSession({ username: "EMILIOR", sid: 13, serial: 5039 }),
    ).rejects.toBe(error);

    expect(useToastStore.getState().toasts).toMatchObject([
      {
        title: "Falha na operação",
        description:
          "Não foi possível encerrar a sessão Oracle. Verifique as permissões e consulte os logs locais.",
        details:
          `Comando: kill_oracle_session\nCódigo do backend: DBA_KILL_SESSION_FAILED\nCódigo Oracle: ORA-01031\nMensagem original do Oracle:\n${oracleMessage}`,
        variant: "destructive",
        duration: 10_000,
        fadeOutDuration: 5_000,
      },
    ]);
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
  });

  it("rejects a wrong Agenda password without a technical toast", async () => {
    useToastStore.setState({ toasts: [] });
    const error = { code: "AGENDA_INVALID_PASSWORD" };
    vi.mocked(invoke).mockRejectedValue(error);

    await expect(verifyAgendaPassword("wrong-password")).rejects.toBe(error);

    expect(useToastStore.getState().toasts).toHaveLength(0);
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
  });

  it("requests financial movements by company id only", async () => {
    vi.mocked(invoke).mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 50,
    });

    await getCompanyFinancialMovements("01.368.970/0001-07");

    expect(invoke).toHaveBeenCalledWith("get_company_financial_movements", {
      companyId: "01.368.970/0001-07",
      filters: null,
    });
  });

  it("forwards typed legacy financial filters", async () => {
    vi.mocked(invoke).mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 2,
      pageSize: 50,
    });

    await getCompanyFinancialMovements("01.368.970/0001-07", {
      accountType: "RECEIVABLE",
      status: "OPEN",
      period: {
        dateType: "DUE",
        startDate: "2026-01-01",
        endDate: "2026-12-31",
      },
      page: 2,
      pageSize: 50,
    });

    expect(invoke).toHaveBeenCalledWith("get_company_financial_movements", {
      companyId: "01.368.970/0001-07",
      filters: {
        accountType: "RECEIVABLE",
        status: "OPEN",
        period: {
          dateType: "DUE",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
        },
        page: 2,
        pageSize: 50,
      },
    });
  });
});
