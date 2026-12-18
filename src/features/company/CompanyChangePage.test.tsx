import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeCompanyCnpj,
  getCompanies,
  previewCompanyCnpjChange,
  type CompanyCnpjChangeResult,
  type CompanySummary,
} from "@/infrastructure/tauri/commands";
import {
  listenCompanyOperationProgress,
  type CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { CompanyChangePage } from "./CompanyChangePage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getCompanies: vi.fn(),
  previewCompanyCnpjChange: vi.fn(),
  changeCompanyCnpj: vi.fn(),
}));

vi.mock("@/infrastructure/tauri/events", () => ({
  listenCompanyOperationProgress: vi.fn(),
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
    vi.mocked(listenCompanyOperationProgress).mockResolvedValue(() => {});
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
    expect(
      within(dialog).getByRole("heading", {
        name: "Confirmar troca de CNPJ",
      }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("SIAC SISTEMAS LTDA")).toBeInTheDocument();
    const origin = within(dialog).getByTestId("company-cnpj-change-origin");
    expect(within(origin).getByText("10.654.550/0001-88")).toBeInTheDocument();
    expect(origin).toHaveClass("bg-muted/40");
    const destination = within(dialog).getByTestId(
      "company-cnpj-change-destination",
    );
    expect(
      within(destination).getByText("01.368.970/0001-07"),
    ).toBeInTheDocument();
    expect(destination).toHaveClass("bg-success/10");
    expect(
      within(dialog).getByTestId("company-cnpj-change-animation"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByTestId("company-cnpj-change-summary"),
    ).toHaveTextContent("2 coluna(s) em 2 tabela(s)");
    expect(
      within(dialog).getByText(/Esta ação é irreversível/),
    ).toBeInTheDocument();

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

  it("shows real staged progress with current table while changing the CNPJ", async () => {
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
    let resolveChange!: (value: CompanyCnpjChangeResult) => void;
    vi.mocked(changeCompanyCnpj).mockReturnValue(
      new Promise((resolve) => {
        resolveChange = resolve;
      }),
    );
    let progressHandler:
      | ((event: CompanyOperationProgressEvent) => void)
      | undefined;
    vi.mocked(listenCompanyOperationProgress).mockImplementation(
      async (handler) => {
        progressHandler = handler;
        return () => {};
      },
    );
    renderPage();

    await screen.findByText(/10\.654\.550\/0001-88 — SIAC SISTEMAS LTDA/);
    await user.type(screen.getByLabelText("Novo CNPJ"), "01368970000107");
    await user.click(
      screen.getByRole("button", { name: "Visualizar impacto" }),
    );
    await screen.findByText("Destino disponível");

    await user.click(screen.getByRole("button", { name: "Trocar CNPJ" }));
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: "Trocar CNPJ" }),
    );

    await waitFor(() => expect(progressHandler).toBeDefined());
    act(() => {
      progressHandler?.({
        operation: "change_company_cnpj",
        stage: "updating",
        total: 2,
        processed: 0,
        tablesTotal: 2,
        tablesCompleted: 0,
        currentTable: "FINANCEIRO",
        currentColumn: "EMPRESA_ID",
        affectedRows: 0,
      });
    });
    expect(
      await screen.findByTestId("company-operation-progress-dialog"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Processando comando no backend."),
    ).not.toBeInTheDocument();

    act(() => {
      progressHandler?.({
        operation: "change_company_cnpj",
        stage: "updating",
        total: 2,
        processed: 1,
        tablesTotal: 2,
        tablesCompleted: 1,
        currentTable: "EMPRESAS",
        currentColumn: "EMPRESA_ID",
        affectedRows: 4,
      });
    });

    const progressDialog = screen.getByTestId(
      "company-operation-progress-dialog",
    );
    expect(
      within(progressDialog).getByText("Trocando CNPJ da empresa"),
    ).toBeInTheDocument();
    expect(
      within(progressDialog).getByRole("progressbar"),
    ).toHaveAttribute("aria-valuenow", "50");
    expect(within(progressDialog).getByText("EMPRESAS")).toBeInTheDocument();
    expect(within(progressDialog).getByText("EMPRESA_ID")).toBeInTheDocument();
    expect(
      within(progressDialog).getByText(/1 de 2 coluna\(s\) processada\(s\)/),
    ).toBeInTheDocument();
    expect(
      within(progressDialog).getByTestId("company-operation-recent-tables"),
    ).toHaveTextContent("FINANCEIRO");
    const animation = within(progressDialog).getByTestId(
      "company-cnpj-change-animation",
    );
    expect(animation).toBeInTheDocument();
    expect(animation).toHaveAttribute("data-completed", "false");
    expect(
      within(progressDialog).queryByTestId("company-cnpj-change-confirmation"),
    ).not.toBeInTheDocument();
    expect(
      within(progressDialog).queryByText(/30 segundos|limite de/i),
    ).not.toBeInTheDocument();

    await act(async () => {
      resolveChange({ updatedTables: 2, affectedRows: 7 });
    });
    await waitFor(() =>
      expect(
        useCompanySelectionStore.getState().selectedCompany?.companyId,
      ).toBe("01.368.970/0001-07"),
    );

    const completedDialog = screen.getByTestId(
      "company-operation-progress-dialog",
    );
    expect(
      within(completedDialog).getByRole("heading", {
        name: "Troca de CNPJ concluída",
      }),
    ).toBeInTheDocument();
    expect(
      within(completedDialog).getByTestId("company-operation-completion"),
    ).toHaveTextContent(
      "7 registro(s) afetados em 2 tabela(s).",
    );
    expect(
      within(completedDialog).getByTestId("company-cnpj-change-animation"),
    ).toHaveAttribute("data-completed", "true");
    expect(
      within(completedDialog).getByTestId("company-cnpj-change-confirmation"),
    ).toBeInTheDocument();
    expect(
      within(completedDialog).getByRole("progressbar"),
    ).toHaveAttribute("aria-valuenow", "100");

    await user.click(
      within(completedDialog).getByRole("button", { name: "Fechar" }),
    );

    expect(
      screen.queryByTestId("company-operation-progress-dialog"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Novo CNPJ")).toHaveValue("");
  });
});
