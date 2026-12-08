import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOracleDatafiles,
  getOracleInstanceInfo,
  getOracleParameters,
  getTablespaceSummary,
} from "@/infrastructure/tauri/commands";
import type {
  OracleDatafile,
  OracleInstanceInfo,
  OracleParameter,
  TablespaceSummary,
} from "@/infrastructure/tauri/commands";
import { useOracleInfoStore } from "./oracle-info-store";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getOracleDatafiles: vi.fn(),
  getOracleInstanceInfo: vi.fn(),
  getOracleParameters: vi.fn(),
  getTablespaceSummary: vi.fn(),
}));

const instance: OracleInstanceInfo = {
  versionBanner: "Oracle Database 19c",
  globalName: "ORCL.ORACLE",
  startupTime: "30/11/2026 07:44:11",
  daysOnline: "4",
};

const tablespace: TablespaceSummary = {
  tablespaceName: "DADOS",
  totalMb: "100.00",
  usedMb: "100.00",
  freeMb: "0.00",
  usedPercent: "100.00",
  freePercent: "0.00",
};

const datafile: OracleDatafile = {
  tablespaceName: "DADOS",
  fileName: "C:\\ORACLE\\ORADATA\\ORCL\\DADOS01.DBF",
  sizeGb: "31.00",
  onlineStatus: "ONLINE",
  autoExtensible: "NO",
};

const parameter: OracleParameter = {
  parameter: "OPEN_CURSORS",
  value: "300",
};

describe("OracleInfoStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleInfoStore.getState().reset();
    vi.mocked(getOracleInstanceInfo).mockResolvedValue(instance);
    vi.mocked(getOracleParameters).mockResolvedValue([parameter]);
    vi.mocked(getTablespaceSummary).mockResolvedValue([tablespace]);
    vi.mocked(getOracleDatafiles).mockResolvedValue([datafile]);
  });

  it("loads all information independently and caches the results", async () => {
    await useOracleInfoStore.getState().loadAll();

    expect(getOracleInstanceInfo).toHaveBeenCalledOnce();
    expect(getOracleParameters).toHaveBeenCalledOnce();
    expect(getTablespaceSummary).toHaveBeenCalledOnce();
    expect(getOracleDatafiles).toHaveBeenCalledOnce();
    expect(useOracleInfoStore.getState().instance.data).toEqual(instance);
    expect(useOracleInfoStore.getState().parameters.data).toEqual([parameter]);
    expect(useOracleInfoStore.getState().tablespaces.data).toEqual([tablespace]);
    expect(useOracleInfoStore.getState().datafiles.data).toEqual([datafile]);

    await useOracleInfoStore.getState().loadInstance();
    await useOracleInfoStore.getState().loadParameters();
    await useOracleInfoStore.getState().loadTablespaces();
    await useOracleInfoStore.getState().loadDatafiles();

    expect(getOracleInstanceInfo).toHaveBeenCalledOnce();
    expect(getOracleParameters).toHaveBeenCalledOnce();
    expect(getTablespaceSummary).toHaveBeenCalledOnce();
    expect(getOracleDatafiles).toHaveBeenCalledOnce();
  });

  it("keeps successful sections when one Oracle query fails", async () => {
    vi.mocked(getTablespaceSummary).mockRejectedValue({
      code: "ORACLE_TABLESPACE_QUERY_FAILED",
      message: "private Oracle details",
    });

    await useOracleInfoStore.getState().loadAll();

    const state = useOracleInfoStore.getState();
    expect(state.instance.data).toEqual(instance);
    expect(state.instance.errorMessage).toBeNull();
    expect(state.tablespaces.data).toBeNull();
    expect(state.tablespaces.errorMessage).toBe(
      "Não foi possível consultar os tablespaces Oracle.",
    );
    expect(state.datafiles.data).toEqual([datafile]);
  });

  it("keeps Oracle parameters available when the instance query fails", async () => {
    vi.mocked(getOracleInstanceInfo).mockRejectedValue({
      code: "ORACLE_INSTANCE_QUERY_FAILED",
      message: "private Oracle details",
    });

    await useOracleInfoStore.getState().loadAll();

    const state = useOracleInfoStore.getState();
    expect(state.parameters.data).toEqual([parameter]);
    expect(state.parameters.errorMessage).toBeNull();
    expect(state.instance.data).toBeNull();
    expect(state.instance.errorMessage).toBe(
      "Não foi possível consultar os dados da instância Oracle.",
    );
  });

  it("forces an explicit refresh while cached data avoids duplicate loading", async () => {
    const store = useOracleInfoStore.getState();
    await store.loadInstance();
    await useOracleInfoStore.getState().loadInstance();
    expect(getOracleInstanceInfo).toHaveBeenCalledOnce();

    await useOracleInfoStore.getState().loadInstance(true);
    expect(getOracleInstanceInfo).toHaveBeenCalledTimes(2);
  });

  it("force-refreshes all four Oracle information resources", async () => {
    await useOracleInfoStore.getState().loadAll();

    await useOracleInfoStore.getState().loadAll(true);

    expect(getOracleInstanceInfo).toHaveBeenCalledTimes(2);
    expect(getTablespaceSummary).toHaveBeenCalledTimes(2);
    expect(getOracleDatafiles).toHaveBeenCalledTimes(2);
    expect(getOracleParameters).toHaveBeenCalledTimes(2);
  });

  it("discards results from an Oracle connection that was reset", async () => {
    let resolveDatafiles: (data: OracleDatafile[]) => void = () => undefined;
    vi.mocked(getOracleDatafiles).mockReturnValue(
      new Promise((resolve) => {
        resolveDatafiles = resolve;
      }),
    );

    const pendingLoad = useOracleInfoStore.getState().loadDatafiles();
    useOracleInfoStore.getState().reset();
    resolveDatafiles([datafile]);
    await pendingLoad;

    expect(useOracleInfoStore.getState().datafiles).toEqual({
      data: null,
      isLoading: false,
      isLoaded: false,
      errorMessage: null,
    });
  });
});
