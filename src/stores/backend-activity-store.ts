import { create } from "zustand";

interface BackendActivityState {
  pendingCount: number;
  beginCommand: () => () => void;
}

export const useBackendActivityStore = create<BackendActivityState>((set) => ({
  pendingCount: 0,
  beginCommand: () => {
    let finished = false;
    set((state) => ({ pendingCount: state.pendingCount + 1 }));

    return () => {
      if (finished) {
        return;
      }

      finished = true;
      set((state) => ({
        pendingCount: Math.max(state.pendingCount - 1, 0),
      }));
    };
  },
}));
