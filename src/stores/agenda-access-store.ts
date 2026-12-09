import { create } from "zustand";
import {
  getAgendaPasswordStatus,
  lockAgenda,
  verifyAgendaPassword,
} from "@/infrastructure/tauri/commands";

interface AgendaAccessState {
  /** `null` enquanto o status ainda não foi consultado. */
  defined: boolean | null;
  unlocked: boolean;
  recoveryEmail: string | null;
  refresh: () => Promise<void>;
  unlock: (password: string) => Promise<void>;
  /** Encerra a sessão do módulo no backend e localmente (requer senha ao voltar). */
  lock: () => Promise<void>;
  markDefined: (
    defined: boolean,
    unlocked: boolean,
    recoveryEmail?: string | null,
  ) => void;
}

export const useAgendaAccessStore = create<AgendaAccessState>()((set) => ({
  defined: null,
  unlocked: false,
  recoveryEmail: null,
  refresh: async () => {
    const status = await getAgendaPasswordStatus();
    set({
      defined: status.defined,
      unlocked: status.unlocked,
      recoveryEmail: status.recoveryEmail ?? null,
    });
  },
  unlock: async (password) => {
    const status = await verifyAgendaPassword(password);
    set({
      defined: status.defined,
      unlocked: status.unlocked,
      recoveryEmail: status.recoveryEmail ?? null,
    });
  },
  lock: async () => {
    try {
      await lockAgenda();
    } catch {
      // Mesmo se o backend não responder, a sessão local é encerrada:
      // o gate volta a pedir a senha ao retornar à Agenda.
    } finally {
      set({ unlocked: false });
    }
  },
  markDefined: (defined, unlocked, recoveryEmail) =>
    set({ defined, unlocked, recoveryEmail: recoveryEmail ?? null }),
}));
