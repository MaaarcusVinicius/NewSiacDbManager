import { create } from "zustand";
import type { CompanySummary } from "@/infrastructure/tauri/commands";

/**
 * Explicit company context for the current Oracle session, replacing the
 * legacy global state selected in `dbPrincipalEmpresasDblClick`. Kept only
 * in memory (never persisted): it is cleared on every Oracle
 * connect/disconnect by the session store.
 */
export interface SelectedCompany {
  companyId: string;
  legalName: string | null;
  tradeName: string | null;
}

interface CompanySelectionState {
  selectedCompany: SelectedCompany | null;
  selectCompany: (company: CompanySummary) => boolean;
  clearSelection: () => void;
}

export const useCompanySelectionStore =
  create<CompanySelectionState>((set) => ({
    selectedCompany: null,

    selectCompany: (company) => {
      const companyId = company.companyId?.trim();
      if (!companyId) {
        return false;
      }
      set({
        selectedCompany: {
          companyId,
          legalName: company.legalName,
          tradeName: company.tradeName,
        },
      });
      return true;
    },

    clearSelection: () => set({ selectedCompany: null }),
  }));
