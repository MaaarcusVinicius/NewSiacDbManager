import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCompanies } from "@/infrastructure/tauri/commands";
import type { CompanySummary } from "@/infrastructure/tauri/commands";
import { useCompanySelectionStore } from "@/stores/company-selection-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { OverviewPage } from "./OverviewPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getCompanies: vi.fn(),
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

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "ADMIN",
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
    const statusText = screen.getByText(
      "Conectado · Oracle 19.3.0.0.0 · Schema ADMIN",
    );
    expect(statusText).toBeInTheDocument();
    expect(statusText.parentElement).toHaveClass(
      "h-auto",
      "max-w-full",
      "whitespace-normal",
    );
    expect(statusText.parentElement?.parentElement).toHaveClass(
      "flex-col",
      "sm:flex-row",
    );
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

  it("does not embed the financial panel on the overview", async () => {
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
    });
    vi.mocked(getCompanies).mockResolvedValue([company]);
    renderOverview();

    expect(await screen.findByText("SIAC SISTEMAS LTDA")).toBeInTheDocument();
    expect(
      screen.queryByRole("table", {
        name: "Movimento financeiro da empresa selecionada",
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("CLIENTE FICTICIO")).not.toBeInTheDocument();
  });
});
