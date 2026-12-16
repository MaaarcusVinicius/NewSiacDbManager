import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLocalLogs } from "@/infrastructure/tauri/commands";
import type { LocalLogsSnapshot } from "@/infrastructure/tauri/commands";
import { LocalLogsDialog } from "./LocalLogsDialog";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getLocalLogs: vi.fn(),
}));

const snapshot: LocalLogsSnapshot = {
  files: [
    {
      name: "new-siac-db-manager.log.2026-12-16",
      modifiedAtUnixMs: 1797444433000,
      sizeBytes: 2048,
      truncated: true,
      content:
        '{"code":"DBA_DROP_FAILED","oracle_code":"ORA-01940","oracle_message":"ORA-01940: cannot drop a user that is currently connected"}',
    },
    {
      name: "dba-audit.jsonl",
      modifiedAtUnixMs: 1797444300000,
      sizeBytes: 512,
      truncated: false,
      content: '{"action":"drop_user","outcome":"drop-failed"}',
    },
  ],
};

function renderDialog(onClose = vi.fn()) {
  return { ...render(<LocalLogsDialog onClose={onClose} />), onClose };
}

describe("LocalLogsDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
  });

  it("shows the loading state before the logs arrive", () => {
    vi.mocked(getLocalLogs).mockImplementation(
      () => new Promise<LocalLogsSnapshot>(() => undefined),
    );

    renderDialog();

    expect(
      screen.getByRole("dialog", { name: "Logs locais" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Carregando logs locais…",
    );
  });

  it("loads the files and switches the displayed log", async () => {
    const user = userEvent.setup();
    vi.mocked(getLocalLogs).mockResolvedValue(snapshot);

    renderDialog();

    const appLogButton = await screen.findByRole("button", {
      name: "new-siac-db-manager.log.2026-12-16",
    });
    expect(appLogButton).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByLabelText(
        "Conteúdo do log new-siac-db-manager.log.2026-12-16",
      ),
    ).toHaveTextContent("ORA-01940");
    expect(
      screen.getByText("Trecho final do arquivo (limitado)"),
    ).toBeInTheDocument();

    const auditButton = screen.getByRole("button", { name: "dba-audit.jsonl" });
    await user.click(auditButton);

    expect(auditButton).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByLabelText("Conteúdo do log dba-audit.jsonl"),
    ).toHaveTextContent("drop-failed");
    expect(
      screen.queryByText("Trecho final do arquivo (limitado)"),
    ).not.toBeInTheDocument();
  });

  it("copies the selected log, refreshes and closes", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(getLocalLogs).mockResolvedValue(snapshot);
    const { onClose } = renderDialog();

    await screen.findByLabelText(
      "Conteúdo do log new-siac-db-manager.log.2026-12-16",
    );
    const dialog = screen.getByRole("dialog", { name: "Logs locais" });

    await user.click(
      within(dialog).getByRole("button", { name: "Copiar log" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText).toHaveBeenCalledWith(snapshot.files[0]?.content);
    expect(
      await within(dialog).findByRole("button", { name: "Copiado" }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(getLocalLogs).toHaveBeenCalledTimes(2));

    await user.click(within(dialog).getByRole("button", { name: "Fechar" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows an empty state when no local log exists", async () => {
    vi.mocked(getLocalLogs).mockResolvedValue({ files: [] });

    renderDialog();

    expect(
      await screen.findByText("Nenhum log local encontrado."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copiar log" }),
    ).toBeDisabled();
  });

  it("shows a read error and retries", async () => {
    const user = userEvent.setup();
    vi.mocked(getLocalLogs)
      .mockRejectedValueOnce({ code: "LOCAL_LOGS_READ_FAILED" })
      .mockResolvedValueOnce(snapshot);

    renderDialog();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível ler os logs locais.",
    );

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(
      await screen.findByLabelText(
        "Conteúdo do log new-siac-db-manager.log.2026-12-16",
      ),
    ).toHaveTextContent("ORA-01940");
    expect(getLocalLogs).toHaveBeenCalledTimes(2);
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    vi.mocked(getLocalLogs).mockResolvedValue(snapshot);
    const { onClose } = renderDialog();

    await screen.findByLabelText(
      "Conteúdo do log new-siac-db-manager.log.2026-12-16",
    );
    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledOnce();
  });
});
