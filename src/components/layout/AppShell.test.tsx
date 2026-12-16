import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { AppShell } from "./AppShell";

const {
  backupCancelAllMock,
  backupHasActiveMock,
  backupListJobsMock,
  destroyWindowMock,
  isTauriMock,
  onCloseRequestedMock,
  openUrlMock,
} = vi.hoisted(() => ({
  backupCancelAllMock: vi.fn(async () => true),
  backupHasActiveMock: vi.fn(async () => false),
  backupListJobsMock: vi.fn(async (): Promise<unknown[]> => []),
  destroyWindowMock: vi.fn(async () => undefined),
  isTauriMock: vi.fn(() => false),
  onCloseRequestedMock: vi.fn(
    async (handler: (event: { preventDefault: () => void }) => void) => {
      void handler;
      return vi.fn();
    },
  ),
  openUrlMock: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: openUrlMock }));
vi.mock("@/infrastructure/tauri/commands", () => ({
  cancelAllBackupRestoreJobs: backupCancelAllMock,
  hasActiveBackupRestoreJobs: backupHasActiveMock,
  listBackupRestoreJobs: backupListJobsMock,
  getAgendaPasswordStatus: vi.fn(async () => ({
    defined: false,
    unlocked: true,
    recoveryEmail: null,
  })),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: isTauriMock }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    destroy: destroyWindowMock,
    onCloseRequested: onCloseRequestedMock,
  }),
}));

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

afterAll(() => {
  delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal;
  delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).close;
});

function backupJobFixture(
  jobId: string,
  state: string,
  mode: string,
) {
  return {
    jobId,
    operation: "export",
    mode,
    schema: "SIAC",
    targetLabel: "*",
    connection: {
      generation: 1,
      username: "SIAC",
      serverIp: "127.0.0.1",
      service: "ORCL",
      port: 1521,
    },
    state,
    sequence: 1,
    stage: state,
    safeOutput: null,
    diagnostic: null,
    startedAtUnixMs: 1,
    finishedAtUnixMs: null,
  };
}

async function requestWindowClose() {
  await waitFor(() => expect(onCloseRequestedMock).toHaveBeenCalledOnce());

  const handler = onCloseRequestedMock.mock.calls[0]?.[0];
  if (!handler) {
    throw new Error("Close-request handler was not registered");
  }

  const event = { preventDefault: vi.fn() };
  act(() => handler(event));
  await screen.findByRole(
    "alertdialog",
    { name: "Fechar sistema" },
    { timeout: 5000 },
  );
  return event;
}

describe("AppShell", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAgendaAccessStore.setState({ defined: null, unlocked: false });
    useBackendActivityStore.setState({ pendingCount: 0 });
    openUrlMock.mockReset().mockResolvedValue(undefined);
    destroyWindowMock.mockReset().mockResolvedValue(undefined);
    isTauriMock.mockReset().mockReturnValue(false);
    onCloseRequestedMock.mockReset().mockImplementation(async () => vi.fn());
    backupCancelAllMock.mockReset().mockResolvedValue(true);
    backupHasActiveMock.mockReset().mockResolvedValue(false);
    backupListJobsMock.mockReset().mockResolvedValue([]);
  });

  it("locks the application shell while a backend command is pending", () => {
    const finishCommand = useBackendActivityStore.getState().beginCommand();
    const { container } = render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );
    const shell = container.firstElementChild;

    expect(shell).toHaveAttribute("aria-busy", "true");
    expect(shell).toHaveAttribute("inert");

    act(finishCommand);

    expect(shell).toHaveAttribute("aria-busy", "false");
    expect(shell).not.toHaveAttribute("inert");
  });

  it("shows the lock beside Agenda only when a password is defined", async () => {
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    // Sem senha definida (mock responde defined=false), nenhum cadeado.
    await waitFor(() =>
      expect(useAgendaAccessStore.getState().defined).toBe(false),
    );
    expect(
      screen.queryByRole("img", { name: "Agenda protegida por senha" }),
    ).not.toBeInTheDocument();

    act(() => {
      useAgendaAccessStore.setState({ defined: true, unlocked: true });
    });

    expect(
      screen.getByRole("img", { name: "Agenda protegida por senha" }),
    ).toBeInTheDocument();
  });

  it("renders top-level sidebar items in the defined sequence", () => {
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const expectedOrder = [
      "Visão geral",
      "Empresas",
      "Movimento",
      "Conexão Oracle",
      "Backup e Restauração",
      "Agenda",
      "Aparência",
      "Diagnóstico técnico",
    ];
    const buttons = expectedOrder.map((label) =>
      screen.getByRole("button", { name: label }),
    );

    for (let index = 1; index < buttons.length; index += 1) {
      const previous = buttons[index - 1];
      const current = buttons[index];
      if (!previous || !current) {
        throw new Error("Top-level sidebar button was not rendered");
      }
      expect(
        previous.compareDocumentPosition(current) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("renders Usuários Oracle as a submenu under Conexão Oracle", () => {
    render(
      <AppShell activeView="oracle-dba" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const parent = screen.getByRole("button", { name: "Conexão Oracle" });
    const submenu = screen.getByRole("button", { name: "Usuários Oracle" });

    expect(parent.compareDocumentPosition(submenu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(submenu).toHaveAttribute("aria-current", "page");
    expect(submenu.className).toContain("pl-");
  });

  it("applies the translucent sidebar background and hover light to navigation items", () => {
    const { container } = render(
      <AppShell activeView="oracle-dba" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const sidebar = container.querySelector("aside");
    expect(sidebar).toBeInTheDocument();
    expect(sidebar).toHaveClass("app-sidebar");
    expect(sidebar).not.toHaveClass("bg-sidebar");

    expect(screen.getByRole("button", { name: "Conexão Oracle" })).toHaveClass(
      "sidebar-nav-item",
      // Sem isto, o `dark:hover:bg-muted/50` do ghost vencia o fundo no
      // escuro e o texto sumia em temas de acento claro (Catppuccin).
      "dark:hover:bg-sidebar-accent",
    );
    expect(screen.getByRole("button", { name: "Usuários Oracle" })).toHaveClass(
      "sidebar-nav-item",
    );
  });

  it("renders Informações Oracle beside Usuários Oracle under Conexão Oracle", () => {
    render(
      <AppShell activeView="oracle-info" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const parent = screen.getByRole("button", { name: "Conexão Oracle" });
    const dba = screen.getByRole("button", { name: "Usuários Oracle" });
    const info = screen.getByRole("button", { name: "Informações Oracle" });

    expect(parent.compareDocumentPosition(dba) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dba.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(info).toHaveAttribute("aria-current", "page");
    expect(info.className).toContain("pl-");
  });

  it("retracts to icons only and expands again from the sidebar toggle", async () => {
    const user = userEvent.setup();
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Navegação do aplicativo",
    });
    expect(sidebar).toHaveAttribute("data-sidebar-state", "expanded");
    expect(within(sidebar).getByText("Visão geral")).toBeInTheDocument();

    const brandLogo = within(sidebar).getByRole("img", {
      name: "SiAC Sistemas",
    });
    expect(brandLogo).toHaveClass("size-10");
    expect(brandLogo).toHaveClass("rounded-[var(--radius-control)]");
    expect(brandLogo.parentElement).toHaveClass("h-[76px]");
    expect(brandLogo.getAttribute("src")).toContain("logo-siac");

    const retractToggle = screen.getByRole("button", {
      name: "Retrair sidebar",
    });
    // Toggle fica no topo, como ícone pequeno, sem texto visível.
    expect(retractToggle).toHaveClass("size-8");
    expect(retractToggle).not.toHaveTextContent("Retrair sidebar");
    expect(retractToggle.parentElement).toHaveClass("h-[76px]");

    await user.click(retractToggle);

    expect(sidebar).toHaveAttribute("data-sidebar-state", "collapsed");
    expect(sidebar).toHaveClass("md:w-[76px]");
    expect(
      within(sidebar).queryByText("Visão geral"),
    ).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("SIAC / DB")).not.toBeInTheDocument();
    expect(
      within(sidebar).getByRole("img", { name: "SiAC Sistemas" }),
    ).toHaveClass("size-10");
    expect(
      within(sidebar).queryByText("NewSiacDbManager"),
    ).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem("new-siac-db-manager.sidebar-collapsed"),
    ).toBe("true");

    const overviewButton = screen.getByRole("button", {
      name: "Visão geral",
    });
    expect(overviewButton).toHaveAttribute("title", "Visão geral");
    expect(overviewButton).toHaveAttribute("aria-label", "Visão geral");

    const expandToggle = screen.getByRole("button", {
      name: "Expandir sidebar",
    });
    expect(expandToggle).toHaveClass("size-8");
    expect(expandToggle).not.toHaveTextContent("Expandir sidebar");
    expect(expandToggle.parentElement).toHaveClass("h-[76px]");

    await user.click(expandToggle);

    expect(sidebar).toHaveAttribute("data-sidebar-state", "expanded");
    expect(sidebar).toHaveClass("md:w-[252px]");
    expect(within(sidebar).getByText("Visão geral")).toBeInTheDocument();
    expect(
      window.localStorage.getItem("new-siac-db-manager.sidebar-collapsed"),
    ).toBe("false");
  });

  it("starts sidebar groups collapsed and expands them from the group chevron", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(
      <AppShell activeView="overview" onNavigate={onNavigate}>
        <div />
      </AppShell>,
    );

    expect(
      screen.queryByRole("button", { name: "Usuários Oracle" }),
    ).not.toBeInTheDocument();

    const expandToggle = screen.getByRole("button", {
      name: "Expandir Conexão Oracle",
    });
    expect(expandToggle).toHaveAttribute("aria-expanded", "false");
    expect(expandToggle).toHaveAttribute(
      "aria-controls",
      "sidebar-group-oracle",
    );

    await user.click(expandToggle);

    expect(onNavigate).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Usuários Oracle" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Recolher Conexão Oracle" }),
    ).toHaveAttribute("aria-expanded", "true");

    await user.click(
      screen.getByRole("button", { name: "Recolher Conexão Oracle" }),
    );

    expect(
      screen.queryByRole("button", { name: "Usuários Oracle" }),
    ).not.toBeInTheDocument();
  });

  it("expands the sidebar and group when a parent icon is clicked while retracted", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(
      <AppShell activeView="overview" onNavigate={onNavigate}>
        <div />
      </AppShell>,
    );

    await user.click(
      screen.getByRole("button", { name: "Retrair sidebar" }),
    );
    expect(
      screen.queryByRole("button", { name: "Usuários Oracle" }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Conexão Oracle" }),
    );

    expect(onNavigate).not.toHaveBeenCalled();
    expect(
      screen.getByRole("complementary", {
        name: "Navegação do aplicativo",
      }),
    ).toHaveAttribute("data-sidebar-state", "expanded");
    expect(
      screen.getByRole("button", { name: "Usuários Oracle" }),
    ).toBeInTheDocument();
  });

  it("renders official social icons and opens SIAC links externally", async () => {
    const user = userEvent.setup();
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const footerNav = screen.getByRole("navigation", {
      name: "Site e redes sociais da SIAC Sistemas",
    });
    const links = [
      {
        name: "Site SIAC Sistemas",
        href: "https://www.siacsistemas.com.br/",
        icon: null,
      },
      {
        name: "Instagram SIAC Sistemas",
        href: "https://www.instagram.com/siacsistemas/",
        icon: "instagram",
      },
      {
        name: "LinkedIn Grupo SIAC",
        href: "https://www.linkedin.com/company/grupo-siac/",
        icon: "linkedin-in",
      },
      {
        name: "Facebook SIAC Sistemas",
        href: "https://www.facebook.com/siacsistemas",
        icon: "facebook-f",
      },
    ];

    for (const link of links) {
      const element = within(footerNav).getByRole("link", { name: link.name });
      expect(element).toHaveAttribute("href", link.href);
      expect(element).toHaveAttribute("target", "_blank");
      expect(element).toHaveAttribute("rel", "noopener noreferrer");
      expect(element).toHaveClass("footer-social-link");
      const icon = element.querySelector("svg");
      expect(icon).toBeInTheDocument();
      if (link.icon) {
        expect(icon).toHaveAttribute("data-icon", link.icon);
      }
    }

    await user.click(
      within(footerNav).getByRole("link", { name: "Instagram SIAC Sistemas" }),
    );
    expect(openUrlMock).toHaveBeenCalledWith(
      "https://www.instagram.com/siacsistemas/",
    );
  });

  it("intercepts a native window close and asks for confirmation", async () => {
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const closeEvent = await requestWindowClose();

    expect(closeEvent.preventDefault).toHaveBeenCalledOnce();
    const exitDialog = await screen.findByRole("alertdialog", {
      name: "Fechar sistema",
    });
    expect(exitDialog).toBeInTheDocument();
    const warningIcon = exitDialog.querySelector("svg");
    expect(warningIcon).toHaveClass("text-primary-foreground");
    expect(warningIcon?.parentElement).toHaveClass(
      "bg-primary",
      "ring-1",
      "ring-primary/30",
    );
    expect(
      screen.getByText("A função para fechar o sistema foi acionada."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Deseja realmente sair do sistema?"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sim (Enter)" }),
    ).toHaveFocus();
    expect(destroyWindowMock).not.toHaveBeenCalled();
  });

  it("keeps the app open when the exit dialog is cancelled", async () => {
    const user = userEvent.setup();
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(screen.getByRole("button", { name: "Não (Esc)" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(destroyWindowMock).not.toHaveBeenCalled();
  });

  it("closes the window only after confirming the exit dialog", async () => {
    const user = userEvent.setup();
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(screen.getByRole("button", { name: "Sim (Enter)" }));

    expect(destroyWindowMock).toHaveBeenCalledOnce();
  });

  it("confirms exit with Enter on the initially focused affirmative button", async () => {
    const user = userEvent.setup();
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    expect(screen.getByRole("button", { name: "Sim (Enter)" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(destroyWindowMock).toHaveBeenCalledOnce();
  });

  it("cancels the exit dialog with Escape", async () => {
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    const dialog = screen.getByRole("alertdialog", { name: "Fechar sistema" });
    expect(dialog.tagName).toBe("DIALOG");
    const cancelEvent = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(destroyWindowMock).not.toHaveBeenCalled();
  });

  it("reports a safe error if the confirmed exit fails", async () => {
    const user = userEvent.setup();
    isTauriMock.mockReturnValue(true);
    destroyWindowMock.mockRejectedValueOnce(new Error("private IPC details"));
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(screen.getByRole("button", { name: "Sim (Enter)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível fechar o sistema. Tente novamente.",
    );
    expect(screen.getByRole("alertdialog", { name: "Fechar sistema" })).toBeInTheDocument();
    expect(screen.queryByText("private IPC details")).not.toBeInTheDocument();
  });

  it("lists active backup jobs and offers cancellation-aware confirmation on close", async () => {
    backupListJobsMock.mockResolvedValue([
      backupJobFixture("backup-restore-7", "running", "classic"),
    ]);
    const user = userEvent.setup();
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();

    expect(
      await screen.findByText(/1 job\(s\) ativo\(s\)/),
    ).toBeInTheDocument();
    expect(screen.getByText(/backup-restore-7/)).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Sim, cancelar e fechar" }),
    ).toBeInTheDocument();
    expect(destroyWindowMock).not.toHaveBeenCalled();
    void user;
  });

  it("waits for active jobs to reach a final state before closing", async () => {
    const user = userEvent.setup();
    backupListJobsMock
      .mockResolvedValueOnce([
        backupJobFixture("backup-restore-1", "running", "classic"),
      ])
      .mockResolvedValueOnce([
        backupJobFixture("backup-restore-1", "running", "classic"),
      ])
      .mockResolvedValueOnce([
        backupJobFixture(
          "backup-restore-1",
          "cancellation_requested",
          "classic",
        ),
      ])
      .mockResolvedValue([]);
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(
      await screen.findByRole("button", { name: "Sim, cancelar e fechar" }),
    );

    await waitFor(() => expect(destroyWindowMock).toHaveBeenCalledOnce(), {
      timeout: 5000,
    });
    expect(backupCancelAllMock).toHaveBeenCalled();
  });

  it("offers explicit force close only for an unconfirmed Data Pump job", async () => {
    const user = userEvent.setup();
    backupListJobsMock.mockResolvedValue([
      backupJobFixture("backup-restore-9", "outcome_unconfirmed", "data_pump"),
    ]);
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(
      await screen.findByRole("button", { name: "Sim, cancelar e fechar" }),
    );

    expect(
      await screen.findByRole("button", { name: "Fechar mesmo assim" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/backup-restore-9/)).toBeInTheDocument();
    expect(destroyWindowMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Fechar mesmo assim" }));

    await waitFor(() => expect(destroyWindowMock).toHaveBeenCalledOnce(), {
      timeout: 5000,
    });
  });

  it("does not close when backup job status cannot be verified", async () => {
    const user = userEvent.setup();
    backupListJobsMock.mockRejectedValue(new Error("ipc down"));
    isTauriMock.mockReturnValue(true);
    render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await requestWindowClose();
    await user.click(screen.getByRole("button", { name: "Sim (Enter)" }));

    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent(
      "Não foi possível verificar os jobs de backup/restauração. O sistema não será fechado.",
    );
    expect(destroyWindowMock).not.toHaveBeenCalled();
  });

  it("unregisters the native close handler when the shell unmounts", async () => {
    const unlisten = vi.fn();
    isTauriMock.mockReturnValue(true);
    onCloseRequestedMock.mockImplementation(async () => unlisten);
    const { unmount } = render(
      <AppShell activeView="overview" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    await waitFor(() => expect(onCloseRequestedMock).toHaveBeenCalledOnce());
    unmount();

    expect(unlisten).toHaveBeenCalledOnce();
  });
});
