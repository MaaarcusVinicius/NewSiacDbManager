import { create } from "zustand";

export interface BeginCommandOptions {
  /** Suppresses only the generic loading overlay while keeping the app busy. */
  hideOverlay?: boolean;
}

interface BackendActivityState {
  pendingCount: number;
  overlaySuppressedCount: number;
  beginCommand: (options?: BeginCommandOptions) => () => void;
}

export const useBackendActivityStore = create<BackendActivityState>((set) => ({
  pendingCount: 0,
  overlaySuppressedCount: 0,
  beginCommand: (options) => {
    let finished = false;
    const suppressOverlay = options?.hideOverlay === true;
    set((state) => ({
      pendingCount: state.pendingCount + 1,
      overlaySuppressedCount:
        state.overlaySuppressedCount + (suppressOverlay ? 1 : 0),
    }));

    return () => {
      if (finished) {
        return;
      }

      finished = true;
      set((state) => ({
        pendingCount: Math.max(state.pendingCount - 1, 0),
        overlaySuppressedCount: suppressOverlay
          ? Math.max(state.overlaySuppressedCount - 1, 0)
          : state.overlaySuppressedCount,
      }));
    };
  },
}));
