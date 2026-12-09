import { create } from "zustand";
import {
  connectSavedOracleConnection,
  connectOracle,
  disconnectOracle,
  getActiveProducts,
} from "@/infrastructure/tauri/commands";
import type {
  ActiveProduct,
  OracleConnectionRequest,
  OracleConnectionResponse,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleInfoStore } from "@/stores/oracle-info-store";

interface OracleSessionState {
  connection: OracleConnectionResponse | null;
  connectionRevision: number;
  products: ActiveProduct[];
  productsLoaded: boolean;
  connect: (request: OracleConnectionRequest) => Promise<void>;
  connectSaved: (id: number) => Promise<void>;
  disconnect: () => Promise<void>;
  loadActiveProducts: () => Promise<void>;
}

export const useOracleSessionStore = create<OracleSessionState>((set) => ({
  connection: null,
  connectionRevision: 0,
  products: [],
  productsLoaded: false,
  connect: async (request) => {
    const connection = await connectOracle(request);
    useCompanySelectionStore.getState().clearSelection();
    useOracleInfoStore.getState().reset();
    set((state) => ({
      connection,
      connectionRevision: state.connectionRevision + 1,
      products: [],
      productsLoaded: false,
    }));
    // Connecting only establishes the Oracle session. Information queries
    // load on demand from the Informações Oracle page.
  },
  connectSaved: async (id) => {
    const connection = await connectSavedOracleConnection(id);
    useCompanySelectionStore.getState().clearSelection();
    useOracleInfoStore.getState().reset();
    set((state) => ({
      connection,
      connectionRevision: state.connectionRevision + 1,
      products: [],
      productsLoaded: false,
    }));
  },
  disconnect: async () => {
    await disconnectOracle();
    useCompanySelectionStore.getState().clearSelection();
    useOracleInfoStore.getState().reset();
    set((state) => ({
      connection: null,
      connectionRevision: state.connectionRevision + 1,
      products: [],
      productsLoaded: false,
    }));
  },
  loadActiveProducts: async () => {
    const products = await getActiveProducts();
    set({ products, productsLoaded: true });
  },
}));
