import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCompanies,
  getCompanyFinancialMovements,
} from "@/infrastructure/tauri/commands";
import type {
  CompanyFinancialMovement,
  CompanySummary,
} from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { OverviewPage } from "./OverviewPage";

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
  clientName: "CLIENTE FICTICIO",
  documentId: "DOC-1",
  orderId: "7",
  titleValue: "1250.50",
  status: "A",
  registrationDate: "01/12/2026",
  issueDate: "02/12/2026",
  dueDate: "10/01/2027",
  settlementDate: null,
};

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 1,
};

const renderOverview = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onNavigate = vi.fn();

  return {
    onNavigate,
    ...render(
      <QueryClientProvider client={queryClient}>
        <OverviewPage onNavigate={onNavigate} />
      </QueryClientProvider>,
    ),
  };
};

describe("OverviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
    useCompanySelectionStore.setState({ selectedCompany: null });
  });

  it("explains the product purpose and marks future work as planned", () => {
    renderOverview();

    expect(
      screen.getByRole("heading", { name: "Limpeza e governança SIAC" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Planejado/)).toHaveLength(3);
    expect(
      screen.getByText("Limpeza de movimentações"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Preservação cadastral"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ajustes financeiros"),
    ).toBeInTheDocument();
  });

  it("does not query companies until Oracle is connected", () => {
    renderOverview();

    expect(getCompanies).not.toHaveBeenCalled();
    expect(
      screen.getByText("Oracle desconectado", { selector: "p" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Conecte-se ao Oracle para consultar as empresas/i),
    ).toBeInTheDocument();
  });

  it("loads real company rows and displays the stock sum as a value", async () => {
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    renderOverview();

    expect(await screen.findByText("SIAC SISTEMAS LTDA")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Empresas Oracle" });
    const tableRegion = screen.getByRole("region", {
      name: "Tabela rolável: Empresas Oracle",
    });
    expect(tableRegion).toContainElement(table);
    expect(
      screen.getByRole("columnheader", { name: /Qtd\. estoque/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "172029.0000" })).toBeInTheDocument();
    expect(getCompanies).toHaveBeenCalledOnce();
  });

  it("shows a clear empty state when Oracle returns no companies", async () => {
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([]);
    renderOverview();

    expect(
      await screen.findByText("Nenhuma empresa foi encontrada."),
    ).toBeInTheDocument();
  });

  it("shows a safe query error and lets the user retry", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockRejectedValue({
      code: "ORACLE_QUERY_FAILED",
      message: "private schema internals",
    });
    renderOverview();

    expect(
      await screen.findByText(
        "A consulta somente leitura ao Oracle falhou. Consulte os logs locais.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("private schema internals")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(getCompanies).toHaveBeenCalledTimes(2);
  });

  it("does not query financial movements before a company is selected", async () => {
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    renderOverview();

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
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue([
      financialMovement,
    ]);
    renderOverview();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );

    expect(getCompanyFinancialMovements).toHaveBeenCalledWith(
      "01.368.970/0001-07",
      { accountType: "ALL", status: "ALL", period: null },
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
      .mockResolvedValue([financialMovement]);
    renderOverview();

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

  it("applies legacy financial filters without querying before selection", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue([
      financialMovement,
    ]);
    renderOverview();

    await user.click(
      await screen.findByRole("button", {
        name: "Selecionar empresa SIAC SISTEMAS LTDA",
      }),
    );
    expect(await screen.findByText("CLIENTE FICTICIO")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tipo de movimento"), "PAYABLE");
    await user.selectOptions(screen.getByLabelText("Status"), "DISCOUNTED");
    await user.click(screen.getByLabelText("Filtrar por período"));
    await user.selectOptions(screen.getByLabelText("Tipo de data"), "ISSUE");
    await user.type(screen.getByLabelText("Data inicial"), "2026-01-05");
    await user.type(screen.getByLabelText("Data final"), "2026-02-10");
    await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));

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
      },
    );
  });

  it("clears the company selection from the financial panel", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    vi.mocked(getCompanyFinancialMovements).mockResolvedValue([
      financialMovement,
    ]);
    renderOverview();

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
