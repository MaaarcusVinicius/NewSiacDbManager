import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dropOracleUser,
  getDbaUsers,
  killOracleSession,
} from "@/infrastructure/tauri/commands";
import type { DbaSession, DbaUser } from "@/infrastructure/tauri/commands";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { DbaUsersPage } from "./DbaUsersPage";

const createOracleUserMock = vi.hoisted(() => vi.fn());
const getLocalLogsMock = vi.hoisted(() => vi.fn());

vi.mock("@/infrastructure/tauri/commands", () => ({
  connectOracle: vi.fn(),
  disconnectOracle: vi.fn(),
  getActiveProducts: vi.fn(),
  getDbaUsers: vi.fn(),
  createOracleUser: createOracleUserMock,
  dropOracleUser: vi.fn(),
  killOracleSession: vi.fn(),
  getLocalLogs: getLocalLogsMock,
}));

const session: DbaSession = {
  sid: 13,
  serial: 5039,
  username: "EMILIOR",
  status: "INACTIVE",
  osUser: "Emilior",
  machine: "WORKGROUP\\EMILIO",
  terminal: "EMILIO",
  program: "plsqldev.exe",
  module: "PL/SQL Developer",
  logonTime: "03/12/2026 14:08:51",
};

const secondSession: DbaSession = {
  ...session,
  sid: 14,
  serial: 5040,
  status: "INACTIVE",
  program: "sqlplus.exe",
  logonTime: "04/12/2026 16:30:00",
};

const users: DbaUser[] = [
  {
    username: "ADMIN",
    creationDate: "20/10/2026",
    lastLogin: "03/12/2026",
    daysWithoutLogin: "0",
    sizeGb: "0.32",
    activeSessions: [],
  },
  {
    username: "EMILIOR",
    creationDate: "27/11/2026",
    lastLogin: "14/11/2026",
    daysWithoutLogin: "24",
    sizeGb: "0.69",
    activeSessions: [session],
  },
];

const connectedOracleResponse = {
  serverVersion: "19.3.0.0.0",
  username: "ADMIN",
  schema: "ADMIN",
  serverIp: "192.168.0.206",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 1,
};

describe("DbaUsersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDbaUsers).mockReset();
    vi.mocked(dropOracleUser).mockReset();
    vi.mocked(killOracleSession).mockReset();
    createOracleUserMock.mockReset();
    createOracleUserMock.mockResolvedValue({
      username: "NOVO_USER",
      completedSteps: 5,
      totalSteps: 5,
      auditWarning: false,
    });
    getLocalLogsMock.mockReset();
    getLocalLogsMock.mockResolvedValue({ files: [] });
    useOracleSessionStore.setState({
      connection: connectedOracleResponse,
      products: [],
      productsLoaded: false,
    });
    vi.mocked(getDbaUsers).mockResolvedValue(users);
    vi.mocked(dropOracleUser).mockResolvedValue(undefined);
  });

  it("loads users and renders a trash action per row", async () => {
    render(<DbaUsersPage />);

    expect(await screen.findByText("ADMIN")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /EMILIOR/ })).toBeInTheDocument();
    expect(screen.getByText("0.32")).toBeInTheDocument();
    expect(screen.getByText("1 sessão")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Usuários Oracle" });
    expect(
      screen.getByRole("region", {
        name: "Tabela rolável: Usuários Oracle",
      }),
    ).toContainElement(table);
    expect(
      screen.getByRole("button", { name: "Excluir usuário ADMIN" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ver sessões do usuário ADMIN" }),
    ).toBeDisabled();
    expect(getDbaUsers).toHaveBeenCalledOnce();
  });

  it("sorts users when a column header is clicked and exposes aria-sort", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    const table = screen.getByRole("table", { name: "Usuários Oracle" });
    const rowOrder = () =>
      within(table)
        .getAllByRole("button", { name: /Excluir usuário/ })
        .map((button) => button.getAttribute("aria-label"));

    expect(rowOrder()).toEqual([
      "Excluir usuário ADMIN",
      "Excluir usuário EMILIOR",
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Usuário" }),
    ).toHaveAttribute("aria-sort", "ascending");

    await user.click(screen.getByRole("button", { name: "Usuário" }));

    expect(rowOrder()).toEqual([
      "Excluir usuário EMILIOR",
      "Excluir usuário ADMIN",
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Usuário" }),
    ).toHaveAttribute("aria-sort", "descending");

    await user.click(screen.getByRole("button", { name: "Usuário" }));

    expect(rowOrder()).toEqual([
      "Excluir usuário ADMIN",
      "Excluir usuário EMILIOR",
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Usuário" }),
    ).toHaveAttribute("aria-sort", "ascending");
  });

  it("sorts dates chronologically, numbers numerically and nulls last", async () => {
    const user = userEvent.setup();
    const sortableUsers: DbaUser[] = [
      {
        username: "ZULU",
        creationDate: "03/12/2026",
        lastLogin: null,
        daysWithoutLogin: "9",
        sizeGb: "9",
        activeSessions: [],
      },
      {
        username: "MIKE",
        creationDate: "27/11/2026",
        lastLogin: "14/11/2026",
        daysWithoutLogin: "24",
        sizeGb: "0.69",
        activeSessions: [session, secondSession],
      },
      {
        username: "ALFA",
        creationDate: "05/01/2025",
        lastLogin: "01/01/2026",
        daysWithoutLogin: "100",
        sizeGb: "10",
        activeSessions: [],
      },
    ];
    vi.mocked(getDbaUsers).mockResolvedValue(sortableUsers);
    render(<DbaUsersPage />);

    await screen.findByText("ZULU");
    const table = screen.getByRole("table", { name: "Usuários Oracle" });
    const rowOrder = () =>
      within(table)
        .getAllByRole("button", { name: /Excluir usuário/ })
        .map((button) => button.getAttribute("aria-label"));

    // Ordem inicial: usuário ascendente, independente da ordem de entrada.
    expect(rowOrder()).toEqual([
      "Excluir usuário ALFA",
      "Excluir usuário MIKE",
      "Excluir usuário ZULU",
    ]);

    // Cronológica: 05/01/2025 < 27/11/2026 < 03/12/2026 (não lexicográfica).
    await user.click(screen.getByRole("button", { name: "Data Criação" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário ALFA",
      "Excluir usuário MIKE",
      "Excluir usuário ZULU",
    ]);

    // Numérica: 0.69 < 9 < 10 (não "0.69" < "10" < "9" como texto).
    await user.click(screen.getByRole("button", { name: "Tamanho GB" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário MIKE",
      "Excluir usuário ZULU",
      "Excluir usuário ALFA",
    ]);

    // Numérica: 9 < 24 < 100 (não "100" < "24" < "9" como texto).
    await user.click(screen.getByRole("button", { name: "Dias Sem Login" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário ZULU",
      "Excluir usuário MIKE",
      "Excluir usuário ALFA",
    ]);

    // Contagem de sessões; empate em 0 desempata por usuário ascendente.
    await user.click(screen.getByRole("button", { name: "Sessões" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário ALFA",
      "Excluir usuário ZULU",
      "Excluir usuário MIKE",
    ]);

    // Último login ascendente/descendente mantém o valor ausente por último.
    await user.click(screen.getByRole("button", { name: "Último Login" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário ALFA",
      "Excluir usuário MIKE",
      "Excluir usuário ZULU",
    ]);

    await user.click(screen.getByRole("button", { name: "Último Login" }));
    expect(rowOrder()).toEqual([
      "Excluir usuário MIKE",
      "Excluir usuário ALFA",
      "Excluir usuário ZULU",
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Último Login" }),
    ).toHaveAttribute("aria-sort", "descending");
  });

  it("opens the create-user form with the SIAC database defaults", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    expect(dialog).toHaveTextContent("DADOS");
    expect(dialog).toHaveTextContent("TEMPO");
    expect(dialog).toHaveTextContent("DEFAULT");
    expect(dialog).toHaveTextContent("CONNECT · CREATE SESSION");
    expect(dialog).toHaveTextContent("senha inicial fixa");
    expect(dialog).toHaveTextContent("extraível");
    expect(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    ).toBeDisabled();
    expect(dropOracleUser).not.toHaveBeenCalled();
  });

  it("uppercases and locally validates the new username before enabling creation", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    const usernameInput = within(dialog).getByRole("textbox", {
      name: "Nome do usuário Oracle",
    });

    await user.type(usernameInput, "emilior");
    expect(usernameInput).toHaveValue("EMILIOR");
    expect(dialog).toHaveTextContent("Este usuário já consta na lista carregada.");

    await user.clear(usernameInput);
    await user.type(usernameInput, "1bad");
    expect(usernameInput).toHaveValue("1BAD");
    expect(dialog).toHaveTextContent(
      "Use uma letra no início e somente letras, números, _, $ ou #.",
    );

    await user.clear(usernameInput);
    await user.type(usernameInput, "novo_user");
    expect(usernameInput).toHaveValue("NOVO_USER");
    expect(dialog).toHaveTextContent(
      "Nome válido na lista carregada; o backend fará a validação final.",
    );
    expect(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    ).toBeEnabled();
  });

  it("creates the validated username and refreshes the Oracle user list", async () => {
    const user = userEvent.setup();
    vi.mocked(getDbaUsers)
      .mockResolvedValueOnce(users)
      .mockResolvedValueOnce([
        ...users,
        {
          username: "NOVO_USER",
          creationDate: "07/12/2026",
          lastLogin: null,
          daysWithoutLogin: null,
          sizeGb: "0",
          activeSessions: [],
        },
      ]);
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nome do usuário Oracle" }),
      "novo_user",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    );

    await waitFor(() => {
      expect(createOracleUserMock).toHaveBeenCalledWith({
        username: "NOVO_USER",
      });
    });
    expect(await screen.findByText("NOVO_USER")).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Criar usuário Oracle" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the Oracle diagnostic and partial progress visible after a failed creation", async () => {
    const user = userEvent.setup();
    createOracleUserMock.mockRejectedValue({
      code: "DBA_CREATE_USER_FAILED",
      oracleError: {
        code: "ORA-01031",
        message: "ORA-01031: insufficient privileges",
      },
      operationProgress: {
        completedSteps: 2,
        totalSteps: 5,
        currentStep: 3,
        outcomeUnknown: true,
        auditFailed: false,
      },
    });
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nome do usuário Oracle" }),
      "novo_user",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "etapa 3 de 5",
    );
    expect(dialog).toHaveTextContent(
      "Verifique o estado no Oracle antes de tentar novamente.",
    );
    expect(dialog).toHaveTextContent(
      "ORA-01031: insufficient privileges",
    );
    expect(createOracleUserMock).toHaveBeenCalledWith({
      username: "NOVO_USER",
    });
    expect(
      screen.getByRole("dialog", { name: "Criar usuário Oracle" }),
    ).toBeInTheDocument();
  });

  it("reports creation success separately when refreshing the user list fails", async () => {
    const user = userEvent.setup();
    vi.mocked(getDbaUsers)
      .mockResolvedValueOnce(users)
      .mockRejectedValueOnce({ code: "DBA_QUERY_FAILED" });
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nome do usuário Oracle" }),
      "novo_user",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    );

    expect(
      await screen.findByText(/Usuário NOVO_USER criado com sucesso/),
    ).toHaveTextContent("Não foi possível atualizar a lista");
    expect(
      screen.queryByRole("dialog", { name: "Criar usuário Oracle" }),
    ).not.toBeInTheDocument();
    expect(createOracleUserMock).toHaveBeenCalledWith({
      username: "NOVO_USER",
    });
  });

  it("prevents closing or submitting again while Oracle creation is running", async () => {
    const user = userEvent.setup();
    let finishCreation!: (result: {
      username: string;
      completedSteps: number;
      totalSteps: number;
      auditWarning: boolean;
    }) => void;
    createOracleUserMock.mockReturnValue(
      new Promise((resolve) => {
        finishCreation = resolve;
      }),
    );
    render(<DbaUsersPage />);

    await screen.findByText("ADMIN");
    await user.click(screen.getByRole("button", { name: "Criar usuário" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Criar usuário Oracle",
    });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nome do usuário Oracle" }),
      "novo_user",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Criar usuário" }),
    );

    const pendingButton = within(dialog).getByRole("button", {
      name: "Criando…",
    });
    expect(pendingButton).toBeDisabled();
    expect(
      within(dialog).getByRole("button", {
        name: "Fechar criação de usuário",
      }),
    ).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    expect(createOracleUserMock).toHaveBeenCalledOnce();

    finishCreation({
      username: "NOVO_USER",
      completedSteps: 5,
      totalSteps: 5,
      auditWarning: false,
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Criar usuário Oracle" }),
      ).not.toBeInTheDocument();
    });
  });

  it("expands session details without exposing the redundant machine column", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    expect(screen.queryByText("WORKGROUP\\EMILIO")).not.toBeInTheDocument();
    const eye = await screen.findByRole("button", {
      name: "Ver sessões do usuário EMILIOR",
    });
    expect(eye).toHaveAttribute("aria-expanded", "false");

    await user.click(eye);

    const sessionTable = screen.getByRole("table", {
      name: "Sessões ativas de EMILIOR",
    });
    expect(sessionTable).toBeInTheDocument();
    for (const header of [
      "SID",
      "SERIAL",
      "USERNAME",
      "STATUS",
      "OSUSER",
      "TERMINAL",
      "PROGRAM",
      "MODULE",
      "LOGON_TIME",
      "KILL",
    ]) {
      expect(
        screen.getByRole("columnheader", { name: header }),
      ).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("columnheader", { name: "MACHINE" }),
    ).not.toBeInTheDocument();
    for (const column of ["module", "terminal", "osUser", "program"]) {
      expect(
        within(sessionTable).getByRole("columnheader", {
          name: column.toUpperCase(),
        }),
      ).toHaveAttribute("data-session-column", column);
    }
    expect(screen.getByText("13")).toBeInTheDocument();
    expect(screen.getByText("5039")).toBeInTheDocument();
    expect(screen.getByText("Emilior")).toBeInTheDocument();
    expect(
      within(sessionTable).getByRole("button", {
        name: "Encerrar sessão 13 do usuário EMILIOR",
      }),
    ).toHaveTextContent("Remover");
    expect(
      screen.getByRole("button", { name: "Ocultar sessões do usuário EMILIOR" }),
    ).toHaveAttribute("aria-expanded", "true");

    await user.click(
      screen.getByRole("button", {
        name: "Ocultar sessões do usuário EMILIOR",
      }),
    );

    expect(
      screen.queryByRole("table", { name: "Sessões ativas de EMILIOR" }),
    ).not.toBeInTheDocument();
    expect(getDbaUsers).toHaveBeenCalledOnce();
  });

  it("keeps only one user's session grid expanded at a time", async () => {
    const user = userEvent.setup();
    const secondSession: DbaSession = {
      ...session,
      sid: 21,
      serial: 9808,
      username: "FERMAQUI",
    };
    vi.mocked(getDbaUsers).mockResolvedValue([
      ...users,
      {
        ...users[1]!,
        username: "FERMAQUI",
        activeSessions: [secondSession],
      },
    ]);

    render(<DbaUsersPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    );
    expect(
      screen.getByRole("table", { name: "Sessões ativas de EMILIOR" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Ver sessões do usuário FERMAQUI" }),
    );

    expect(
      screen.queryByRole("table", { name: "Sessões ativas de EMILIOR" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Sessões ativas de FERMAQUI" }),
    ).toBeInTheDocument();
  });

  it("confirms killing the selected session and refreshes the session list", async () => {
    const user = userEvent.setup();
    vi.mocked(getDbaUsers)
      .mockResolvedValueOnce(users)
      .mockResolvedValueOnce(
        users.map((entry) =>
          entry.username === "EMILIOR"
            ? { ...entry, activeSessions: [] }
            : entry,
        ),
      );
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    );
    const sessionTable = screen.getByRole("table", {
      name: "Sessões ativas de EMILIOR",
    });
    await user.click(
      within(sessionTable).getByRole("button", {
        name: "Encerrar sessão 13 do usuário EMILIOR",
      }),
    );

    expect(
      screen.getByRole("dialog", { name: "Encerrar sessão de EMILIOR" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/SID 13, serial 5039/)).toBeInTheDocument();
    expect(killOracleSession).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Encerrar sessão" }));

    expect(killOracleSession).toHaveBeenCalledWith({
      username: "EMILIOR",
      sid: 13,
      serial: 5039,
    });
    expect(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    ).toBeDisabled();
    expect(getDbaUsers).toHaveBeenCalledTimes(2);
  });

  it("does not kill a session when its confirmation is canceled", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    );
    const sessionTable = screen.getByRole("table", {
      name: "Sessões ativas de EMILIOR",
    });
    await user.click(
      within(sessionTable).getByRole("button", {
        name: "Encerrar sessão 13 do usuário EMILIOR",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(killOracleSession).not.toHaveBeenCalled();
  });

  it("refreshes sessions when the selected session is no longer active", async () => {
    const user = userEvent.setup();
    vi.mocked(getDbaUsers)
      .mockResolvedValueOnce(users)
      .mockResolvedValueOnce(
        users.map((entry) =>
          entry.username === "EMILIOR"
            ? { ...entry, activeSessions: [] }
            : entry,
        ),
      );
    vi.mocked(killOracleSession).mockRejectedValue({
      code: "DBA_SESSION_NOT_FOUND",
    });
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    );
    await user.click(
      within(
        screen.getByRole("table", { name: "Sessões ativas de EMILIOR" }),
      ).getByRole("button", {
        name: "Encerrar sessão 13 do usuário EMILIOR",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Encerrar sessão" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A sessão selecionada não está mais ativa. Atualize a lista.",
    );
    expect(
      await screen.findByRole("button", {
        name: "Ver sessões do usuário EMILIOR",
      }),
    ).toBeDisabled();
    expect(getDbaUsers).toHaveBeenCalledTimes(2);
  });

  it("asks for confirmation before deleting a user without sessions", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário ADMIN" }),
    );

    expect(
      screen.getByRole("dialog", { name: "Excluir usuário ADMIN" }),
    ).toBeInTheDocument();
    expect(dropOracleUser).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Excluir" }));

    expect(await screen.findByText("Exclusão concluída.")).toBeInTheDocument();
    expect(dropOracleUser).toHaveBeenCalledWith({
      username: "ADMIN",
      killSessions: false,
    });
  });

  it("cancels the active-sessions step without deleting", async () => {
    const user = userEvent.setup();
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário EMILIOR" }),
    );
    await user.click(screen.getByRole("button", { name: "Excluir" }));

    expect(
      await screen.findByRole("dialog", {
        name: "Encerrar sessões ativas de EMILIOR",
      }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Não" }));

    expect(dropOracleUser).not.toHaveBeenCalled();
  });

  it("confirms session termination and then deletes the user", async () => {
    const user = userEvent.setup();
    const usersWithTwoSessions = users.map((entry) =>
      entry.username === "EMILIOR"
        ? { ...entry, activeSessions: [session, secondSession] }
        : entry,
    );
    vi.mocked(getDbaUsers).mockResolvedValueOnce(usersWithTwoSessions);
    const finishSession = new Map<number, () => void>();
    vi.mocked(killOracleSession).mockImplementation(
      (request) =>
        new Promise<void>((resolve) => {
          finishSession.set(request.sid, resolve);
        }),
    );
    let finishDropUser!: () => void;
    vi.mocked(dropOracleUser).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishDropUser = resolve;
        }),
    );
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário EMILIOR" }),
    );
    await user.click(screen.getByRole("button", { name: "Excluir" }));
    expect(
      await screen.findByRole("dialog", {
        name: "Encerrar sessões ativas de EMILIOR",
      }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sim" }));

    const progressDialog = await screen.findByRole("dialog", {
      name: "Exclusão de usuário",
    });
    expect(progressDialog).toHaveTextContent("Usuário: EMILIOR");
    expect(progressDialog).toHaveTextContent("SID 13 · SERIAL 5039");
    expect(progressDialog).toHaveTextContent("SID 14 · SERIAL 5040");
    expect(progressDialog).toHaveTextContent("Em andamento");
    expect(
      screen.queryByTestId("user-deletion-shredder-animation"),
    ).not.toBeInTheDocument();
    const connectors = () =>
      Array.from(
        progressDialog.querySelectorAll<HTMLElement>("[data-step-connector]"),
      );
    expect(connectors()).toHaveLength(3);
    expect(connectors()[0]).toHaveClass("bg-primary");
    expect(connectors()[1]).toHaveClass("bg-border");
    expect(killOracleSession).toHaveBeenCalledTimes(1);
    expect(killOracleSession).toHaveBeenCalledWith({
      username: "EMILIOR",
      sid: 13,
      serial: 5039,
    });
    expect(dropOracleUser).not.toHaveBeenCalled();

    finishSession.get(13)?.();

    await waitFor(() => expect(killOracleSession).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(connectors()[1]).toHaveClass("bg-primary"));
    expect(connectors()[2]).toHaveClass("bg-border");
    expect(killOracleSession).toHaveBeenNthCalledWith(2, {
      username: "EMILIOR",
      sid: 14,
      serial: 5040,
    });
    expect(dropOracleUser).not.toHaveBeenCalled();

    finishSession.get(14)?.();

    await waitFor(() =>
      expect(dropOracleUser).toHaveBeenCalledWith({
        username: "EMILIOR",
        killSessions: true,
      }),
    );
    expect(
      screen.queryByRole("button", {
        name: "Interromper processo de exclusão",
      }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByTestId("user-deletion-shredder-animation"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Aguardando o Oracle concluir o DROP USER/),
    ).toBeInTheDocument();

    finishDropUser();

    expect(await screen.findByText("Exclusão concluída.")).toBeInTheDocument();
    expect(
      screen.queryByTestId("user-deletion-shredder-animation"),
    ).not.toBeInTheDocument();
    expect(dropOracleUser).toHaveBeenCalledWith({
      username: "EMILIOR",
      killSessions: true,
    });
    expect(
      within(progressDialog).getByRole("progressbar", {
        name: "Progresso da exclusão",
      }),
    ).toHaveAttribute("aria-valuenow", "100");
  });

  it("stops queued session kills and never starts the final user deletion", async () => {
    const user = userEvent.setup();
    const usersWithTwoSessions = users.map((entry) =>
      entry.username === "EMILIOR"
        ? { ...entry, activeSessions: [session, secondSession] }
        : entry,
    );
    vi.mocked(getDbaUsers).mockResolvedValueOnce(usersWithTwoSessions);
    let finishCurrentSession!: () => void;
    vi.mocked(killOracleSession).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishCurrentSession = resolve;
        }),
    );
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário EMILIOR" }),
    );
    await user.click(screen.getByRole("button", { name: "Excluir" }));
    await user.click(await screen.findByRole("button", { name: "Sim" }));

    const progressDialog = await screen.findByRole("dialog", {
      name: "Exclusão de usuário",
    });
    const stopButton = screen.getByRole("button", {
      name: "Interromper processo de exclusão",
    });
    expect(stopButton.querySelector("svg")).toHaveClass(
      "fill-destructive",
      "text-destructive",
    );
    expect(stopButton.querySelector(".bg-destructive-foreground")).toHaveClass(
      "rotate-45",
    );

    await user.click(stopButton);

    expect(progressDialog).toHaveTextContent(
      "Interrupção solicitada. A etapa atual será concluída antes de parar.",
    );
    expect(dropOracleUser).not.toHaveBeenCalled();

    finishCurrentSession();

    expect(
      await screen.findByText(
        "Processo interrompido pelo usuário. O usuário não foi excluído.",
      ),
    ).toBeInTheDocument();
    expect(killOracleSession).toHaveBeenCalledTimes(1);
    expect(dropOracleUser).not.toHaveBeenCalled();
    expect(progressDialog).toHaveTextContent("SID 14 · SERIAL 5040");
    expect(progressDialog).toHaveTextContent("Interrompida");
  });

  it("stops the deletion queue when a session cannot be terminated", async () => {
    const user = userEvent.setup();
    vi.mocked(killOracleSession).mockRejectedValue({
      code: "DBA_KILL_SESSION_FAILED",
    });
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário EMILIOR" }),
    );
    await user.click(screen.getByRole("button", { name: "Excluir" }));
    await user.click(
      await screen.findByRole("button", { name: "Sim" }),
    );

    const progressDialog = await screen.findByRole("dialog", {
      name: "Exclusão de usuário",
    });
    expect(await within(progressDialog).findByText("Falhou")).toBeInTheDocument();
    expect(progressDialog).toHaveTextContent(
      "Não foi possível encerrar a sessão Oracle.",
    );
    expect(
      within(progressDialog).getByRole("button", { name: "Visualizar log" }),
    ).toBeInTheDocument();
    expect(dropOracleUser).not.toHaveBeenCalled();
    expect(
      within(progressDialog).getByRole("progressbar", {
        name: "Progresso da exclusão",
      }),
    ).not.toHaveAttribute("aria-valuenow", "100");
  });

  it("opens the local logs from the failed user deletion step", async () => {
    const user = userEvent.setup();
    vi.mocked(dropOracleUser).mockRejectedValueOnce({
      code: "DBA_DROP_FAILED",
      oracleError: {
        code: "ORA-01940",
        message: "ORA-01940: cannot drop a user that is currently connected",
      },
    });
    getLocalLogsMock.mockResolvedValueOnce({
      files: [
        {
          name: "new-siac-db-manager.log.2026-12-16",
          modifiedAtUnixMs: 1797444433000,
          sizeBytes: 320,
          truncated: false,
          content:
            '{"command":"drop_oracle_user","code":"DBA_DROP_FAILED","oracle_code":"ORA-01940"}',
        },
      ],
    });
    render(<DbaUsersPage />);

    await user.click(
      await screen.findByRole("button", { name: "Excluir usuário ADMIN" }),
    );
    await user.click(screen.getByRole("button", { name: "Excluir" }));

    const progressDialog = await screen.findByRole("dialog", {
      name: "Exclusão de usuário",
    });
    expect(await within(progressDialog).findByText("Falhou")).toBeInTheDocument();
    const errorMessage = within(progressDialog).getByText(
      "Não foi possível excluir o usuário Oracle. Consulte os logs locais.",
    );
    const logButton = within(progressDialog).getByRole("button", {
      name: "Visualizar log",
    });
    expect(errorMessage.parentElement).toContainElement(logButton);

    await user.click(logButton);

    expect(
      await screen.findByRole("dialog", { name: "Logs locais" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByLabelText(
        "Conteúdo do log new-siac-db-manager.log.2026-12-16",
      ),
    ).toHaveTextContent("ORA-01940");
  });
});
