import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCompanies,
  getCompanyFinancialMovements,
} from "@/infrastructure/tauri/commands";
import type {
  CompanyFinancialMovement,
  CompanyFinancialMovementsPage,
  CompanySummary,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { FinancialPage } from "./FinancialPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getCompanies: vi.fn(),
  getCompanyFinancialMovements: vi.fn(),
}));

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

const financialMovement: CompanyFinancialMovement = {
  companyId: "01.368.970/0001-07",
  accountType: "CR",
  documentType: "NF",
  registrationId: "42",
  complementId: "1",
  clientName: "CLIENTE FICTICIO",
  documentId: "DOC-1",
  orderId: "7",
  titleValue: "1250.50",
  status: "A",
  registrationDate: "01/12/2026",
  issueDate: "02/12/2026",
  dueDate: "10/01/2027",
  settlementDate: null,
  rowId: "AAABBB",
};

const financialPage = (
  items: CompanyFinancialMovement[],
  totalCount: number,
  page = 1,
): CompanyFinancialMovementsPage => ({
  items,
  totalCount,
  page,
  pageSize: 50,
});

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "ADMIN",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 1,
};

const renderFinancial = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <FinancialPage />
    </QueryClientProvider>,
  );
};

describe("FinancialPage (Movimento / Financeiro)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
    useCompanySelectionStore.setState({ selectedCompany: null });
  });

  it("does not query financial movements before a company is selected", async () => {
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    renderFinancial();

    expect(await screen.findByText("SIAC SISTEMAS LTDA")).toBeInTheDocument();
    expect(
      screen.getByText(/Nenhuma empresa selecionada/),
    ).toBeInTheDocument();
    expect(getCompanyFinancialMovements).not.toHaveBeenCalled();
  });

  it("selects a company and loads its financial movements read-only", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue(
      financialPage([financialMovement], 1),
    );
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );

    expect(getCompanyFinancialMovements).toHaveBeenCalledWith(
      "01.368.970/0001-07",
      { accountType: "ALL", status: "ALL", period: null, page: 1, pageSize: 50 },
    );
    expect(
      await screen.findByRole("table", {
        name: "Movimento financeiro da empresa selecionada",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Selecionada")).toBeInTheDocument();
    expect(screen.getByText("CLIENTE FICTICIO")).toBeInTheDocument();
    expect(screen.getByText("1250.50")).toBeInTheDocument();
    expect(screen.getByText("10/01/2027")).toBeInTheDocument();
    expect(
      screen
        .getByRole("button", { name: "Excluir Créditos" })
        .closest("fieldset")?.textContent,
    ).toContain("Configuração Base para Exclusão dos Créditos");
  });

  it("shows a safe financial query error and lets the user retry", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements)
      .mockRejectedValueOnce({
        code: "ORACLE_QUERY_FAILED",
        message: "private schema internals",
      })
      .mockResolvedValue(financialPage([financialMovement], 1));
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );

    expect(
      await screen.findByText(
        "A consulta somente leitura ao Oracle falhou. Consulte os logs locais.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("private schema internals")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(
      await screen.findByText("CLIENTE FICTICIO"),
    ).toBeInTheDocument();
    expect(getCompanyFinancialMovements).toHaveBeenCalledTimes(2);
  });

  it("applies legacy financial filters", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue(
      financialPage([financialMovement], 1),
    );
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );
    expect(await screen.findByText("CLIENTE FICTICIO")).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Contas à Pagar/));
    await user.click(screen.getByLabelText(/Descontado/));
    await user.click(screen.getAllByLabelText("Filtrar por Período")[0]!);
    await user.selectOptions(screen.getByLabelText("Tipo de data"), "ISSUE");
    await user.type(screen.getAllByLabelText("Data inicial")[0]!, "2026-01-05");
    await user.type(screen.getAllByLabelText("Data final")[0]!, "2026-02-10");
    await user.click(screen.getByRole("button", { name: "Processar" }));

    expect(getCompanyFinancialMovements).toHaveBeenLastCalledWith(
      "01.368.970/0001-07",
      {
        accountType: "PAYABLE",
        status: "DISCOUNTED",
        period: {
          dateType: "ISSUE",
          startDate: "2026-01-05",
          endDate: "2026-02-10",
        },
        page: 1,
        pageSize: 50,
      },
    );
  });

  it("does not query with an incomplete period while the user fills the period filter", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue(
      financialPage([financialMovement], 1),
    );
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );
    expect(await screen.findByText("CLIENTE FICTICIO")).toBeInTheDocument();

    vi.mocked(getCompanyFinancialMovements).mockClear();

    await user.click(screen.getAllByLabelText("Filtrar por Período")[0]!);
    await user.selectOptions(screen.getByLabelText("Tipo de data"), "ISSUE");
    await user.type(screen.getAllByLabelText("Data inicial")[0]!, "2026-01-05");

    expect(getCompanyFinancialMovements).not.toHaveBeenCalled();
    expect(
      await screen.findByText(
        "Informe a data inicial e a data final do período.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Confira o período informado/),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Processar" }));
    expect(getCompanyFinancialMovements).not.toHaveBeenCalled();
    expect(
      screen.getAllByText(
        "Informe a data inicial e a data final do período.",
      ).length,
    ).toBeGreaterThanOrEqual(2);

    await user.type(screen.getAllByLabelText("Data final")[0]!, "2026-02-10");

    expect(await screen.findByText("CLIENTE FICTICIO")).toBeInTheDocument();
    expect(getCompanyFinancialMovements).toHaveBeenLastCalledWith(
      "01.368.970/0001-07",
      {
        accountType: "ALL",
        status: "ALL",
        period: {
          dateType: "ISSUE",
          startDate: "2026-01-05",
          endDate: "2026-02-10",
        },
        page: 1,
        pageSize: 50,
      },
    );

    vi.mocked(getCompanyFinancialMovements).mockClear();
    fireEvent.change(screen.getAllByLabelText("Data final")[0]!, {
      target: { value: "2025-01-01" },
    });

    expect(getCompanyFinancialMovements).not.toHaveBeenCalled();
    expect(
      await screen.findByText(
        "A data final do período deve ser igual ou posterior à inicial.",
      ),
    ).toBeInTheDocument();
  });

  it("paginates titles from the backend in pages of 50", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    const allMovements = Array.from({ length: 120 }, (_, index) => ({
      ...financialMovement,
      documentId: `DOC-${String(index + 1).padStart(3, "0")}`,
      clientName: `CLIENTE ${index + 1}`,
      rowId: `ROWID-${index + 1}`,
    }));
    vi.mocked(getCompanyFinancialMovements).mockImplementation(
      async (_companyId, filters) => {
        const page = filters?.page ?? 1;
        const pageSize = filters?.pageSize ?? 50;
        return financialPage(
          allMovements.slice((page - 1) * pageSize, page * pageSize),
          allMovements.length,
          page,
        );
      },
    );
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );

    const titleRows = () =>
      within(
        screen.getByRole("table", {
          name: "Movimento financeiro da empresa selecionada",
        }),
      ).getAllByRole("row");

    expect(await screen.findByText("DOC-001")).toBeInTheDocument();
    expect(screen.getByText("DOC-050")).toBeInTheDocument();
    expect(screen.queryByText("DOC-051")).not.toBeInTheDocument();
    expect(titleRows()).toHaveLength(51);
    expect(screen.getByText(/Página 1 de 3/)).toBeInTheDocument();
    expect(screen.getByText(/1–50 de 120/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /anterior/i }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /próxima/i }));

    expect(await screen.findByText("DOC-051")).toBeInTheDocument();
    expect(screen.getByText("DOC-100")).toBeInTheDocument();
    expect(screen.queryByText("DOC-050")).not.toBeInTheDocument();
    expect(screen.queryByText("DOC-101")).not.toBeInTheDocument();
    expect(screen.getByText(/Página 2 de 3/)).toBeInTheDocument();
    expect(screen.getByText(/51–100 de 120/)).toBeInTheDocument();
    expect(getCompanyFinancialMovements).toHaveBeenLastCalledWith(
      "01.368.970/0001-07",
      expect.objectContaining({ page: 2, pageSize: 50 }),
    );

    await user.click(screen.getByRole("button", { name: /próxima/i }));

    expect(await screen.findByText("DOC-101")).toBeInTheDocument();
    expect(screen.getByText("DOC-120")).toBeInTheDocument();
    expect(titleRows()).toHaveLength(21);
    expect(screen.getByText(/Página 3 de 3/)).toBeInTheDocument();
    expect(screen.getByText(/101–120 de 120/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /próxima/i }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /anterior/i }));
    expect(await screen.findByText("DOC-051")).toBeInTheDocument();
    expect(screen.getByText(/Página 2 de 3/)).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Contas à Pagar/));

    expect(await screen.findByText("DOC-001")).toBeInTheDocument();
    expect(screen.getByText(/Página 1 de 3/)).toBeInTheDocument();
    expect(getCompanyFinancialMovements).toHaveBeenLastCalledWith(
      "01.368.970/0001-07",
      expect.objectContaining({ accountType: "PAYABLE", page: 1 }),
    );
  });

  it("clears the company selection from the financial panel", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue(
      financialPage([financialMovement], 1),
    );
    renderFinancial();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );
    expect(await screen.findByText("CLIENTE FICTICIO")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Limpar seleção" }),
    );

    expect(
      screen.getByText(/Nenhuma empresa selecionada/),
    ).toBeInTheDocument();
    expect(useCompanySelectionStore.getState().selectedCompany).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    ).toBeInTheDocument();
  });
});
