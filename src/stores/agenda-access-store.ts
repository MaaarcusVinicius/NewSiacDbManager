import { create } from "zustand";
import {
  getAgendaPasswordStatus,
  verifyAgendaPassword,
} from "@/infrastructure/tauri/commands";

interface AgendaAccessState {
  /** `null` enquanto o status ainda não foi consultado. */
  defined: boolean | null;
  unlocked: boolean;
  refresh: () => Promise<void>;
  unlock: (password: string) => Promise<void>;
  markDefined: (defined: boolean, unlocked: boolean) => void;
}

export const useAgendaAccessStore = create<AgendaAccessState>()((set) => ({
  defined: null,
  unlocked: false,
  refresh: async () => {
    const status = await getAgendaPasswordStatus();
    set({ defined: status.defined, unlocked: status.unlocked });
  },
  unlock: async (password) => {
    const status = await verifyAgendaPassword(password);
    set({ defined: status.defined, unlocked: status.unlocked });
  },
  markDefined: (defined, unlocked) => set({ defined, unlocked }),
}));
