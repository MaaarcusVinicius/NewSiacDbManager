import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeCompanyCnpj,
  getCompanies,
  previewCompanyCnpjChange,
  type CompanySummary,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { CompanyChangePage } from "./CompanyChangePage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getCompanies: vi.fn(),
  previewCompanyCnpjChange: vi.fn(),
  changeCompanyCnpj: vi.fn(),
}));

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "ADMIN",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 1,
};

const currentCompany: CompanySummary = {
  companyId: "10.654.550/0001-88",
  active: "S",
  legalName: "SIAC SISTEMAS LTDA",
  tradeName: "SIAC",
  employeeCount: "4",
  registrationCount: "9",
  financialCount: "2",
  productCount: "0",
  stockQuantity: "0",
};

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CompanyChangePage />
    </QueryClientProvider>,
  );
};

describe("CompanyChangePage (Empresas / Troca Empresa)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
    useCompanySelectionStore.setState({ selectedCompany: null });
    vi.mocked(getCompanies).mockResolvedValue([currentCompany]);
  });

  it("shows the disconnected state before any Oracle session", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Troca Empresa" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Oracle desconectado")).toBeInTheDocument();
  });

  it("previews the impact and changes the CNPJ after confirmation, updating the selection", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    useCompanySelectionStore.setState({
      selectedCompany: {
        companyId: "10.654.550/0001-88",
        legalName: "SIAC SISTEMAS LTDA",
        tradeName: "SIAC",
      },
    });
    vi.mocked(previewCompanyCnpjChange).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      newCompanyId: "01.368.970/0001-07",
      targets: [
        { tableName: "FINANCEIRO", columnName: "EMPRESA_ID" },
        { tableName: "EMPRESAS", columnName: "EMPRESA_ID" },
      ],
      targetCount: 2,
      destinationExists: false,
    });
    vi.mocked(changeCompanyCnpj).mockResolvedValue({
      updatedTables: 2,
      affectedRows: 7,
    });
    renderPage();

    expect(
      await screen.findByText(/10\.654\.550\/0001-88 — SIAC SISTEMAS LTDA/),
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText("Novo CNPJ"),
      "01368970000107",
    );
    expect(screen.getByLabelText("Novo CNPJ")).toHaveValue(
      "01.368.970/0001-07",
    );

    await user.click(
      screen.getByRole("button", { name: "Visualizar impacto" }),
    );

    expect(previewCompanyCnpjChange).toHaveBeenCalledWith(
      "10.654.550/0001-88",
      "01368970000107",
    );
    expect(await screen.findByText("FINANCEIRO")).toBeInTheDocument();
    expect(screen.getByText("Destino disponível")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Trocar CNPJ" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/ESTA AÇÃO NÃO PODERÁ SER REVERTIDA/)).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Trocar CNPJ" }),
    );

    expect(changeCompanyCnpj).toHaveBeenCalledWith(
      "10.654.550/0001-88",
      "01.368.970/0001-07",
    );
    expect(
      useCompanySelectionStore.getState().selectedCompany?.companyId,
    ).toBe("01.368.970/0001-07");
  });

  it("blocks the change when the destination CNPJ already exists", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    useCompanySelectionStore.setState({
      selectedCompany: {
        companyId: "10.654.550/0001-88",
        legalName: "SIAC SISTEMAS LTDA",
        tradeName: "SIAC",
      },
    });
    vi.mocked(previewCompanyCnpjChange).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      newCompanyId: "01.368.970/0001-07",
      targets: [{ tableName: "FINANCEIRO", columnName: "EMPRESA_ID" }],
      targetCount: 1,
      destinationExists: true,
    });
    renderPage();

    await screen.findByText(/10\.654\.550\/0001-88 — SIAC SISTEMAS LTDA/);
    await user.type(screen.getByLabelText("Novo CNPJ"), "01368970000107");
    await user.click(
      screen.getByRole("button", { name: "Visualizar impacto" }),
    );

    expect(
      await screen.findByText(/CNPJ de destino já cadastrado/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Trocar CNPJ" }),
    ).toBeDisabled();
    expect(changeCompanyCnpj).not.toHaveBeenCalled();
  });
});
