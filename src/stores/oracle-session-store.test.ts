import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectOracle,
  connectSavedOracleConnection,
  disconnectOracle,
} from "@/infrastructure/tauri/commands";
import type {
  OracleConnectionRequest,
  OracleConnectionResponse,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "./company-selection-store";
import { useOracleSessionStore } from "./oracle-session-store";

const oracleInfoStore = vi.hoisted(() => ({
  reset: vi.fn(),
  loadAll: vi.fn(),
}));

vi.mock("@/infrastructure/tauri/commands", () => ({
  connectOracle: vi.fn(),
  connectSavedOracleConnection: vi.fn(),
  disconnectOracle: vi.fn(),
  getActiveProducts: vi.fn(),
}));

vi.mock("@/stores/oracle-info-store", () => ({
  useOracleInfoStore: {
    getState: () => oracleInfoStore,
  },
}));

const manualConnection: OracleConnectionResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "ADMIN",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 41,
};

const savedConnection: OracleConnectionResponse = {
  serverVersion: "19.3.0.0.0",
  username: "REPORT",
  schema: "REPORT",
  serverIp: "192.168.0.207",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 42,
};

describe("OracleSessionStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      connectionRevision: 0,
      products: [],
      productsLoaded: false,
    });
    useCompanySelectionStore.setState({ selectedCompany: null });
  });

  it("preserves metadata from a manual connection and increments the local revision", async () => {
    vi.mocked(connectOracle).mockResolvedValue(manualConnection);
    useOracleSessionStore.setState({ connectionRevision: 5 });
    useCompanySelectionStore.setState({
      selectedCompany: {
        companyId: "01.368.970/0001-07",
        legalName: "SIAC SISTEMAS LTDA",
        tradeName: null,
      },
    });

    await useOracleSessionStore.getState().connect({
      username: "ADMIN",
      serverIp: "192.168.0.206",
    } as OracleConnectionRequest);

    expect(useOracleSessionStore.getState().connection).toEqual(manualConnection);
    expect(useCompanySelectionStore.getState().selectedCompany).toBeNull();
    expect(useOracleSessionStore.getState().connectionRevision).toBe(6);
    expect(oracleInfoStore.reset).toHaveBeenCalled();
    expect(oracleInfoStore.loadAll).not.toHaveBeenCalled();
  });

  it("preserves metadata from a saved connection and increments the local revision", async () => {
    vi.mocked(connectSavedOracleConnection).mockResolvedValue(savedConnection);
    useOracleSessionStore.setState({ connectionRevision: 8 });

    await useOracleSessionStore.getState().connectSaved(12);

    expect(useOracleSessionStore.getState().connection).toEqual(savedConnection);
    expect(useOracleSessionStore.getState().connectionRevision).toBe(9);
    expect(oracleInfoStore.reset).toHaveBeenCalled();
    expect(oracleInfoStore.loadAll).not.toHaveBeenCalled();
  });

  it("clears the connection and increments the local revision after disconnect", async () => {
    vi.mocked(disconnectOracle).mockResolvedValue(undefined);
    useOracleSessionStore.setState({
      connection: manualConnection,
      connectionRevision: 11,
    });
    useCompanySelectionStore.setState({
      selectedCompany: {
        companyId: "01.368.970/0001-07",
        legalName: "SIAC SISTEMAS LTDA",
        tradeName: null,
      },
    });

    await useOracleSessionStore.getState().disconnect();

    expect(useOracleSessionStore.getState().connection).toBeNull();
    expect(useCompanySelectionStore.getState().selectedCompany).toBeNull();
    expect(useOracleSessionStore.getState().connectionRevision).toBe(12);
  });
});
