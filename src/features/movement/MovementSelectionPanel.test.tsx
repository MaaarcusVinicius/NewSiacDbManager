import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeMovementSelection,
  cleanMovementSelection,
} from "@/infrastructure/tauri/commands";
import { useToastStore } from "@/stores/toast-store";
import { MovementSelectionPanel } from "./MovementSelectionPanel";

vi.mock("@/infrastructure/tauri/commands", () => ({
  analyzeMovementSelection: vi.fn(),
  cleanMovementSelection: vi.fn(),
}));

const selectionFixture = {
  entities: [
    {
      id: "cadastros",
      label: "Entidade Cadastros",
      primaryTables: ["CADASTROS", "CADASTROS1"],
      tables: [
        { tableName: "CADASTROS", rowCount: "10" },
        { tableName: "CADASTROS1", rowCount: "5" },
        { tableName: "CADASTROS_COMPL", rowCount: "2" },
      ],
    },
  ],
  defaultPreservedTables: ["CADASTROS", "CADASTROS1", "CADASTROS_COMPL"],
  tables: [
    { tableName: "CADASTROS", rowCount: "10" },
    { tableName: "CADASTROS1", rowCount: "5" },
    { tableName: "CADASTROS_COMPL", rowCount: "2" },
    { tableName: "ITENS_MOVIMENTO", rowCount: "50" },
    { tableName: "LOG_PEDIDO", rowCount: "1000" },
  ],
};

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MovementSelectionPanel
        active
        connected
        connectionRevision={1}
      />
    </QueryClientProvider>,
  );
};

describe("MovementSelectionPanel (aba Seleção)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    vi.mocked(analyzeMovementSelection).mockResolvedValue(selectionFixture);
    vi.mocked(cleanMovementSelection).mockResolvedValue({
      deletedRows: 0,
      cleanedTables: 0,
    });
  });

  it("starts with the default entity tables preserved and previews the unrelated tables", async () => {
    renderPanel();

    expect(await screen.findByText("Entidade Cadastros")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Preservar Entidade Cadastros" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Preservar tabela CADASTROS" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Preservar tabela CADASTROS1" }),
    ).toBeChecked();

    const preview = screen.getByRole("table", {
      name: "Tabelas a excluir na Seleção",
    });
    expect(within(preview).getByText("LOG_PEDIDO")).toBeInTheDocument();
    expect(within(preview).getByText("ITENS_MOVIMENTO")).toBeInTheDocument();
    expect(within(preview).queryByText("CADASTROS")).not.toBeInTheDocument();
    expect(within(preview).queryByText("CADASTROS1")).not.toBeInTheDocument();
    expect(screen.getByText(/A excluir:/)).toHaveTextContent("2");
    expect(screen.getByText(/Total de linhas:/)).toHaveTextContent("1.050");
  });

  it("recalculates the preview when unchecking a table or the whole entity", async () => {
    const user = userEvent.setup();
    renderPanel();

    const cadastrosComplCheckbox = await screen.findByRole("checkbox", {
      name: "Preservar tabela CADASTROS_COMPL",
    });
    await user.click(cadastrosComplCheckbox);

    const preview = screen.getByRole("table", {
      name: "Tabelas a excluir na Seleção",
    });
    expect(within(preview).getByText("CADASTROS_COMPL")).toBeInTheDocument();
    expect(screen.getByText(/A excluir:/)).toHaveTextContent("3");
    const entityCheckbox = screen.getByRole("checkbox", {
      name: "Preservar Entidade Cadastros",
    });
    expect(entityCheckbox).not.toBeChecked();
    expect(entityCheckbox).toHaveProperty("indeterminate", true);

    await user.click(entityCheckbox);
    expect(entityCheckbox).toBeChecked();
    expect(
      within(preview).queryByText("CADASTROS_COMPL"),
    ).not.toBeInTheDocument();

    await user.click(entityCheckbox);
    expect(entityCheckbox).not.toBeChecked();
    expect(within(preview).getByText("CADASTROS")).toBeInTheDocument();
    expect(within(preview).getByText("CADASTROS1")).toBeInTheDocument();
    expect(
      within(preview).getByText("CADASTROS_COMPL"),
    ).toBeInTheDocument();
    expect(screen.getByText(/A excluir:/)).toHaveTextContent("5");
  });

  it("unmarks all entity tables by default when a primary table is unmarked", async () => {
    const user = userEvent.setup();
    vi.mocked(analyzeMovementSelection).mockResolvedValue({
      entities: [
        {
          id: "cadastros",
          label: "Entidade Cadastros",
          primaryTables: ["CADASTROS", "CADASTROS1"],
          tables: [
            { tableName: "CADASTROS", rowCount: "10" },
            { tableName: "CADASTROS1", rowCount: "5" },
            { tableName: "CADASTROS_COMPL", rowCount: "2" },
          ],
        },
      ],
      defaultPreservedTables: [
        "CADASTROS",
        "CADASTROS1",
        "CADASTROS_COMPL",
      ],
      tables: [
        { tableName: "CADASTROS", rowCount: "10" },
        { tableName: "CADASTROS1", rowCount: "5" },
        { tableName: "CADASTROS_COMPL", rowCount: "2" },
        { tableName: "LOG_PEDIDO", rowCount: "1000" },
      ],
    });
    renderPanel();

    const cadastros = await screen.findByRole("checkbox", {
      name: "Preservar tabela CADASTROS",
    });
    const cadastros1 = screen.getByRole("checkbox", {
      name: "Preservar tabela CADASTROS1",
    });
    const cadastrosCompl = screen.getByRole("checkbox", {
      name: "Preservar tabela CADASTROS_COMPL",
    });
    const entityCheckbox = screen.getByRole("checkbox", {
      name: "Preservar Entidade Cadastros",
    });
    const preview = screen.getByRole("table", {
      name: "Tabelas a excluir na Seleção",
    });

    await user.click(cadastros1);
    expect(cadastros).not.toBeChecked();
    expect(cadastros1).not.toBeChecked();
    expect(cadastrosCompl).not.toBeChecked();
    expect(entityCheckbox).not.toBeChecked();
    expect(within(preview).getByText("CADASTROS")).toBeInTheDocument();
    expect(within(preview).getByText("CADASTROS1")).toBeInTheDocument();
    expect(within(preview).getByText("CADASTROS_COMPL")).toBeInTheDocument();

    await user.click(cadastros1);
    expect(cadastros1).toBeChecked();
    expect(cadastros).not.toBeChecked();
    expect(cadastrosCompl).not.toBeChecked();
  });

  it("confirms and runs the Selection cleanup with the waiting animation", async () => {
    const user = userEvent.setup();
    let resolveClean!: (result: {
      deletedRows: number;
      cleanedTables: number;
    }) => void;
    vi.mocked(cleanMovementSelection).mockReturnValue(
      new Promise((resolve) => {
        resolveClean = resolve;
      }),
    );
    renderPanel();

    await user.click(
      await screen.findByRole("button", {
        name: "Limpar tabelas da Seleção",
      }),
    );
    expect(
      await screen.findByText(/Deseja realmente excluir 2 tabela/),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Executar delete" }),
    );

    const progressDialog = await screen.findByRole("dialog", {
      name: "Limpeza da movimentação",
    });
    expect(
      within(progressDialog).getByTestId("movement-cleanup-animation"),
    ).toBeInTheDocument();
    expect(progressDialog).toHaveTextContent("LOG_PEDIDO");
    expect(progressDialog).toHaveTextContent("ITENS_MOVIMENTO");
    expect(cleanMovementSelection).toHaveBeenCalledWith([
      "CADASTROS",
      "CADASTROS1",
      "CADASTROS_COMPL",
    ]);

    await act(async () => {
      resolveClean({ deletedRows: 1050, cleanedTables: 2 });
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Limpeza da movimentação" }),
      ).not.toBeInTheDocument();
    });
    expect(useToastStore.getState().toasts).toMatchObject([
      {
        title: "Tabelas da Seleção limpas",
        description: "1050 linha(s) removida(s) de 2 tabela(s).",
      },
    ]);
    expect(analyzeMovementSelection).toHaveBeenCalledTimes(2);
  });

  it("blocks a concurrent cleanup with the backend busy message", async () => {
    const user = userEvent.setup();
    vi.mocked(cleanMovementSelection).mockRejectedValue({
      code: "ORACLE_MOVEMENT_CLEANUP_BUSY",
      message: "ORACLE_MOVEMENT_CLEANUP_BUSY",
    });
    renderPanel();

    await user.click(
      await screen.findByRole("button", {
        name: "Limpar tabelas da Seleção",
      }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Executar delete" }),
    );

    await waitFor(() => {
      expect(useToastStore.getState().toasts).toMatchObject([
        {
          title: "Falha na limpeza da Seleção",
          description:
            "Já existe uma limpeza de tabelas em andamento. Aguarde a conclusão antes de iniciar outra.",
          variant: "destructive",
        },
      ]);
    });
  });
});
