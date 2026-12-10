import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeMovementCleanup,
  cleanMovementTables,
} from "@/infrastructure/tauri/commands";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { MovementHistoryPage } from "./MovementHistoryPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  analyzeMovementCleanup: vi.fn(),
  cleanMovementTables: vi.fn(),
}));

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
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

describe("MovementHistoryPage (Movimento / Movimentação)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
      protectedCount: 120,
      deletableCount: 3,
      deletableRowCount: "50",
    });
    vi.mocked(cleanMovementTables).mockResolvedValue({
      deletedRows: 42,
      cleanedTables: 1,
    });
    renderPage();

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

  it("guides to Oracle connection when disconnected", async () => {
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Movimentação" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Oracle desconectado")).toBeInTheDocument();
    expect(analyzeMovementCleanup).not.toHaveBeenCalled();
  });
});
