import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  previewDatabaseObjects,
  setDatabaseObjectsEnabled,
} from "@/infrastructure/tauri/commands";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { DatabaseObjectsPage } from "./DatabaseObjectsPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  previewDatabaseObjects: vi.fn(),
  setDatabaseObjectsEnabled: vi.fn(),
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
      <DatabaseObjectsPage />
    </QueryClientProvider>,
  );
};

describe("DatabaseObjectsPage (Oracle / Objetos do banco)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
  });

  it("loads triggers and constraints and disables them after confirmation, reporting per-item failures", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(previewDatabaseObjects).mockResolvedValue({
      triggers: [{ name: "TRG_A", status: "ENABLED" }],
      constraints: [
        {
          name: "FK_X",
          tableName: "TAB_A",
          constraintType: "R",
          status: "ENABLED",
        },
      ],
    });
    vi.mocked(setDatabaseObjectsEnabled).mockResolvedValue({
      enabled: false,
      items: [
        {
          kind: "trigger",
          name: "TRG_A",
          tableName: null,
          success: true,
        },
        {
          kind: "constraint",
          name: "FK_X",
          tableName: "TAB_A",
          success: false,
          oracleError: {
            code: "ORA-02447",
            message: "ORA-02447: cannot disable enforced constraint",
          },
        },
      ],
      succeededCount: 1,
      failedCount: 1,
    });
    renderPage();

    await user.click(
      screen.getByRole("button", { name: "Carregar objetos" }),
    );

    expect(await screen.findByText("TRG_A")).toBeInTheDocument();
    expect(screen.getByText("FK_X")).toBeInTheDocument();
    expect(screen.getByText("Triggers ativas: 1")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Desativar objetos" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Desativar objetos" }),
    );

    expect(setDatabaseObjectsEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText(/ORA-02447/)).toBeInTheDocument();
    expect(
      screen.getByText(/cannot disable enforced constraint/),
    ).toBeInTheDocument();
  });

  it("shows the disconnected state without an Oracle session", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Objetos do banco" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Oracle desconectado")).toBeInTheDocument();
  });
});
