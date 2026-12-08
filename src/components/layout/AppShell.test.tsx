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
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { AppShell } from "./AppShell";

const {
  destroyWindowMock,
  isTauriMock,
  onCloseRequestedMock,
  openUrlMock,
} = vi.hoisted(() => ({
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
    useBackendActivityStore.setState({ pendingCount: 0 });
    openUrlMock.mockReset().mockResolvedValue(undefined);
    destroyWindowMock.mockReset().mockResolvedValue(undefined);
    isTauriMock.mockReset().mockReturnValue(false);
    onCloseRequestedMock.mockReset().mockImplementation(async () => vi.fn());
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

  it("renders DBA Oracle as a submenu under Conexão Oracle", () => {
    render(
      <AppShell activeView="oracle-dba" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const parent = screen.getByRole("button", { name: "Conexão Oracle" });
    const submenu = screen.getByRole("button", { name: "DBA Oracle" });

    expect(parent.compareDocumentPosition(submenu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(submenu).toHaveAttribute("aria-current", "page");
    expect(submenu.className).toContain("pl-");
  });

  it("renders Informações Oracle beside DBA Oracle under Conexão Oracle", () => {
    render(
      <AppShell activeView="oracle-info" onNavigate={vi.fn()}>
        <div />
      </AppShell>,
    );

    const parent = screen.getByRole("button", { name: "Conexão Oracle" });
    const dba = screen.getByRole("button", { name: "DBA Oracle" });
    const info = screen.getByRole("button", { name: "Informações Oracle" });

    expect(parent.compareDocumentPosition(dba) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dba.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(info).toHaveAttribute("aria-current", "page");
    expect(info.className).toContain("pl-");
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
