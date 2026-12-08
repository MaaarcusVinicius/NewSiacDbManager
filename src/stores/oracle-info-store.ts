import { create } from "zustand";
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
import { normalizeIpcError } from "@/infrastructure/tauri/errors";

interface OracleInfoResource<T> {
  data: T | null;
  isLoading: boolean;
  isLoaded: boolean;
  errorMessage: string | null;
}

interface OracleInfoState {
  generation: number;
  instance: OracleInfoResource<OracleInstanceInfo>;
  tablespaces: OracleInfoResource<TablespaceSummary[]>;
  datafiles: OracleInfoResource<OracleDatafile[]>;
  parameters: OracleInfoResource<OracleParameter[]>;
  loadInstance: (force?: boolean) => Promise<void>;
  loadTablespaces: (force?: boolean) => Promise<void>;
  loadDatafiles: (force?: boolean) => Promise<void>;
  loadParameters: (force?: boolean) => Promise<void>;
  loadAll: (force?: boolean) => Promise<void>;
  reset: () => void;
}

function createResource<T>(): OracleInfoResource<T> {
  return {
    data: null,
    isLoading: false,
    isLoaded: false,
    errorMessage: null,
  };
}

export const useOracleInfoStore = create<OracleInfoState>((set, get) => ({
  generation: 0,
  instance: createResource(),
  tablespaces: createResource(),
  datafiles: createResource(),
  parameters: createResource(),

  loadInstance: async (force = false) => {
    const current = get().instance;
    if (current.isLoading || (current.isLoaded && !force)) {
      return;
    }

    const requestGeneration = get().generation;
    set((state) => ({
      instance: { ...state.instance, isLoading: true, errorMessage: null },
    }));

    try {
      const data = await getOracleInstanceInfo();
      set((state) =>
        state.generation === requestGeneration
          ? {
              instance: {
                data,
                isLoading: false,
                isLoaded: true,
                errorMessage: null,
              },
            }
          : state,
      );
    } catch (error) {
      set((state) =>
        state.generation === requestGeneration
          ? {
              instance: {
                ...state.instance,
                isLoading: false,
                isLoaded: true,
                errorMessage: normalizeIpcError(error),
              },
            }
          : state,
      );
    }
  },

  loadTablespaces: async (force = false) => {
    const current = get().tablespaces;
    if (current.isLoading || (current.isLoaded && !force)) {
      return;
    }

    const requestGeneration = get().generation;
    set((state) => ({
      tablespaces: {
        ...state.tablespaces,
        isLoading: true,
        errorMessage: null,
      },
    }));

    try {
      const data = await getTablespaceSummary();
      set((state) =>
        state.generation === requestGeneration
          ? {
              tablespaces: {
                data,
                isLoading: false,
                isLoaded: true,
                errorMessage: null,
              },
            }
          : state,
      );
    } catch (error) {
      set((state) =>
        state.generation === requestGeneration
          ? {
              tablespaces: {
                ...state.tablespaces,
                isLoading: false,
                isLoaded: true,
                errorMessage: normalizeIpcError(error),
              },
            }
          : state,
      );
    }
  },

  loadDatafiles: async (force = false) => {
    const current = get().datafiles;
    if (current.isLoading || (current.isLoaded && !force)) {
      return;
    }

    const requestGeneration = get().generation;
    set((state) => ({
      datafiles: { ...state.datafiles, isLoading: true, errorMessage: null },
    }));

    try {
      const data = await getOracleDatafiles();
      set((state) =>
        state.generation === requestGeneration
          ? {
              datafiles: {
                data,
                isLoading: false,
                isLoaded: true,
                errorMessage: null,
              },
            }
          : state,
      );
    } catch (error) {
      set((state) =>
        state.generation === requestGeneration
          ? {
              datafiles: {
                ...state.datafiles,
                isLoading: false,
                isLoaded: true,
                errorMessage: normalizeIpcError(error),
              },
            }
          : state,
      );
    }
  },

  loadParameters: async (force = false) => {
    const current = get().parameters;
    if (current.isLoading || (current.isLoaded && !force)) {
      return;
    }

    const requestGeneration = get().generation;
    set((state) => ({
      parameters: { ...state.parameters, isLoading: true, errorMessage: null },
    }));

    try {
      const data = await getOracleParameters();
      set((state) =>
        state.generation === requestGeneration
          ? {
              parameters: {
                data,
                isLoading: false,
                isLoaded: true,
                errorMessage: null,
              },
            }
          : state,
      );
    } catch (error) {
      set((state) =>
        state.generation === requestGeneration
          ? {
              parameters: {
                ...state.parameters,
                isLoading: false,
                isLoaded: true,
                errorMessage: normalizeIpcError(error),
              },
            }
          : state,
      );
    }
  },

  loadAll: async (force = false) => {
    const {
      loadInstance,
      loadTablespaces,
      loadDatafiles,
      loadParameters,
    } = get();
    await Promise.all([
      loadInstance(force),
      loadTablespaces(force),
      loadDatafiles(force),
      loadParameters(force),
    ]);
  },

  reset: () => {
    set((state) => ({
      generation: state.generation + 1,
      instance: createResource(),
      tablespaces: createResource(),
      datafiles: createResource(),
      parameters: createResource(),
    }));
  },
}));
