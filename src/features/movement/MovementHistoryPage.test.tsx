import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMovementProtectedTables,
  analyzeMovementCleanup,
  analyzeMovementSelection,
  cleanMovementSelection,
  cleanMovementTables,
  removeMovementProtectedTables,
} from "@/infrastructure/tauri/commands";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { MovementHistoryPage } from "./MovementHistoryPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  addMovementProtectedTables: vi.fn(),
  analyzeMovementCleanup: vi.fn(),
  analyzeMovementSelection: vi.fn(),
  cleanMovementSelection: vi.fn(),
  cleanMovementTables: vi.fn(),
  removeMovementProtectedTables: vi.fn(),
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

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MovementHistoryPage />
    </QueryClientProvider>,
  );
};

const openCustomTab = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("tab", { name: "Personalizada" }));
};

describe("MovementHistoryPage (Movimento / Movimentação)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(analyzeMovementSelection).mockResolvedValue({
      entities: [
        {
          id: "cadastros",
          label: "Entidade Cadastros",
          primaryTables: ["CADASTROS", "CADASTROS1"],
          tables: [{ tableName: "CADASTROS", rowCount: "1" }],
        },
      ],
      defaultPreservedTables: ["CADASTROS"],
      tables: [{ tableName: "CADASTROS", rowCount: "1" }],
    });
    vi.mocked(cleanMovementSelection).mockResolvedValue({
      deletedRows: 0,
      cleanedTables: 0,
    });
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
  });

  it("analyzes deletable tables and cleans only the selected ones after confirmation", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup).mockResolvedValue({
      tables: [
        { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
        { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        { tableName: "MOVIMENTO_B", rowCount: "0", protectedTable: false },
        { tableName: "MOVIMENTO_C", rowCount: "8", protectedTable: false },
      ],
      protectedTables: ["EMPRESAS"],
      customProtectedTables: [],
      suspendedReservedTables: [],
      protectedCount: 120,
      deletableCount: 3,
      deletableRowCount: "50",
    });
    vi.mocked(cleanMovementTables).mockResolvedValue({
      deletedRows: 42,
      cleanedTables: 1,
    });
    renderPage();
    await openCustomTab(user);

    expect(
      await screen.findByRole("heading", { name: "Movimentação" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("MOVIMENTO_A")).toBeInTheDocument();
    expect(screen.getByText("EMPRESAS")).toBeInTheDocument();
    expect(screen.queryByText("MOVIMENTO_B")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("checkbox", { name: "Selecionar tabela MOVIMENTO_A" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Limpar movimentação selecionada" }),
    );

    expect(
      await screen.findByText(/Deseja realmente limpar 1 tabela/),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Limpar movimentação" }),
    );

    expect(cleanMovementTables).toHaveBeenCalledWith(["MOVIMENTO_A"]);
  });

  it("shows the waiting animation while the Oracle cleanup is running", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup).mockResolvedValue({
      tables: [
        { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
      ],
      protectedTables: ["EMPRESAS"],
      customProtectedTables: [],
      suspendedReservedTables: [],
      protectedCount: 120,
      deletableCount: 1,
      deletableRowCount: "42",
    });
    let resolveClean!: (result: {
      deletedRows: number;
      cleanedTables: number;
    }) => void;
    vi.mocked(cleanMovementTables).mockReturnValue(
      new Promise((resolve) => {
        resolveClean = resolve;
      }),
    );
    renderPage();
    await openCustomTab(user);

    await user.click(
      await screen.findByRole("checkbox", {
        name: "Selecionar tabela MOVIMENTO_A",
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Limpar movimentação selecionada" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Limpar movimentação" }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Limpeza da movimentação",
    });
    expect(dialog).toHaveTextContent("1 tabela(s)");
    expect(dialog).toHaveTextContent("42 linha(s)");
    expect(dialog).toHaveTextContent("MOVIMENTO_A");

    const animation = within(dialog).getByTestId(
      "movement-cleanup-animation",
    );
    expect(animation).toHaveAttribute("aria-hidden", "true");
    expect(animation.querySelector("svg")).toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "Aguardando o Oracle concluir a limpeza das tabelas…",
    );

    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("dialog", { name: "Limpeza da movimentação" }),
    ).toBeInTheDocument();

    await act(async () => {
      resolveClean({ deletedRows: 42, cleanedTables: 1 });
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Limpeza da movimentação" }),
      ).not.toBeInTheDocument();
    });
    expect(cleanMovementTables).toHaveBeenCalledWith(["MOVIMENTO_A"]);
  });

  it("adds a custom protected table from the dialog and refreshes the analysis", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup)
      .mockResolvedValueOnce({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS"],
        customProtectedTables: [],
        suspendedReservedTables: [],
        protectedCount: 120,
        deletableCount: 1,
        deletableRowCount: "42",
      })
      .mockResolvedValue({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: true },
        ],
        protectedTables: ["EMPRESAS", "MOVIMENTO_A"],
        customProtectedTables: ["MOVIMENTO_A"],
        suspendedReservedTables: [],
        protectedCount: 121,
        deletableCount: 0,
        deletableRowCount: "0",
      });
    vi.mocked(addMovementProtectedTables).mockResolvedValue({
      customProtectedTables: ["MOVIMENTO_A"],
      suspendedReservedTables: [],
      addedCount: 1,
      removedCount: 0,
    });
    renderPage();
    await openCustomTab(user);

    expect(
      await screen.findByRole("checkbox", {
        name: "Selecionar tabela MOVIMENTO_A",
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Add Lista Protegida" }),
    );

    const confirmButton = await screen.findByRole("button", {
      name: "Adicionar à lista protegida",
    });
    expect(confirmButton).toBeDisabled();

    await user.type(
      screen.getByLabelText("Tabelas para proteger (uma por linha)"),
      "MOVIMENTO_A",
    );
    await user.click(confirmButton);

    expect(addMovementProtectedTables).toHaveBeenCalledWith(["MOVIMENTO_A"]);
    const protectedGrid = await screen.findByRole("table", {
      name: "Tabelas protegidas",
    });
    expect(
      await within(protectedGrid).findByText("Personalizada"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: "Selecionar tabela MOVIMENTO_A",
      }),
    ).not.toBeInTheDocument();
    // Regression: the dialog must close after a successful add.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the dialog open showing the backend error when adding fails", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup).mockResolvedValue({
      tables: [
        { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
      ],
      protectedTables: ["EMPRESAS"],
      customProtectedTables: [],
      suspendedReservedTables: [],
      protectedCount: 120,
      deletableCount: 1,
      deletableRowCount: "42",
    });
    vi.mocked(addMovementProtectedTables).mockRejectedValue({
      code: "ORACLE_INVALID_FILTER",
      message: "ORACLE_INVALID_FILTER",
    });
    renderPage();
    await openCustomTab(user);

    await user.click(
      await screen.findByRole("button", { name: "Add Lista Protegida" }),
    );
    await user.type(
      screen.getByLabelText("Tabelas para proteger (uma por linha)"),
      "BAD;TABLE",
    );
    await user.click(
      screen.getByRole("button", { name: "Adicionar à lista protegida" }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("orders deletables by row count desc and moves one to protected (blue) on double click", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup)
      .mockResolvedValueOnce({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "MOVIMENTO_SMALL", rowCount: "5", protectedTable: false },
          { tableName: "MOVIMENTO_BIG", rowCount: "100", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS"],
        customProtectedTables: [],
        suspendedReservedTables: [],
        protectedCount: 1,
        deletableCount: 2,
        deletableRowCount: "105",
      })
      .mockResolvedValue({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "MOVIMENTO_SMALL", rowCount: "5", protectedTable: true },
          { tableName: "MOVIMENTO_BIG", rowCount: "100", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS", "MOVIMENTO_SMALL"],
        customProtectedTables: ["MOVIMENTO_SMALL"],
        suspendedReservedTables: [],
        protectedCount: 2,
        deletableCount: 1,
        deletableRowCount: "100",
      });
    vi.mocked(addMovementProtectedTables).mockResolvedValue({
      customProtectedTables: ["MOVIMENTO_SMALL"],
      suspendedReservedTables: [],
      addedCount: 1,
      removedCount: 0,
    });
    renderPage();
    await openCustomTab(user);

    const deletableGrid = await screen.findByRole("table", {
      name: "Tabelas deletáveis",
    });
    const rows = within(deletableGrid).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("MOVIMENTO_BIG");
    expect(rows[1]).toHaveTextContent("MOVIMENTO_SMALL");

    await user.dblClick(within(deletableGrid).getByText("MOVIMENTO_SMALL"));

    expect(addMovementProtectedTables).toHaveBeenCalledWith([
      "MOVIMENTO_SMALL",
    ]);

    const protectedGrid = screen.getByRole("table", {
      name: "Tabelas protegidas",
    });
    expect(
      await within(protectedGrid).findByText("MOVIMENTO_SMALL"),
    ).toBeInTheDocument();
    expect(within(protectedGrid).getByText("Personalizada")).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: "Selecionar tabela MOVIMENTO_SMALL",
      }),
    ).not.toBeInTheDocument();
  });

  it("moves a custom protected table back to deletable (yellow, pinned on top) on double click", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup)
      .mockResolvedValueOnce({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "CUSTOM_A", rowCount: "5", protectedTable: true },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS", "CUSTOM_A"],
        customProtectedTables: ["CUSTOM_A"],
        suspendedReservedTables: [],
        protectedCount: 121,
        deletableCount: 1,
        deletableRowCount: "42",
      })
      .mockResolvedValue({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "CUSTOM_A", rowCount: "5", protectedTable: false },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS"],
        customProtectedTables: [],
        suspendedReservedTables: [],
        protectedCount: 120,
        deletableCount: 2,
        deletableRowCount: "47",
      });
    vi.mocked(removeMovementProtectedTables).mockResolvedValue({
      customProtectedTables: [],
      suspendedReservedTables: [],
      addedCount: 0,
      removedCount: 1,
    });
    renderPage();
    await openCustomTab(user);

    const protectedGrid = await screen.findByRole("table", {
      name: "Tabelas protegidas",
    });
    await user.dblClick(within(protectedGrid).getByText("CUSTOM_A"));

    expect(removeMovementProtectedTables).toHaveBeenCalledWith(["CUSTOM_A"]);

    const deletableGrid = screen.getByRole("table", {
      name: "Tabelas deletáveis",
    });
    const customCell = await within(deletableGrid).findByText("CUSTOM_A");
    const rows = within(deletableGrid).getAllByRole("row").slice(1);
    // Moved tables are pinned on top of the deletable list (legacy grid).
    expect(rows[0]).toHaveTextContent("CUSTOM_A");
    expect(customCell.closest("tr")?.className).toContain("--warning");
    // Reserved tables also offer the move action (session suspension).
    expect(
      screen.getByRole("button", { name: "Mover EMPRESAS para deletáveis" }),
    ).toBeInTheDocument();
  });

  it("moves a reserved table to deletable (yellow) on double click, suspending it for the session", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup)
      .mockResolvedValueOnce({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: true },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        ],
        protectedTables: ["EMPRESAS"],
        customProtectedTables: [],
        suspendedReservedTables: [],
        protectedCount: 120,
        deletableCount: 1,
        deletableRowCount: "42",
      })
      .mockResolvedValue({
        tables: [
          { tableName: "EMPRESAS", rowCount: "1", protectedTable: false },
          { tableName: "MOVIMENTO_A", rowCount: "42", protectedTable: false },
        ],
        protectedTables: [],
        customProtectedTables: [],
        suspendedReservedTables: ["EMPRESAS"],
        protectedCount: 0,
        deletableCount: 2,
        deletableRowCount: "43",
      });
    vi.mocked(removeMovementProtectedTables).mockResolvedValue({
      customProtectedTables: [],
      suspendedReservedTables: ["EMPRESAS"],
      addedCount: 0,
      removedCount: 1,
    });
    renderPage();
    await openCustomTab(user);

    const protectedGrid = await screen.findByRole("table", {
      name: "Tabelas protegidas",
    });
    await user.dblClick(within(protectedGrid).getByText("EMPRESAS"));

    expect(removeMovementProtectedTables).toHaveBeenCalledWith(["EMPRESAS"]);

    const deletableGrid = screen.getByRole("table", {
      name: "Tabelas deletáveis",
    });
    const empresasCell = await within(deletableGrid).findByText("EMPRESAS");
    const rows = within(deletableGrid).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("EMPRESAS");
    expect(empresasCell.closest("tr")?.className).toContain("--warning");
  });

  it("guides to Oracle connection when disconnected", async () => {
    const user = userEvent.setup();
    renderPage();
    await openCustomTab(user);

    expect(
      screen.getByRole("heading", { name: "Movimentação" }),
    ).toBeInTheDocument();
    const customPanel = screen.getByRole("tabpanel", {
      name: "Personalizada",
    });
    expect(within(customPanel).getByText("Oracle desconectado")).toBeInTheDocument();
    expect(analyzeMovementCleanup).not.toHaveBeenCalled();
  });

  it("starts on the Seleção tab and shows the current flow on Personalizada", async () => {
    const user = userEvent.setup();
    renderPage();

    const selectionTab = screen.getByRole("tab", { name: "Seleção" });
    const customTab = screen.getByRole("tab", { name: "Personalizada" });
    expect(selectionTab).toHaveAttribute("aria-selected", "true");
    expect(customTab).toHaveAttribute("aria-selected", "false");
    expect(
      screen.getByRole("tabpanel", { name: "Seleção" }),
    ).toHaveTextContent("Entidades preservadas");
    expect(screen.queryByText("Tabelas com dados")).not.toBeInTheDocument();

    await user.click(customTab);

    expect(selectionTab).toHaveAttribute("aria-selected", "false");
    expect(customTab).toHaveAttribute("aria-selected", "true");
    const customPanel = screen.getByRole("tabpanel", {
      name: "Personalizada",
    });
    expect(customPanel).toHaveTextContent("Tabelas com dados");
    expect(within(customPanel).getByText("Oracle desconectado")).toBeInTheDocument();
  });

  it("recalculates the Seleção query when returning to its tab", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(analyzeMovementCleanup).mockResolvedValue({
      tables: [],
      protectedTables: ["EMPRESAS"],
      customProtectedTables: [],
      suspendedReservedTables: [],
      protectedCount: 1,
      deletableCount: 0,
      deletableRowCount: "0",
    });
    renderPage();

    expect(await screen.findByText("Entidade Cadastros")).toBeInTheDocument();
    await waitFor(() => {
      expect(analyzeMovementSelection).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("tab", { name: "Personalizada" }));
    await waitFor(() => {
      expect(analyzeMovementCleanup).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("tab", { name: "Seleção" }));
    await waitFor(() => {
      expect(analyzeMovementSelection).toHaveBeenCalledTimes(2);
    });
  });

  it("supports keyboard navigation between movement tabs", async () => {
    const user = userEvent.setup();
    renderPage();

    const selectionTab = screen.getByRole("tab", { name: "Seleção" });
    const customTab = screen.getByRole("tab", { name: "Personalizada" });
    selectionTab.focus();

    await user.keyboard("{ArrowRight}");
    expect(customTab).toHaveFocus();
    expect(customTab).toHaveAttribute("aria-selected", "false");

    await user.keyboard("{Enter}");
    expect(customTab).toHaveAttribute("aria-selected", "true");
    expect(selectionTab).toHaveAttribute("aria-selected", "false");

    await user.keyboard("{Home}");
    expect(selectionTab).toHaveFocus();
  });
});
