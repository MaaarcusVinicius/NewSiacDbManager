import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetBackupRestoreStoreForTests,
  useBackupRestoreStore,
} from "@/stores/backup-restore-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { jobCanBeCancelled, jobCanBeDismissed, jobOccupiesSlot } from "./job-state";
import { BackupRestorePage } from "./BackupRestorePage";

const commandsMock = vi.hoisted(() => ({
  listSchemas: vi.fn(async () => ["SIAC"]),
  listDirectories: vi.fn(async () => []),
  getCapabilities: vi.fn(async () => ({
    tools: [
      { name: "exp.exe", available: true, path: "C:/oracle/exp.exe" },
      { name: "imp.exe", available: true, path: "C:/oracle/imp.exe" },
      { name: "expdp.exe", available: true, path: "C:/oracle/expdp.exe" },
      { name: "impdp.exe", available: true, path: "C:/oracle/impdp.exe" },
    ],
  })),
  listJobs: vi.fn(async () => []),
  listTables: vi.fn(async (): Promise<unknown[]> => []),
  startJob: vi.fn(),
  cancelJob: vi.fn(),
  dismissJob: vi.fn(async () => undefined),
  preview: vi.fn(async () => String.raw`C:\oracle\bin\exp.exe USERID=SIAC@//192.168.0.10:1521/ORCL`),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
  save: vi.fn(),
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

vi.mock("@/infrastructure/tauri/commands", () => ({
  listBackupRestoreSchemas: commandsMock.listSchemas,
  listBackupRestoreDirectories: commandsMock.listDirectories,
  getBackupRestoreCapabilities: commandsMock.getCapabilities,
  listBackupRestoreJobs: commandsMock.listJobs,
  listBackupRestoreTables: commandsMock.listTables,
  startBackupRestoreJob: commandsMock.startJob,
  cancelBackupRestoreJob: commandsMock.cancelJob,
  dismissBackupRestoreJob: commandsMock.dismissJob,
  previewBackupRestoreCommand: commandsMock.preview,
}));

const connection = {
  serverVersion: "19.3.0.0.0",
  username: "SIAC",
  schema: "SIAC",
  serverIp: "192.168.0.10",
  port: 1521,
  service: "ORCL",
  connectionGeneration: 7,
};

const snapshot = {
  jobId: "br-1",
  operation: "import" as const,
  mode: "classic" as const,
  schema: "SIAC",
  targetLabel: "*",
  connection: {
    generation: 7,
    username: "SIAC",
    serverIp: "192.168.0.10",
    service: "ORCL",
    port: 1521,
  },
  state: "running" as const,
  sequence: 1,
  stage: "running",
  safeOutput: null,
  diagnostic: null,
  startedAtUnixMs: 100,
  finishedAtUnixMs: null,
};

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

function connectOracle() {
  useOracleSessionStore.setState({ connection });
}

describe("job slot semantics", () => {
  it("outcome_unconfirmed keeps occupying a slot like the backend registry", () => {
    expect(jobOccupiesSlot("outcome_unconfirmed")).toBe(true);
    expect(jobOccupiesSlot("starting")).toBe(true);
    expect(jobOccupiesSlot("running")).toBe(true);
    expect(jobOccupiesSlot("cancellation_requested")).toBe(true);
  });

  it("confirmed terminal states free the slot", () => {
    expect(jobOccupiesSlot("success")).toBe(false);
    expect(jobOccupiesSlot("completed_with_warnings")).toBe(false);
    expect(jobOccupiesSlot("failed")).toBe(false);
    expect(jobOccupiesSlot("cancelled_confirmed")).toBe(false);
  });

  it("does not expose close action for jobs that are still active/unconfirmed", () => {
    expect(jobCanBeDismissed("starting")).toBe(false);
    expect(jobCanBeDismissed("running")).toBe(false);
    expect(jobCanBeDismissed("cancellation_requested")).toBe(false);
    expect(jobCanBeDismissed("outcome_unconfirmed")).toBe(false);
    expect(jobCanBeDismissed("success")).toBe(true);
    expect(jobCanBeDismissed("completed_with_warnings")).toBe(true);
    expect(jobCanBeDismissed("failed")).toBe(true);
    expect(jobCanBeDismissed("cancelled_confirmed")).toBe(true);
  });

  it("an unconfirmed job whose process already ended cannot be cancelled again", () => {
    expect(jobCanBeCancelled("outcome_unconfirmed")).toBe(false);
    expect(jobCanBeCancelled("running")).toBe(true);
    expect(jobCanBeCancelled("starting")).toBe(true);
    expect(jobCanBeCancelled("success")).toBe(false);
  });
});

describe("BackupRestorePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBackupRestoreStoreForTests();
    useOracleSessionStore.setState({
      connection: null,
      connectionRevision: 0,
      products: [],
      productsLoaded: false,
    });
    commandsMock.listSchemas.mockResolvedValue(["SIAC"]);
    commandsMock.listDirectories.mockResolvedValue([]);
    commandsMock.listJobs.mockResolvedValue([]);
    commandsMock.dismissJob.mockResolvedValue(undefined);
    commandsMock.listTables.mockResolvedValue([]);
    commandsMock.preview.mockResolvedValue(
      String.raw`C:\oracle\bin\exp.exe USERID=SIAC@//192.168.0.10:1521/ORCL`,
    );
    commandsMock.getCapabilities.mockResolvedValue({
      tools: [
        { name: "exp.exe", available: true, path: "C:/oracle/exp.exe" },
        { name: "imp.exe", available: true, path: "C:/oracle/imp.exe" },
        { name: "expdp.exe", available: true, path: "C:/oracle/expdp.exe" },
        { name: "impdp.exe", available: true, path: "C:/oracle/impdp.exe" },
      ],
    });
  });

  it("shows the connection-required guidance when disconnected", () => {
    render(<BackupRestorePage />);
    expect(screen.getByText(/Conexão necessária/)).toBeInTheDocument();
    expect(screen.getByText("Sem conexão Oracle")).toBeInTheDocument();
  });

  it("shows the active session schema in the connection badge", () => {
    connectOracle();
    render(<BackupRestorePage />);
    const statusText = screen.getByText(
      "Conectado: SIAC@192.168.0.10/ORCL · Schema SIAC",
    );
    expect(statusText).toBeInTheDocument();
    expect(statusText.parentElement).toHaveClass(
      "h-auto",
      "max-w-full",
      "whitespace-normal",
    );
  });

  it("keeps detected utilities collapsed by default until expanded", async () => {
    const user = userEvent.setup();
    render(<BackupRestorePage />);
    expect(await screen.findByText("4 de 4 disponíveis")).toBeInTheDocument();
    const toggle = screen.getByRole("button", {
      name: "Utilitários detectados",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("exp.exe")).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("exp.exe")).toBeInTheDocument();
  });

  it("classic import hides REPLACE and warns about IGNORE, Data Pump shows REPLACE", async () => {
    const user = userEvent.setup();
    connectOracle();
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    expect(screen.queryByText(/Permitir substituir/)).not.toBeInTheDocument();
    expect(screen.getByText(/IGNORE=YES/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Modo"), "data_pump");

    expect(screen.getByText(/Permitir substituir/)).toBeInTheDocument();
  });

  it("conflict dialog retries with forceOverlap after explicit confirmation", async () => {
    const user = userEvent.setup();
    connectOracle();
    commandsMock.startJob
      .mockRejectedValueOnce({
        code: "BACKUP_RESTORE_IMPORT_CONFLICT",
        detail: "backup-restore-3",
      })
      .mockResolvedValueOnce({ jobId: "br-1", snapshot });
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    await user.click(screen.getByRole("button", { name: /Restaurar/ }));
    const sourceSchemaInput = screen.getByLabelText("Schema origem (dump)");
    await waitFor(() => expect(sourceSchemaInput).toBeEnabled());
    fireEvent.change(sourceSchemaInput, { target: { value: "OLD_SIAC" } });
    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`),
      { target: { value: String.raw`C:\backups\schema.dmp` } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema_import.log`),
      { target: { value: String.raw`C:\backups\schema_import.log` } },
    );
    const passwordInput = document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );
    expect(passwordInput).not.toBeNull();
    fireEvent.change(passwordInput!, { target: { value: "secret" } });

    await user.click(
      screen.getByRole("button", { name: /Iniciar restauração/ }),
    );

    expect(
      await screen.findByText(/O seguinte comando será executado/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    expect(
      await screen.findByText(/Sobreposição com importação ativa/),
    ).toBeInTheDocument();
    expect(screen.getByText(/backup-restore-3/)).toBeInTheDocument();
    expect(commandsMock.startJob.mock.calls[0]?.[0]?.forceOverlap).toBe(false);
    // Typed lowercase "secret" must be uppercased by the password field.
    expect(commandsMock.startJob.mock.calls[0]?.[0]?.password).toBe("SECRET");

    await user.click(
      screen.getByRole("button", { name: /Iniciar mesmo assim/ }),
    );

    await waitFor(() => {
      expect(
        screen.queryByText(/Sobreposição com importação ativa/),
      ).not.toBeInTheDocument();
    });
    expect(commandsMock.startJob.mock.calls[1]?.[0]?.forceOverlap).toBe(true);
  });

  it("keeps the restore source schema empty by default and opens/filters the current list while typing", async () => {
    const user = userEvent.setup();
    connectOracle();
    commandsMock.listSchemas.mockResolvedValue(["SIAC", "OLD_SIAC", "CLIENTES"]);
    render(<BackupRestorePage />);
    await screen.findByText("4 de 4 disponíveis");
    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    const sourceInput = screen.getByLabelText(
      "Schema origem (dump)",
    ) as HTMLInputElement;
    await waitFor(() => expect(sourceInput).toBeEnabled());
    expect(sourceInput).toHaveValue("");
    expect(
      screen.queryByRole("listbox", { name: "Schemas disponíveis" }),
    ).not.toBeInTheDocument();

    await user.click(sourceInput);
    const listbox = screen.getByRole("listbox", {
      name: "Schemas disponíveis",
    });
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["SIAC", "OLD_SIAC", "CLIENTES"]);

    await user.type(sourceInput, "old");
    expect(sourceInput).toHaveValue("OLD");
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["OLD_SIAC"]);

    await user.click(within(listbox).getByRole("option", { name: "OLD_SIAC" }));
    expect(sourceInput).toHaveValue("OLD_SIAC");
    expect(
      screen.queryByRole("listbox", { name: "Schemas disponíveis" }),
    ).not.toBeInTheDocument();
  });

  it("accepts a typed source schema absent from the list in uppercase and sends it to the import request", async () => {
    const user = userEvent.setup();
    connectOracle();
    render(<BackupRestorePage />);
    await screen.findByText("4 de 4 disponíveis");
    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    const sourceInput = screen.getByLabelText(
      "Schema origem (dump)",
    ) as HTMLInputElement;
    await waitFor(() => expect(sourceInput).toBeEnabled());

    await user.type(sourceInput, "dump_cliente");
    expect(sourceInput).toHaveValue("DUMP_CLIENTE");
    expect(
      screen.getByText("Nenhum schema na lista. O valor digitado será usado."),
    ).toBeInTheDocument();

    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`),
      { target: { value: String.raw`C:\backups\dump_cliente.dmp` } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema_import.log`),
      { target: { value: String.raw`C:\backups\dump_cliente.log` } },
    );
    const passwordInput = document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );
    expect(passwordInput).not.toBeNull();
    fireEvent.change(passwordInput!, { target: { value: "secret" } });

    await user.click(
      screen.getByRole("button", { name: /Iniciar restauração/ }),
    );

    await waitFor(() => expect(commandsMock.preview).toHaveBeenCalled());
    const previewRequest = (
      commandsMock.preview.mock.calls as unknown as Array<
        [{ request: { sourceSchema: string } }]
      >
    )[0]![0];
    expect(previewRequest.request.sourceSchema).toBe("DUMP_CLIENTE");
  });

  it("requires a source schema before restoring", async () => {
    const user = userEvent.setup();
    connectOracle();
    render(<BackupRestorePage />);
    await screen.findByText("4 de 4 disponíveis");
    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    const sourceInput = screen.getByLabelText("Schema origem (dump)");
    await waitFor(() => expect(sourceInput).toBeEnabled());
    expect(sourceInput).toHaveValue("");

    await user.click(
      screen.getByRole("button", { name: /Iniciar restauração/ }),
    );

    expect(
      await screen.findByText("Informe schema de origem e destino."),
    ).toBeInTheDocument();
    expect(commandsMock.preview).not.toHaveBeenCalled();
  });

  it("advanced export: flag selection with shift range, options and single compression format reach the preview request", async () => {
    const user = userEvent.setup();
    connectOracle();
    commandsMock.listTables.mockResolvedValue([
      "CLIENTES",
      "EMPRESAS",
      "PEDIDOS",
    ]);
    render(<BackupRestorePage />);
    await user.click(
      screen.getByRole("button", { name: "Utilitários detectados" }),
    );
    await screen.findByText("exp.exe");

    await user.click(screen.getByRole("button", { name: /Avançado Export/ }));
    await screen.findByText("EMPRESAS");

    await user.click(screen.getByText("CLIENTES"));
    expect(screen.getByText(/1 selecionada\(s\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("PEDIDOS"), { shiftKey: true });
    expect(screen.getByText(/3 selecionada\(s\)/)).toBeInTheDocument();

    await user.click(screen.getByText("EMPRESAS"));
    expect(screen.getByText(/2 selecionada\(s\)/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("Indexes"));
    await user.selectOptions(screen.getByLabelText(/Statistics/), "compute");

    const zipButton = screen.getByRole("button", { name: ".ZIP" });
    expect(
      screen.queryByRole("button", { name: ".RAR" }),
    ).not.toBeInTheDocument();
    await user.click(zipButton);
    expect(zipButton).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`),
      { target: { value: String.raw`C:\backups\schema.dmp` } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(String.raw`C:\backups\schema.log`),
      { target: { value: String.raw`C:\backups\schema.log` } },
    );
    const passwordInput = document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );
    fireEvent.change(passwordInput!, { target: { value: "secret" } });

    await user.click(
      screen.getByRole("button", { name: /Iniciar exportação/ }),
    );

    await waitFor(() => expect(commandsMock.preview).toHaveBeenCalled());
    const previewRequest = (
      commandsMock.preview.mock.calls as unknown as Array<
        [
          {
            request: {
              filter: unknown;
              exportOptions: unknown;
              compression: unknown;
            };
          },
        ]
      >
    )[0]![0];
    expect(previewRequest.request.filter).toEqual({
      kind: "tables",
      tables: ["CLIENTES", "PEDIDOS"],
    });
    expect(previewRequest.request.exportOptions).toMatchObject({
      constraints: true,
      grants: true,
      indexes: false,
      triggers: true,
      statistics: "compute",
    });
    expect(previewRequest.request.compression).toBe("zip");
  });

  it("select-all toggles to deselect-all and the table list can be resized", async () => {
    const user = userEvent.setup();
    connectOracle();
    commandsMock.listTables.mockResolvedValue([
      "CLIENTES",
      "EMPRESAS",
      "PEDIDOS",
    ]);
    render(<BackupRestorePage />);
    await user.click(
      screen.getByRole("button", { name: "Utilitários detectados" }),
    );
    await screen.findByText("exp.exe");

    await user.click(screen.getByRole("button", { name: /Avançado Export/ }));
    await screen.findByText("EMPRESAS");

    await user.click(screen.getByRole("button", { name: "Selecionar todas" }));
    expect(screen.getByText(/3 selecionada\(s\)/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Desmarcar todas" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Desmarcar todas" }));
    expect(screen.getByText(/0 selecionada\(s\)/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Selecionar todas" }),
    ).toBeInTheDocument();

    const resizeHandle = screen.getByRole("separator", {
      name: /Redimensionar altura/,
    });
    expect(resizeHandle).toHaveAttribute("aria-valuenow", "288");
    fireEvent.keyDown(resizeHandle, { key: "ArrowDown" });
    expect(resizeHandle).toHaveAttribute("aria-valuenow", "304");
    fireEvent.pointerDown(resizeHandle, { clientY: 100 });
    fireEvent.pointerMove(window, { clientY: 180 });
    fireEvent.pointerUp(window);
    expect(resizeHandle).toHaveAttribute("aria-valuenow", "384");
  });

  it("shows the backend command preview and only starts after confirmation", async () => {
    const user = userEvent.setup();
    connectOracle();
    commandsMock.startJob.mockResolvedValue({ jobId: "br-1", snapshot });
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    fireEvent.change(screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`), {
      target: { value: String.raw`D:\Backup\backup.dmp` },
    });
    const passwordInput = document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );
    expect(passwordInput).not.toBeNull();
    fireEvent.change(passwordInput!, { target: { value: "secret" } });

    await user.click(screen.getByRole("button", { name: /Iniciar exportação/ }));

    expect(await screen.findByText(/USERID=SIAC@/)).toBeInTheDocument();
    expect(commandsMock.preview).toHaveBeenCalledTimes(1);
    expect(commandsMock.startJob).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => {
      expect(screen.queryByText(/USERID=SIAC@/)).not.toBeInTheDocument();
    });
    expect(commandsMock.startJob).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /Iniciar exportação/ }));
    expect(await screen.findByText(/USERID=SIAC@/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(commandsMock.startJob).toHaveBeenCalledTimes(1);
    });
  });

  it("mirrors the dump path into the log path until the user customizes the log", async () => {
    const user = userEvent.setup();
    connectOracle();
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    const dumpInput = screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`);
    const logInput = screen.getByPlaceholderText(String.raw`C:\backups\schema.log`) as HTMLInputElement;

    fireEvent.change(dumpInput, { target: { value: String.raw`D:\Backup\backup.dmp` } });
    expect(logInput.value).toBe(String.raw`D:\Backup\backup.log`);

    fireEvent.change(logInput, { target: { value: String.raw`E:\Logs\custom.log` } });
    fireEvent.change(dumpInput, { target: { value: String.raw`F:\Other\winner.dmp` } });
    expect(logInput.value).toBe(String.raw`E:\Logs\custom.log`);

    fireEvent.change(logInput, { target: { value: "" } });
    fireEvent.change(dumpInput, { target: { value: String.raw`G:\Again\again.dmp` } });
    expect(logInput.value).toBe(String.raw`G:\Again\again.log`);
  });

  it("mirrors the picked dump path into the log path in the file picker flow", async () => {
    const user = userEvent.setup();
    connectOracle();
    vi.mocked(saveDialog).mockResolvedValue(String.raw`D:\Backup\backup.dmp`);
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    await user.click(
      screen.getByRole("button", { name: /Selecionar arquivo de dump para exportação/ }),
    );

    await waitFor(() => {
      expect(
        (screen.getByPlaceholderText(String.raw`C:\backups\schema.log`) as HTMLInputElement).value,
      ).toBe(String.raw`D:\Backup\backup.log`);
    });
  });

  it("mirrors the dump path into the log path on the restore form too", async () => {
    const user = userEvent.setup();
    connectOracle();
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");
    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    fireEvent.change(screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`), {
      target: { value: String.raw`D:\Backup\restore.dmp` },
    });

    expect(
      (screen.getByPlaceholderText(String.raw`C:\backups\schema_import.log`) as HTMLInputElement).value,
    ).toBe(String.raw`D:\Backup\restore.log`);
  });

  it("mirrors the picked dump path into the log path on restore and preserves a manual log", async () => {
    const user = userEvent.setup();
    connectOracle();
    vi.mocked(openDialog).mockResolvedValue(String.raw`D:\BACKUP\PAP_ALIANCA\ALIANCA-04-12-2026.DMP`);
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");
    await user.click(screen.getByRole("button", { name: /Restaurar/ }));

    await user.click(
      screen.getByRole("button", { name: /Selecionar arquivo de dump para restauração/ }),
    );

    const logInput = screen.getByPlaceholderText(
      String.raw`C:\backups\schema_import.log`,
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(logInput.value).toBe(String.raw`D:\BACKUP\PAP_ALIANCA\ALIANCA-04-12-2026.log`);
    });

    fireEvent.change(logInput, { target: { value: String.raw`E:\Logs\import_custom.log` } });
    fireEvent.change(screen.getByPlaceholderText(String.raw`C:\backups\schema.dmp`), {
      target: { value: String.raw`F:\Other\other.dmp` },
    });
    expect(logInput.value).toBe(String.raw`E:\Logs\import_custom.log`);
  });

  it("opens a wide, non-modal log window for a job from its card", async () => {
    const user = userEvent.setup();
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-5": {
          ...snapshot,
          jobId: "br-5",
          safeOutput: "full import log line\nsecond line",
          diagnostic: {
            code: "ORA-01017",
            message: "ORA-01017: invalid username/password",
          },
        },
      },
      jobOrder: ["br-5"],
      hydrated: true,
    });
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    await user.click(screen.getByRole("button", { name: /Ver log/ }));

    const dialog = await screen.findByRole("dialog");
    // Issue #14: in Tauri this opens a detached window; in jsdom (no Tauri
    // internals) it must degrade to the inline fallback — never a modal
    // native <dialog>, so the app behind stays operable.
    expect(dialog.tagName).not.toBe("DIALOG");
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    expect(within(dialog).getByText(/full import log line/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/ORA-01017: invalid username\/password/),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Fechar" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("renders an unconfirmed job without a cancel button and counting the slot", async () => {
    const user = userEvent.setup();
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-9": { ...snapshot, jobId: "br-9", state: "outcome_unconfirmed" },
      },
      jobOrder: ["br-9"],
      hydrated: true,
    });
    render(<BackupRestorePage />);
    await user.click(screen.getByRole("button", { name: "Utilitários detectados" }));
    await screen.findByText("exp.exe");

    expect(screen.getAllByText(/Resultado não confirmado/).length).toBeGreaterThan(0);
    expect(screen.getByText(/continua ocupando uma das 2 vagas/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Cancelar/ }),
    ).not.toBeInTheDocument();
    expect(document.body.textContent).toContain("Jobs ativos: 1/2");
  });

  it("shows the library animation while an import job is running", async () => {
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: { "br-10": { ...snapshot, jobId: "br-10" } },
      jobOrder: ["br-10"],
      hydrated: true,
    });

    render(<BackupRestorePage />);

    const animation = await screen.findByTestId("restore-library-animation");
    expect(animation).toBeInTheDocument();
    expect(animation).toHaveAttribute("aria-hidden", "true");
  });

  it("shows the matching animation direction for active imports and exports and hides it for finished jobs", async () => {
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-11": {
          ...snapshot,
          jobId: "br-11",
          state: "cancellation_requested",
        },
        "br-12": { ...snapshot, jobId: "br-12", operation: "export" },
        "br-13": { ...snapshot, jobId: "br-13", state: "success" },
        "br-14": { ...snapshot, jobId: "br-14", state: "failed" },
        "br-15": { ...snapshot, jobId: "br-15", state: "outcome_unconfirmed" },
        "br-16": {
          ...snapshot,
          jobId: "br-16",
          operation: "export",
          state: "success",
        },
      },
      jobOrder: ["br-11", "br-12", "br-13", "br-14", "br-15", "br-16"],
      hydrated: true,
    });

    render(<BackupRestorePage />);

    const restoreAnimation = await screen.findByTestId(
      "restore-library-animation",
    );
    const exportAnimation = await screen.findByTestId(
      "export-library-animation",
    );
    expect(screen.getAllByTestId("restore-library-animation")).toHaveLength(1);
    expect(screen.getAllByTestId("export-library-animation")).toHaveLength(1);
    expect(restoreAnimation.querySelector("svg")).not.toHaveClass(
      "library-transfer-animation-export",
    );
    expect(exportAnimation.querySelector("svg")).toHaveClass(
      "library-transfer-animation-export",
    );
  });

  it("closes a terminal job from history but not active or unconfirmed jobs", async () => {
    const user = userEvent.setup();
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-20": { ...snapshot, jobId: "br-20" },
        "br-21": {
          ...snapshot,
          jobId: "br-21",
          state: "outcome_unconfirmed",
        },
        "br-22": {
          ...snapshot,
          jobId: "br-22",
          state: "failed",
          diagnostic: {
            code: "ORA-04091",
            message: "ORA-04091: table SIAC.CAIXA_MOVTO is mutating",
          },
        },
      },
      jobOrder: ["br-20", "br-21", "br-22"],
      hydrated: true,
    });

    render(<BackupRestorePage />);

    const closeButton = await screen.findByRole("button", {
      name: "Fechar job br-22",
    });
    expect(
      screen.queryByRole("button", { name: "Fechar job br-20" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Fechar job br-21" }),
    ).not.toBeInTheDocument();

    await user.click(closeButton);

    await waitFor(() => {
      expect(commandsMock.dismissJob).toHaveBeenCalledWith("br-22");
    });
    expect(commandsMock.dismissJob).toHaveBeenCalledWith("br-22");
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Fechar job br-22" }),
      ).not.toBeInTheDocument();
    });
  });

  it("shows the current import table line in real time on an active job card", async () => {
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-30": {
          ...snapshot,
          jobId: "br-30",
          stage: "output",
          safeOutput:
            '. . importing table                "ANTERIOR"          1 rows imported\n. . importing table               "NFE_HISTORICOXML"',
        },
      },
      jobOrder: ["br-30"],
      hydrated: true,
    });

    render(<BackupRestorePage />);

    const line = await screen.findByText(
      '. importing table "NFE_HISTORICOXML"',
    );
    expect(line).toHaveAttribute(
      "title",
      '. importing table "NFE_HISTORICOXML"',
    );
    expect(
      screen.queryByText('. importing table "ANTERIOR"'),
    ).not.toBeInTheDocument();
  });

  it("shows the current export table line in real time on an active job card", async () => {
    connectOracle();
    useBackupRestoreStore.setState({
      jobsById: {
        "br-31": {
          ...snapshot,
          jobId: "br-31",
          operation: "export",
          stage: "output",
          safeOutput:
            ". . exporting table                  ABREVIARENNER          0 rows exported\n. . exporting table               CTB_MOVIMENTO       1024 rows exported",
        },
      },
      jobOrder: ["br-31"],
      hydrated: true,
    });

    render(<BackupRestorePage />);

    const line = await screen.findByText(
      '. exporting table "CTB_MOVIMENTO"',
    );
    expect(line).toHaveAttribute(
      "title",
      '. exporting table "CTB_MOVIMENTO"',
    );
    expect(
      screen.queryByText('. exporting table "ABREVIARENNER"'),
    ).not.toBeInTheDocument();
  });
});
