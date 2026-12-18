import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteCompany,
  getCompanies,
  previewCompanyTransfer,
  transferCompanyRegistrations,
  validateCompanyDeletion,
  type CompanyDeletionResult,
  type CompanyDeletionValidation,
  type CompanySummary,
} from "@/infrastructure/tauri/commands";
import {
  listenCompanyOperationProgress,
  type CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { CompanyDeletePage } from "./CompanyDeletePage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getCompanies: vi.fn(),
  previewCompanyTransfer: vi.fn(),
  transferCompanyRegistrations: vi.fn(),
  validateCompanyDeletion: vi.fn(),
  deleteCompany: vi.fn(),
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

const originCompany: CompanySummary = {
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

const destinationCompany: CompanySummary = {
  companyId: "01.368.970/0001-07",
  active: "S",
  legalName: "OUTRA EMPRESA LTDA",
  tradeName: "OUTRA",
  employeeCount: "0",
  registrationCount: "0",
  financialCount: "0",
  productCount: "0",
  stockQuantity: "0",
};

const clearValidation: CompanyDeletionValidation = {
  companyId: "10.654.550/0001-88",
  registrationsCount: 0,
  employeesCount: 0,
  stockTransferReferencesCount: 0,
  isDefaultCompany: false,
  defaultReplacementCompanyId: null,
  canDelete: true,
};

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CompanyDeletePage />
    </QueryClientProvider>,
  );
};

async function renderConnectedWithSelection() {
  useOracleSessionStore.setState({ connection: connectedOracleResponse });
  useCompanySelectionStore.setState({
    selectedCompany: {
      companyId: "10.654.550/0001-88",
      legalName: originCompany.legalName,
      tradeName: originCompany.tradeName,
    },
  });
  renderPage();
  await screen.findByText(/10\.654\.550\/0001-88 — SIAC SISTEMAS LTDA/);
}

describe("CompanyDeletePage (Empresas / Deleta Empresa)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
    useCompanySelectionStore.setState({ selectedCompany: null });
    vi.mocked(getCompanies).mockResolvedValue([
      originCompany,
      destinationCompany,
    ]);
    vi.mocked(validateCompanyDeletion).mockResolvedValue(clearValidation);
    vi.mocked(listenCompanyOperationProgress).mockResolvedValue(() => {});
  });

  it("transfers employees after preview and confirmation", async () => {
    const user = userEvent.setup();
    vi.mocked(previewCompanyTransfer).mockResolvedValue({
      originCompanyId: "10.654.550/0001-88",
      destinationCompanyId: "01.368.970/0001-07",
      destinationExists: true,
      registrationsCount: 9,
      employeesCount: 4,
    });
    vi.mocked(transferCompanyRegistrations).mockResolvedValue({
      registrationsAffected: 0,
      employeesAffected: 4,
    });
    await renderConnectedWithSelection();

    await user.click(
      screen.getByRole("checkbox", { name: "Transferir funcionários" }),
    );
    const destinationSelect = screen.getAllByLabelText(
      "Selecione a empresa de destino",
    )[0]!;
    await user.selectOptions(destinationSelect, "01.368.970/0001-07");

    await user.click(screen.getAllByRole("button", { name: "Visualizar contagens" })[0]!);

    expect(previewCompanyTransfer).toHaveBeenCalledWith(
      "10.654.550/0001-88",
      "01.368.970/0001-07",
    );
    expect(await screen.findByText(/funcionário\(s\) serão transferidos/)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Transferir funcionários" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Transferir funcionários" }),
    );

    expect(transferCompanyRegistrations).toHaveBeenCalledWith(
      expect.objectContaining({
        originCompanyId: "10.654.550/0001-88",
        destinationCompanyId: "01.368.970/0001-07",
        transferEmployees: true,
        transferRegistrations: false,
      }),
    );
  });

  it("removes the impact preview option and blocks deletion while employees or registrations remain", async () => {
    const user = userEvent.setup();
    vi.mocked(validateCompanyDeletion).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      registrationsCount: 3,
      employeesCount: 2,
      stockTransferReferencesCount: 0,
      isDefaultCompany: false,
      defaultReplacementCompanyId: null,
      canDelete: false,
    });
    await renderConnectedWithSelection();

    expect(validateCompanyDeletion).toHaveBeenCalledWith(
      "10.654.550/0001-88",
    );
    expect(
      screen.queryByRole("button", { name: "Visualizar impacto" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText(
        /ainda possui 2 funcionário\(s\) e 3 cadastro\(s\).*Transfira esses registros/,
      ),
    ).toBeInTheDocument();
    const deleteButton = screen.getByRole("button", {
      name: "Deletar empresa",
    });
    expect(deleteButton).toBeDisabled();
    await user.click(deleteButton);
    expect(deleteCompany).not.toHaveBeenCalled();
  });

  it("blocks deletion of the default company without a replacement", async () => {
    vi.mocked(validateCompanyDeletion).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      registrationsCount: 0,
      employeesCount: 0,
      stockTransferReferencesCount: 0,
      isDefaultCompany: true,
      defaultReplacementCompanyId: null,
      canDelete: false,
    });
    await renderConnectedWithSelection();

    expect(
      await screen.findByText(/empresa padrão e não existe outra empresa/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deletar empresa" }),
    ).toBeDisabled();
    expect(deleteCompany).not.toHaveBeenCalled();
  });

  it("warns about stock transfer references without deleting them and keeps deletion available", async () => {
    const user = userEvent.setup();
    vi.mocked(validateCompanyDeletion).mockResolvedValue({
      companyId: "10.654.550/0001-88",
      registrationsCount: 0,
      employeesCount: 0,
      stockTransferReferencesCount: 7,
      isDefaultCompany: false,
      defaultReplacementCompanyId: null,
      canDelete: true,
    });
    await renderConnectedWithSelection();

    const warning = await screen.findByTestId(
      "company-deletion-stock-transfer-warning",
    );
    expect(warning).toHaveTextContent(
      /7 registro\(s\) em TRANSFERENCIA_ESTOQUE.*sem empresa correspondente.*não serão excluídos.*constraints de transferência de estoque ficarão inválidas/,
    );
    const deleteButton = screen.getByRole("button", {
      name: "Deletar empresa",
    });
    expect(deleteButton).toBeEnabled();

    await user.click(deleteButton);
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/ATENÇÃO: Existem 7 registro\(s\) em TRANSFERENCIA_ESTOQUE/),
    ).toBeInTheDocument();
    expect(deleteCompany).not.toHaveBeenCalled();
  });

  it("shows a validation error and retries when requested", async () => {
    const user = userEvent.setup();
    vi.mocked(validateCompanyDeletion)
      .mockRejectedValueOnce({ code: "COMPANY_OPS_QUERY_FAILED" })
      .mockResolvedValueOnce(clearValidation);
    await renderConnectedWithSelection();

    expect(
      await screen.findByText(/Não foi possível validar a exclusão da empresa/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deletar empresa" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(
      await screen.findByText(/Sem funcionários ou cadastros vinculados/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Deletar empresa" }),
    ).toBeEnabled();
  });

  it("deletes the company after confirmation and clears the selection", async () => {
    const user = userEvent.setup();
    let resolveDelete!: (value: CompanyDeletionResult) => void;
    vi.mocked(deleteCompany).mockReturnValue(
      new Promise((resolve) => {
        resolveDelete = resolve;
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
    await renderConnectedWithSelection();

    expect(
      await screen.findByText(/Sem funcionários ou cadastros vinculados/),
    ).toBeInTheDocument();
    const deleteButton = screen.getByRole("button", {
      name: "Deletar empresa",
    });
    expect(deleteButton).toBeEnabled();
    await user.click(deleteButton);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/ESTA AÇÃO NÃO PODERÁ SER REVERTIDA/),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Excluir empresa" }),
    );

    await waitFor(() => expect(progressHandler).toBeDefined());
    act(() => {
      progressHandler?.({
        operation: "delete_company",
        stage: "updating",
        total: 2,
        processed: 1,
        tablesTotal: 2,
        tablesCompleted: 1,
        currentTable: "EMPRESAS",
        currentColumn: "EMPRESA_ID",
        affectedRows: 3,
      });
    });
    const progressDialog = await screen.findByTestId(
      "company-operation-progress-dialog",
    );
    expect(
      within(progressDialog).getByText("Excluindo empresa"),
    ).toBeInTheDocument();
    expect(
      within(progressDialog).getByTestId("company-deletion-animation"),
    ).toBeInTheDocument();
    expect(
      within(progressDialog).getByRole("progressbar"),
    ).toHaveAttribute("aria-valuenow", "50");
    expect(within(progressDialog).getByText("EMPRESAS")).toBeInTheDocument();

    await act(async () => {
      resolveDelete({
        deletedTables: 2,
        deletedRows: 11,
        defaultReassignedTo: null,
      });
    });

    expect(deleteCompany).toHaveBeenCalledWith("10.654.550/0001-88");
    const completedDialog = await screen.findByTestId(
      "company-operation-progress-dialog",
    );
    expect(
      within(completedDialog).getByRole("heading", {
        name: "Operação concluída",
      }),
    ).toBeInTheDocument();
    expect(
      within(completedDialog).getByTestId("company-operation-completion"),
    ).toHaveTextContent("11 registro(s) excluídos em 2 tabela(s).");
    expect(
      within(completedDialog).getByTestId("company-deletion-animation"),
    ).toHaveAttribute("data-completed", "true");
    expect(
      within(completedDialog).getByRole("progressbar"),
    ).toHaveAttribute("aria-valuenow", "100");
    expect(
      useCompanySelectionStore.getState().selectedCompany?.companyId,
    ).toBe("10.654.550/0001-88");
    expect(screen.queryByText("Empresa excluída")).not.toBeInTheDocument();

    await user.click(
      within(completedDialog).getByRole("button", { name: "Fechar" }),
    );

    await waitFor(() =>
      expect(
        screen.queryByTestId("company-operation-progress-dialog"),
      ).not.toBeInTheDocument(),
    );
    expect(useCompanySelectionStore.getState().selectedCompany).toBeNull();
  });
});
