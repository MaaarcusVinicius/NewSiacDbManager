import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_THEME_ID,
  THEME_ID_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
} from "@/features/appearance/theme-preferences";
import {
  getDbaUsers,
  getOracleDatafiles,
  getOracleInstanceInfo,
  getOracleParameters,
  getTablespaceSummary,
  lockAgenda,
} from "@/infrastructure/tauri/commands";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useNavigationStore } from "@/stores/navigation-store";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { useOracleInfoStore } from "@/stores/oracle-info-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useThemeStore } from "@/stores/theme-store";
import { useToastStore } from "@/stores/toast-store";
import { App } from "./App";

vi.mock("@/infrastructure/tauri/commands", () => ({
  cancelAllBackupRestoreJobs: vi.fn().mockResolvedValue(false),
  hasActiveBackupRestoreJobs: vi.fn().mockResolvedValue(false),
  listBackupRestoreJobs: vi.fn().mockResolvedValue([]),
  getBackupRestoreCapabilities: vi.fn().mockResolvedValue({ tools: [] }),
  connectOracle: vi.fn(),
  connectSavedOracleConnection: vi.fn(),
  deleteSavedOracleConnection: vi.fn(),
  disconnectOracle: vi.fn(),
  getActiveProducts: vi.fn(),
  getCompanies: vi.fn().mockResolvedValue([]),
  getCompanyFinancialMovements: vi.fn().mockResolvedValue({
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: 50,
  }),
  analyzeMovementCleanup: vi.fn().mockResolvedValue({
    tables: [],
    protectedTables: [],
    customProtectedTables: [],
    suspendedReservedTables: [],
    protectedCount: 0,
    deletableCount: 0,
    deletableRowCount: "0",
  }),
  analyzeMovementSelection: vi.fn().mockResolvedValue({
    entities: [],
    defaultPreservedTables: [],
    tables: [],
  }),
  cleanMovementSelection: vi.fn().mockResolvedValue({
    deletedRows: 0,
    cleanedTables: 0,
  }),
  addMovementProtectedTables: vi.fn(),
  removeMovementProtectedTables: vi.fn(),
  getDbaUsers: vi.fn().mockResolvedValue([]),
  dropOracleUser: vi.fn(),
  getOracleInstanceInfo: vi.fn().mockResolvedValue({
    versionBanner: "Oracle Database 19c",
    globalName: "ORCL.ORACLE",
    startupTime: "30/11/2026 07:44:11",
    daysOnline: "4",
  }),
  getOracleParameters: vi.fn().mockResolvedValue([
    { parameter: "DISK_ASYNCH_IO", value: "TRUE" },
  ]),
  getTablespaceSummary: vi.fn().mockResolvedValue([]),
  getOracleDatafiles: vi.fn().mockResolvedValue([]),
  listSavedOracleConnections: vi.fn().mockResolvedValue([]),
  saveOracleConnection: vi.fn(),
  getDiagnostics: vi.fn().mockResolvedValue({
    appName: "NewSiacDbManager",
    appVersion: "0.1.0",
    operatingSystem: "Windows",
    architecture: "x86_64",
    database: { status: "connected", schemaVersion: 0 },
    station: null,
  }),
  getAgendaPasswordStatus: vi.fn().mockResolvedValue({
    defined: true,
    unlocked: true,
    recoveryEmail: "user@example.com",
  }),
  lockAgenda: vi.fn().mockResolvedValue(undefined),
  sendAgendaPasswordRecovery: vi
    .fn()
    .mockResolvedValue("user@example.com"),
  listAgendaAppointments: vi.fn().mockResolvedValue([]),
  listAgendaProfessionals: vi.fn().mockResolvedValue([]),
  listAgendaClients: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/infrastructure/tauri/events", () => ({
  listenBackendReady: vi.fn(async () => () => undefined),
  listenBackupRestoreJobEvent: vi.fn(async () => () => undefined),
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

describe("App navigation", () => {
  beforeEach(() => {
    useAgendaAccessStore.setState({ defined: null, unlocked: false });
    useNavigationStore.setState({ activeView: "overview" });
    useBackendActivityStore.setState({ pendingCount: 0 });
    useThemeStore.setState({ themeId: DEFAULT_THEME_ID, mode: "light" });
    useOracleSessionStore.setState({
      connection: null,
      products: [],
      productsLoaded: false,
    });
    useOracleInfoStore.getState().reset();
    useToastStore.setState({ toasts: [] });
    window.localStorage.removeItem(THEME_ID_STORAGE_KEY);
    window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
    window.localStorage.removeItem("new-siac-db-manager.sidebar-collapsed");
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.classList.remove("dark");
    vi.clearAllMocks();
  });

  it("locks the agenda again after leaving it and returning", async () => {
    useAgendaAccessStore.setState({ defined: true, unlocked: true });
    useNavigationStore.setState({ activeView: "agenda" });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Agendamentos" }),
    ).toBeInTheDocument();

    act(() => {
      useNavigationStore.getState().navigateTo("diagnostics");
    });
    await waitFor(() => expect(lockAgenda).toHaveBeenCalledOnce());
    expect(useAgendaAccessStore.getState().unlocked).toBe(false);

    act(() => {
      useNavigationStore.getState().navigateTo("agenda");
    });
    expect(
      await screen.findByText("Agenda protegida"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Senha da Agenda"),
    ).toBeInTheDocument();

    // "Esqueci minha senha" reenvia a senha ao e-mail de recuperação.
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Esqueci minha senha" }),
    );
    expect(
      await screen.findByText(/Enviamos sua senha para "user@example\.com"\./),
    ).toBeInTheDocument();
  });

  it("shows only the company name in the footer", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("contentinfo")).toHaveTextContent(/^SIAC Sistemas$/);
  });

  it("shows the wait overlay and releases the app after backend work completes", () => {
    const finishCommand = useBackendActivityStore.getState().beginCommand();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );
    const shell = container.firstElementChild;

    expect(
      screen.getByText("Processando comando no backend."),
    ).toBeInTheDocument();
    expect(shell).toHaveAttribute("inert");

    act(finishCommand);

    expect(
      screen.queryByText("Processando comando no backend."),
    ).not.toBeInTheDocument();
    expect(shell).not.toHaveAttribute("inert");
  });

  it("scrolls only the main content on desktop", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(container.firstElementChild).toHaveClass(
      "md:h-dvh",
      "md:overflow-hidden",
    );
    expect(screen.getByRole("complementary")).toHaveClass("md:h-dvh");
    expect(screen.getByRole("banner")).toHaveClass("shrink-0");
    expect(screen.getByRole("main")).toHaveClass(
      "w-full",
      "md:min-h-0",
      "md:overflow-y-auto",
      "scrollbar-hidden",
    );
    expect(screen.getByRole("main")).not.toHaveClass("mx-auto");
    expect(screen.getByRole("main")).not.toHaveClass("max-w-[1440px]");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("contentinfo")).toHaveClass("shrink-0");
  });

  it("aligns the sidebar dividers with the main header and footer", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    const sidebarBrand = screen.getByText("SIAC / DB").parentElement?.parentElement;
    const sidebarSession = screen.getByText("NewSiacDbManager").parentElement
      ?.parentElement;

    expect(sidebarBrand).toHaveClass("h-[76px]");
    expect(screen.getByRole("banner")).toHaveClass("md:h-[76px]");
    expect(sidebarSession).toHaveClass("min-h-[52px]");
    expect(screen.getByRole("contentinfo")).toHaveClass("min-h-[52px]");
  });

  it("uses theme-aware rounding for buttons, cards, and fields", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(
      screen.getAllByRole("button", { name: "Conectar Oracle" })[0],
    ).toHaveClass("rounded-[var(--radius-control)]");
    expect(container.querySelector('[data-slot="card"]')).toHaveClass(
      "rounded-[var(--radius-surface)]",
    );

    await user.click(screen.getByRole("button", { name: "Conexão Oracle" }));

    expect(
      screen.getByRole("textbox", { name: "Usuário Oracle" }),
    ).toHaveClass("rounded-[var(--radius-control)]");
  });

  it("opens diagnostics from the desktop navigation", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole("heading", { name: "Limpeza e governança SIAC" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Diagnóstico técnico" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Diagnóstico do sistema" }),
    ).toBeInTheDocument();
  });

  it("opens Movimento / Financeiro and Movimento / Movimentação from the sidebar", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Movimento" }),
    );
    await user.click(screen.getByRole("button", { name: "Financeiro" }));

    expect(
      await screen.findByRole("heading", { name: "Financeiro" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Selecione uma empresa para processar os títulos/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Movimentação" }));

    expect(
      await screen.findByRole("heading", { name: "Movimentação" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Planejamento")).not.toBeInTheDocument();
    expect(screen.getByText("Schema conectado")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Seleção" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Personalizada" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Abrir Financeiro" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Personalizada" }));
    await user.click(screen.getByRole("button", { name: "Abrir Financeiro" }));

    expect(
      await screen.findByRole("heading", { name: "Financeiro" }),
    ).toBeInTheDocument();
  });

  it("opens appearance from the desktop navigation", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Aparência" }));

    expect(
      await screen.findByRole("heading", { name: "Aparência" }),
    ).toBeInTheDocument();
  });

  it("blocks Usuários Oracle without a connection and directs to the Oracle screen", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    const oracleButton = screen.getByRole("button", {
      name: "Conexão Oracle",
    });

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Usuários Oracle" }));

    expect(
      screen.getByText("Conexão Oracle necessária"),
    ).toBeInTheDocument();
    expect(oracleButton).toHaveClass("oracle-connection-pulse-glow");
    expect(
      screen.getByText("Conexão Oracle necessária").closest('[role="status"]'),
    ).toHaveClass("toast-connection-glow");
    expect(
      screen.getByText(/informe usuário, senha e IP do servidor/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Informações Oracle" }),
    );
    expect(screen.getAllByText("Conexão Oracle necessária")).toHaveLength(2);

    expect(
      screen.getByRole("heading", { name: "Limpeza e governança SIAC" }),
    ).toBeInTheDocument();

    const openConnectionButtons = screen.getAllByRole("button", {
      name: "Abrir Conexão Oracle",
    });
    await user.click(openConnectionButtons[openConnectionButtons.length - 1]!);

    expect(
      await screen.findByRole("heading", { name: "Conectar a um servidor Oracle" }),
    ).toBeInTheDocument();
  });

  it("keeps the existing DBA users and session KILL screen unchanged", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(getDbaUsers).mockResolvedValue([
      {
        username: "ALR",
        creationDate: "04/11/2026",
        lastLogin: "04/12/2026",
        daysWithoutLogin: "0",
        sizeGb: "36.81",
        activeSessions: [
          {
            sid: 799,
            serial: 24288,
            username: "ALR",
            status: "INACTIVE",
            osUser: "Requisito-pc",
            machine: "WORKGROUP\\REQUISITO",
            terminal: "REQUISITO",
            program: "Siac.exe",
            module: "Siac.exe",
            logonTime: "04/12/2026 11:46:17",
          },
        ],
      },
    ]);
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Usuários Oracle" }));

    expect(
      await screen.findByRole("heading", { name: "Usuários Oracle" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("table", { name: "Usuários Oracle" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver sessões do usuário ALR" })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Ver sessões do usuário ALR" }),
    );
    const sessions = screen.getByRole("table", {
      name: "Sessões ativas de ALR",
    });
    expect(
      within(sessions).getByRole("button", {
        name: "Encerrar sessão 799 do usuário ALR",
      }),
    ).toHaveTextContent("Remover");
  });

  it("loads instance details on demand from the separate information page and supports refresh", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));

    expect(screen.getByText(/ainda não foram carregadas/)).toBeInTheDocument();
    expect(getOracleInstanceInfo).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Carregar" }));
    expect(await screen.findByText("Oracle Database 19c")).toBeInTheDocument();
    expect(screen.getByText("ORCL.ORACLE")).toBeInTheDocument();
    expect(getOracleInstanceInfo).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(getOracleInstanceInfo).toHaveBeenCalledTimes(2);
  });

  it("force-refreshes every Oracle information tab from the hero button", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    expect(getOracleInstanceInfo).not.toHaveBeenCalled();
    expect(getTablespaceSummary).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Carregar todas as opções" }),
    );

    await waitFor(() => {
      expect(getOracleInstanceInfo).toHaveBeenCalledOnce();
      expect(getTablespaceSummary).toHaveBeenCalledOnce();
      expect(getOracleDatafiles).toHaveBeenCalledOnce();
      expect(getOracleParameters).toHaveBeenCalledOnce();
    });
    expect(
      await screen.findByText("As quatro abas foram atualizadas."),
    ).toBeInTheDocument();
  });

  it("reports partial master-load failures while allowing the other tabs to load", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(getTablespaceSummary).mockRejectedValue({
      code: "ORACLE_TABLESPACE_QUERY_FAILED",
      oracleError: {
        code: "ORA-00942",
        message: "table or view does not exist",
      },
    });
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    expect(getOracleInstanceInfo).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Carregar todas as opções" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha ao carregar: Tablespaces — Não foi possível consultar os tablespaces Oracle.",
    );
    expect(getOracleDatafiles).toHaveBeenCalledOnce();
    expect(getOracleParameters).toHaveBeenCalledOnce();
  });

  it("supports keyboard navigation across Oracle information tabs", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    const instanceTab = await screen.findByRole("tab", { name: "Instância" });
    expect(instanceTab).toHaveClass("oracle-info-tab-selected");
    instanceTab.focus();
    await user.keyboard("{ArrowRight}");

    const tablespacesTab = screen.getByRole("tab", { name: "Tablespaces" });
    expect(tablespacesTab).toHaveFocus();
    expect(tablespacesTab).toHaveAttribute("aria-selected", "false");
    expect(tablespacesTab).not.toHaveClass("oracle-info-tab-selected");
    expect(getTablespaceSummary).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(tablespacesTab).toHaveAttribute("aria-selected", "true");
    expect(instanceTab).not.toHaveClass("oracle-info-tab-selected");
    expect(tablespacesTab).toHaveClass("oracle-info-tab-selected");
    expect(getTablespaceSummary).not.toHaveBeenCalled();
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "aria-labelledby",
      "oracle-info-tab-tablespaces",
    );

    await user.click(screen.getByRole("button", { name: "Carregar" }));
    expect(getTablespaceSummary).toHaveBeenCalledOnce();
  });

  it("keeps a tablespace query available when the instance query fails", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(getOracleInstanceInfo).mockRejectedValue({
      code: "ORACLE_INSTANCE_QUERY_FAILED",
    });
    vi.mocked(getTablespaceSummary).mockResolvedValue([
      {
        tablespaceName: "DADOS",
        totalMb: "100.00",
        usedMb: "100.00",
        freeMb: "0.00",
        usedPercent: "100.00",
        freePercent: "0.00",
      },
    ]);
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    await user.click(screen.getByRole("button", { name: "Carregar" }));
    expect(
      await screen.findByText("Não foi possível consultar os dados da instância Oracle."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Tablespaces" }));
    await user.click(screen.getByRole("button", { name: "Carregar" }));
    expect(await screen.findByText("DADOS")).toBeInTheDocument();
    expect(screen.getByText("0.00")).toBeInTheDocument();
    expect(
      screen.queryByText("Não foi possível consultar os dados da instância Oracle."),
    ).not.toBeInTheDocument();
  });

  it("loads all Oracle datafiles and displays their legacy metadata", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(getOracleDatafiles).mockResolvedValue([
      {
        tablespaceName: "DADOS",
        fileName: "C:\\ORACLE\\ORADATA\\ORCL\\DADOS01.DBF",
        sizeGb: "31.00",
        onlineStatus: "ONLINE",
        autoExtensible: "NO",
      },
    ]);
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    await user.click(
      await screen.findByRole("tab", { name: "Arquivos de dados" }),
    );
    expect(getOracleDatafiles).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Carregar" }));
    expect(
      await screen.findByText("C:\\ORACLE\\ORADATA\\ORCL\\DADOS01.DBF"),
    ).toBeInTheDocument();
    expect(screen.getByText("31.00")).toBeInTheDocument();
    expect(screen.getByText("ONLINE")).toBeInTheDocument();
    expect(screen.getByText("NO")).toBeInTheDocument();
    expect(getOracleDatafiles).toHaveBeenCalledOnce();
  });

  it("loads Oracle parameters from the Informações Oracle submenu", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(getOracleParameters).mockResolvedValue([
      { parameter: "DISK_ASYNCH_IO", value: "TRUE" },
      { parameter: "OPTIMIZER_MODE", value: "FIRST_ROWS" },
      { parameter: "OPEN_CURSORS", value: "5000" },
    ]);
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: "Expandir Conexão Oracle" }),
    );
    await user.click(screen.getByRole("button", { name: "Informações Oracle" }));
    await user.click(
      await screen.findByRole("tab", { name: "Parâmetros Oracle" }),
    );
    expect(getOracleParameters).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Carregar" }));
    const table = await screen.findByRole("table", {
      name: "Parâmetros Oracle",
    });
    expect(table).toHaveClass("text-xs", "oracle-parameters-grid");
    const validRow = within(table).getByRole("row", {
      name: /DISK_ASYNCH_IO TRUE/,
    });
    const invalidRow = within(table).getByRole("row", {
      name: /OPTIMIZER_MODE FIRST_ROWS/,
    });
    expect(validRow).toHaveAttribute("data-validation", "valid");
    expect(
      within(validRow).getByTestId("validation-icon-valid"),
    ).toBeInTheDocument();
    expect(within(validRow).queryByText(/Esperado:/)).not.toBeInTheDocument();
    expect(invalidRow).toHaveAttribute("data-validation", "invalid");
    expect(
      within(invalidRow).getByTestId("validation-icon-invalid"),
    ).toBeInTheDocument();
    expect(within(invalidRow).getByText("Esperado:")).toBeInTheDocument();
    expect(within(invalidRow).getByText("ALL_ROWS")).toBeInTheDocument();
    expect(validRow).not.toHaveStyle({
      backgroundColor: "rgb(200, 230, 255)",
    });
    expect(invalidRow).not.toHaveStyle({
      backgroundColor: "rgb(255, 200, 200)",
    });
    expect(within(table).getByText("5000")).toBeInTheDocument();
    expect(getOracleParameters).toHaveBeenCalledOnce();
  });

  it("toggles the theme mode from the header and persists the choice", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    const darkToggle = screen.getByRole("button", {
      name: "Ativar tema escuro",
    });

    expect(darkToggle).toHaveAttribute("aria-pressed", "false");

    await user.click(darkToggle);

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-theme", "siac");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");

    await user.click(
      screen.getByRole("button", { name: "Ativar tema claro" }),
    );

    expect(document.documentElement).not.toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("light");
  });
});
