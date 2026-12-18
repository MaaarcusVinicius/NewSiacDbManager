import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  previewDatabaseObjects,
  setDatabaseObjectsEnabled,
} from "@/infrastructure/tauri/commands";
import {
  listenDatabaseObjectsProgress,
  type DatabaseObjectsProgressEvent,
} from "@/infrastructure/tauri/events";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { DatabaseObjectsPage } from "./DatabaseObjectsPage";

vi.mock("@/infrastructure/tauri/commands", () => ({
  previewDatabaseObjects: vi.fn(),
  setDatabaseObjectsEnabled: vi.fn(),
}));

vi.mock("@/infrastructure/tauri/events", () => ({
  listenDatabaseObjectsProgress: vi.fn(),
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
      <DatabaseObjectsPage />
    </QueryClientProvider>,
  );
};

describe("DatabaseObjectsPage (Oracle / Objetos do banco)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listenDatabaseObjectsProgress).mockResolvedValue(() => {});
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

  it("shows a progress bar while disabling objects and closes it when finished", async () => {
    const user = userEvent.setup();
    useOracleSessionStore.setState({ connection: connectedOracleResponse });
    vi.mocked(previewDatabaseObjects).mockResolvedValue({
      triggers: [{ name: "TRG_A", status: "ENABLED" }],
      constraints: [],
    });
    let emitProgress:
      | ((payload: DatabaseObjectsProgressEvent) => void)
      | undefined;
    vi.mocked(listenDatabaseObjectsProgress).mockImplementation(
      async (handler) => {
        emitProgress = handler;
        return () => {};
      },
    );
    let resolveOperation!: (
      value: Awaited<ReturnType<typeof setDatabaseObjectsEnabled>>,
    ) => void;
    vi.mocked(setDatabaseObjectsEnabled).mockReturnValue(
      new Promise((resolve) => {
        resolveOperation = resolve;
      }),
    );
    renderPage();

    await user.click(
      screen.getByRole("button", { name: "Carregar objetos" }),
    );
    expect(await screen.findByText("TRG_A")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Desativar objetos" }),
    );
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: "Desativar objetos" }),
    );

    expect(
      await screen.findByText("Desativando objetos…"),
    ).toBeInTheDocument();
    const progressBar = screen.getByRole("progressbar", {
      name: "Progresso da operação",
    });
    expect(progressBar).not.toHaveAttribute("aria-valuenow");
    expect(
      screen.getByText("Carregando objetos do banco…"),
    ).toBeInTheDocument();

    act(() => {
      emitProgress?.({
        enabled: false,
        total: 4,
        processed: 2,
        succeededCount: 2,
        failedCount: 0,
      });
    });

    expect(progressBar).toHaveAttribute("aria-valuenow", "50");
    expect(
      screen.getByText("2 de 4 objeto(s) processado(s) (50%)"),
    ).toBeInTheDocument();

    await act(async () => {
      resolveOperation({
        enabled: false,
        items: [],
        succeededCount: 0,
        failedCount: 0,
      });
    });

    expect(
      await screen.findByText(/Última operação:/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Desativando objetos…"),
    ).not.toBeInTheDocument();
  });

  it("shows the disconnected state without an Oracle session", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Objetos do banco" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Oracle desconectado")).toBeInTheDocument();
  });
});
