import { beforeEach, describe, expect, it } from "vitest";
import type { CompanySummary } from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "./company-selection-store";

const company: CompanySummary = {
  companyId: "01.368.970/0001-07",
  active: "S",
  legalName: "SIAC SISTEMAS LTDA",
  tradeName: "SIAC SISTEMAS",
  employeeCount: "52",
  registrationCount: "720",
  financialCount: "6452",
  productCount: "485",
  stockQuantity: "172029.0000",
};

describe("companySelectionStore", () => {
  beforeEach(() => {
    useCompanySelectionStore.setState({ selectedCompany: null });
  });

  it("selects a company by its trimmed identifier and display names", () => {
    const selected = useCompanySelectionStore.getState().selectCompany({
      ...company,
      companyId: " 01.368.970/0001-07 ",
    });

    expect(selected).toBe(true);
    expect(useCompanySelectionStore.getState().selectedCompany).toEqual({
      companyId: "01.368.970/0001-07",
      legalName: "SIAC SISTEMAS LTDA",
      tradeName: "SIAC SISTEMAS",
    });
  });

  it("rejects a company without identifier and keeps the current selection", () => {
    useCompanySelectionStore.getState().selectCompany(company);

    const selected = useCompanySelectionStore
      .getState()
      .selectCompany({ ...company, companyId: "  " });

    expect(selected).toBe(false);
    expect(
      useCompanySelectionStore.getState().selectedCompany?.companyId,
    ).toBe("01.368.970/0001-07");
  });

  it("clears the selection", () => {
    useCompanySelectionStore.getState().selectCompany(company);

    useCompanySelectionStore.getState().clearSelection();

    expect(useCompanySelectionStore.getState().selectedCompany).toBeNull();
  });
});
