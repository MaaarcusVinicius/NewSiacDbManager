import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectOracle,
  connectSavedOracleConnection,
  deleteSavedOracleConnection,
  disconnectOracle,
  getActiveProducts,
  getOracleDatafiles,
  getOracleInstanceInfo,
  getOracleParameters,
  getTablespaceSummary,
  listSavedOracleConnections,
  saveOracleConnection,
} from "@/infrastructure/tauri/commands";
import { OracleProductsPage } from "./OracleProductsPage";
import { useOracleInfoStore } from "@/stores/oracle-info-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";

vi.mock("@/infrastructure/tauri/commands", () => ({
  connectOracle: vi.fn(),
  connectSavedOracleConnection: vi.fn(),
  deleteSavedOracleConnection: vi.fn(),
  disconnectOracle: vi.fn(),
  getActiveProducts: vi.fn(),
  getOracleDatafiles: vi.fn(),
  getOracleInstanceInfo: vi.fn(),
  getOracleParameters: vi.fn(),
  getTablespaceSummary: vi.fn(),
  listSavedOracleConnections: vi.fn(),
  saveOracleConnection: vi.fn(),
}));

const savedConnection = {
  id: 8,
  username: "ADMIN",
  serverIp: "192.168.0.206",
  updatedAt: "2026-12-04 10:00:00",
};

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "SIAC",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 1,
};

describe("OracleProductsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listSavedOracleConnections).mockResolvedValue([]);
    vi.mocked(getOracleInstanceInfo).mockResolvedValue({
      versionBanner: "Oracle Database 19c",
      globalName: "ORCL.ORACLE",
      startupTime: "30/11/2026 07:44:11",
      daysOnline: "4",
    });
    vi.mocked(getOracleParameters).mockResolvedValue([]);
    vi.mocked(getTablespaceSummary).mockResolvedValue([]);
    vi.mocked(getOracleDatafiles).mockResolvedValue([]);
    useOracleInfoStore.getState().reset();
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
  });

  it("uses a clear action-oriented heading for new users", () => {
    render(<OracleProductsPage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Conectar a um servidor Oracle",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Informe usuário, senha e IP/i),
    ).toBeInTheDocument();
  });

  it("uses a compact layout for saved connections and access fields", async () => {
    vi.mocked(listSavedOracleConnections).mockResolvedValue([savedConnection]);
    const { container } = render(<OracleProductsPage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Conectar a um servidor Oracle",
      }),
    ).toHaveClass("text-2xl");

    expect(
      container.querySelector('section[aria-labelledby="oracle-title"]'),
    ).toHaveClass("space-y-4");

    const savedConnections = await screen.findByRole("region", {
      name: "Conexões salvas",
    });
    expect(savedConnections.querySelector("ul")).toHaveClass("sm:grid-cols-2");
    expect(screen.getByLabelText("Usuário Oracle")).toHaveClass("h-9");
    expect(screen.getByLabelText("Senha Oracle")).toHaveClass("h-9");
    expect(
      screen.getByRole("textbox", { name: "IP do servidor" }).closest("label"),
    ).toHaveClass("xl:col-span-1");
  });

  it("connects with transient credentials and clears the password field", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockResolvedValue(connectedOracleResponse);

    render(<OracleProductsPage />);

    await user.type(screen.getByLabelText("Usuário Oracle"), "admin");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(
      screen.getByRole("textbox", { name: "IP do servidor" }),
      "192.168.0.206",
    );
    expect(screen.getByLabelText("Usuário Oracle")).toHaveValue("ADMIN");
    expect(screen.getByLabelText("Senha Oracle")).toHaveValue(
      "TEMPORARY-SECRET",
    );
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));

    const statusText = await screen.findByText(
      "Conectado · Oracle 19.3.0.0.0 · Schema SIAC",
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
    expect(connectOracle).toHaveBeenCalledWith({
      username: "ADMIN",
      password: "TEMPORARY-SECRET",
      serverIp: "192.168.0.206",
    });
    expect(screen.getByLabelText("Senha Oracle")).toHaveValue("");
  });

  it("connects without preloading Oracle information (loads on demand from Informações Oracle)", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockResolvedValue(connectedOracleResponse);

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(screen.getByLabelText("IP do servidor"), "192.168.0.206");
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));

    expect(await screen.findByText("Conectado · Oracle 19.3.0.0.0 · Schema SIAC")).toBeInTheDocument();
    expect(getOracleInstanceInfo).not.toHaveBeenCalled();
    expect(getOracleParameters).not.toHaveBeenCalled();
    expect(getTablespaceSummary).not.toHaveBeenCalled();
    expect(getOracleDatafiles).not.toHaveBeenCalled();
  });

  it("saves credentials only after an explicit click without connecting", async () => {
    const user = userEvent.setup();
    vi.mocked(saveOracleConnection).mockResolvedValue(savedConnection);

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(screen.getByLabelText("IP do servidor"), "192.168.0.206");
    await user.click(screen.getByRole("button", { name: "Salvar conexão" }));

    expect(saveOracleConnection).toHaveBeenCalledWith({
      username: "ADMIN",
      password: "TEMPORARY-SECRET",
      serverIp: "192.168.0.206",
    });
    expect(connectOracle).not.toHaveBeenCalled();
    expect(await screen.findByText(/Conexão salva; nenhuma conexão foi iniciada/i))
      .toBeInTheDocument();
    expect(screen.getByLabelText("Senha Oracle")).toHaveValue("");
  });

  it("connects from a saved connection without returning its password to the UI", async () => {
    const user = userEvent.setup();
    vi.mocked(listSavedOracleConnections).mockResolvedValue([savedConnection]);
    vi.mocked(connectSavedOracleConnection).mockResolvedValue(
      connectedOracleResponse,
    );

    render(<OracleProductsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Conectar como ADMIN — IP do servidor 192.168.0.206",
      }),
    );

    expect(
      await screen.findByText("Conectado · Oracle 19.3.0.0.0 · Schema SIAC"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Usuário Oracle")).toHaveValue("ADMIN");
    expect(screen.getByLabelText("IP do servidor")).toHaveValue("192.168.0.206");
    expect(screen.getByLabelText("Senha Oracle")).toHaveValue("");
    expect(screen.getByLabelText("Senha Oracle")).toHaveAttribute(
      "placeholder",
      "Senha salva com segurança",
    );
    expect(connectSavedOracleConnection).toHaveBeenCalledWith(8);
    expect(connectOracle).not.toHaveBeenCalled();
    expect(getOracleInstanceInfo).not.toHaveBeenCalled();
    expect(getOracleParameters).not.toHaveBeenCalled();
    expect(getTablespaceSummary).not.toHaveBeenCalled();
    expect(getOracleDatafiles).not.toHaveBeenCalled();
  });

  it("keeps an unreadable saved connection and asks the user to enter its password again", async () => {
    const user = userEvent.setup();
    vi.mocked(listSavedOracleConnections).mockResolvedValue([savedConnection]);
    vi.mocked(connectSavedOracleConnection).mockRejectedValue({
      code: "SAVED_CONNECTION_UNREADABLE",
      message: "DPAPI failed for protected-password-bytes",
    });

    render(<OracleProductsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Conectar como ADMIN — IP do servidor 192.168.0.206",
      }),
    );

    expect(
      await screen.findByText(
        "A senha salva não pode ser lida neste perfil do Windows. Informe-a novamente e salve a conexão.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Conectar como ADMIN — IP do servidor 192.168.0.206",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Senha Oracle")).toBeEnabled();
    expect(
      screen.queryByText(/protected-password-bytes/),
    ).not.toBeInTheDocument();
  });

  it("removes a saved connection only after confirming and does not connect it", async () => {
    const user = userEvent.setup();
    vi.mocked(listSavedOracleConnections).mockResolvedValue([savedConnection]);
    vi.mocked(deleteSavedOracleConnection).mockResolvedValue(undefined);

    render(<OracleProductsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Remover conexão salva de ADMIN — IP do servidor 192.168.0.206",
      }),
    );

    expect(
      screen.getByRole("alertdialog", {
        name: "Remover conexão salva de ADMIN — 192.168.0.206",
      }),
    ).toBeInTheDocument();
    expect(deleteSavedOracleConnection).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Remover conexão salva" }));

    expect(deleteSavedOracleConnection).toHaveBeenCalledWith(8);
    expect(connectSavedOracleConnection).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/Nenhuma sessão Oracle ativa foi desconectada/i),
    ).toBeInTheDocument();
  });

  it("reports a saved connection failure without removing its entry", async () => {
    const user = userEvent.setup();
    vi.mocked(listSavedOracleConnections).mockResolvedValue([savedConnection]);
    vi.mocked(connectSavedOracleConnection).mockRejectedValue({
      code: "SAVED_ORACLE_UNAVAILABLE",
      message: "ORA-01017 password=plaintext",
    });

    render(<OracleProductsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Conectar como ADMIN — IP do servidor 192.168.0.206",
      }),
    );

    expect(
      await screen.findByText(
        "Não foi possível conectar. A conexão salva foi mantida; confira os dados ou atualize a senha.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Conectar como ADMIN — IP do servidor 192.168.0.206",
      }),
    ).toBeInTheDocument();
    expect(deleteSavedOracleConnection).not.toHaveBeenCalled();
  });

  it("loads the bounded active-product preview after connecting", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockResolvedValue(connectedOracleResponse);
    vi.mocked(getActiveProducts).mockResolvedValue([
      {
        productId: "901",
        name: "Produto de teste",
        purchaseCost: "12.35",
        price: "20.00",
      },
    ]);

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(
      screen.getByRole("textbox", { name: "IP do servidor" }),
      "192.168.0.206",
    );
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));
    await screen.findByText("Conectado · Oracle 19.3.0.0.0 · Schema SIAC");
    await user.click(screen.getByRole("button", { name: "Consultar produtos ativos" }));

    expect(await screen.findByText("Produto de teste")).toBeInTheDocument();
    expect(screen.getByText("12.35")).toBeInTheDocument();
    expect(screen.getByText("20.00")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Produtos ativos" });
    expect(
      screen.getByRole("region", {
        name: "Tabela rolável: Produtos ativos",
      }),
    ).toContainElement(table);
    expect(getActiveProducts).toHaveBeenCalledOnce();
  });

  it("rejects values that are not IPv4 addresses before connecting", async () => {
    const user = userEvent.setup();
    render(<OracleProductsPage />);

    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    const serverIp = screen.getByRole("textbox", {
      name: "IP do servidor",
    }) as HTMLInputElement;
    await user.type(serverIp, "999.999.999.999");

    expect(serverIp.checkValidity()).toBe(false);
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));
    expect(connectOracle).not.toHaveBeenCalled();
  });

  it("distinguishes an empty Oracle result from an unrun query", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockResolvedValue(connectedOracleResponse);
    vi.mocked(getActiveProducts).mockResolvedValue([]);

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(
      screen.getByRole("textbox", { name: "IP do servidor" }),
      "192.168.0.206",
    );
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));
    await screen.findByText("Conectado · Oracle 19.3.0.0.0 · Schema SIAC");
    await user.click(screen.getByRole("button", { name: "Consultar produtos ativos" }));

    expect(await screen.findByText("Nenhum produto ativo foi encontrado.")).toBeInTheDocument();
  });

  it("disconnects and clears the displayed product preview", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockResolvedValue(connectedOracleResponse);
    vi.mocked(getActiveProducts).mockResolvedValue([
      {
        productId: "901",
        name: "Produto de teste",
        purchaseCost: "12.35",
        price: "20.00",
      },
    ]);
    vi.mocked(disconnectOracle).mockResolvedValue(undefined);

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(
      screen.getByRole("textbox", { name: "IP do servidor" }),
      "192.168.0.206",
    );
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));
    await screen.findByText("Conectado · Oracle 19.3.0.0.0 · Schema SIAC");
    await user.click(screen.getByRole("button", { name: "Consultar produtos ativos" }));
    expect(await screen.findByText("Produto de teste")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Desconectar" })).toHaveClass(
      "bg-destructive",
      "text-destructive-foreground",
      "border-destructive",
      "font-semibold",
    );
    await user.click(screen.getByRole("button", { name: "Desconectar" }));

    expect(await screen.findByText("Desconectado")).toBeInTheDocument();
    expect(screen.queryByText(/Schema SIAC/)).not.toBeInTheDocument();
    expect(screen.queryByText("Produto de teste")).not.toBeInTheDocument();
    expect(disconnectOracle).toHaveBeenCalledOnce();
  });

  it("shows a safe connection error without exposing Oracle details", async () => {
    const user = userEvent.setup();
    vi.mocked(connectOracle).mockRejectedValue({
      code: "ORACLE_UNAVAILABLE",
      message: "ORA-01017: private host and credential details",
    });

    render(<OracleProductsPage />);
    await user.type(screen.getByLabelText("Usuário Oracle"), "ADMIN");
    await user.type(screen.getByLabelText("Senha Oracle"), "temporary-secret");
    await user.type(
      screen.getByRole("textbox", { name: "IP do servidor" }),
      "192.168.0.206",
    );
    await user.click(screen.getByRole("button", { name: "Conectar Oracle" }));

    expect(
      await screen.findByText(
        "Não foi possível conectar ao Oracle. Confira os dados e tente novamente.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/private host and credential details/),
    ).not.toBeInTheDocument();
  });
});
