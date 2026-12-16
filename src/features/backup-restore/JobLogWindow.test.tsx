import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackupRestoreJobSnapshot } from "@/infrastructure/tauri/commands";
import type { BackupRestoreJobEventPayload } from "@/infrastructure/tauri/events";
import { JobLogPanel, JobLogWindow } from "./JobLogWindow";

const mocks = vi.hoisted(() => ({
  getJob: vi.fn(),
  listen: vi.fn(),
}));

vi.mock("@/infrastructure/tauri/commands", () => ({
  getBackupRestoreJob: mocks.getJob,
}));

vi.mock("@/infrastructure/tauri/events", () => ({
  listenBackupRestoreJobEvent: mocks.listen,
}));

const snapshot: BackupRestoreJobSnapshot = {
  jobId: "br-5",
  operation: "export",
  mode: "classic",
  schema: "ADMIN",
  targetLabel: "*",
  connection: {
    generation: 1,
    username: "ADMIN",
    serverIp: "192.168.0.206",
    service: "ORCL",
    port: 1521,
  },
  state: "running",
  sequence: 1,
  stage: "output",
  safeOutput: "Export terminated successfully without warnings.",
  diagnostic: null,
  progressPercent: null,
  startedAtUnixMs: 100,
  finishedAtUnixMs: null,
};

let eventHandler: ((event: BackupRestoreJobEventPayload) => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  eventHandler = null;
  mocks.getJob.mockResolvedValue(snapshot);
  mocks.listen.mockImplementation(
    async (handler: (event: BackupRestoreJobEventPayload) => void) => {
      eventHandler = handler;
      return () => undefined;
    },
  );
});

describe("JobLogWindow (detached window content, issue #14)", () => {
  it("hydrates from the backend and preserves the Oracle diagnostic", async () => {
    mocks.getJob.mockResolvedValue({
      ...snapshot,
      diagnostic: {
        code: "ORA-01017",
        message: "ORA-01017: invalid username/password",
      },
    });
    render(<JobLogWindow jobId="br-5" />);

    expect(await screen.findByText(/invalid username\/password/)).toBeInTheDocument();
    expect(
      screen.getByText(/Export terminated successfully/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Em execução/)).toBeInTheDocument();
  });

  it("follows live job events for this job only, ignoring stale ones", async () => {
    render(<JobLogWindow jobId="br-5" />);
    await screen.findByText(/Export terminated successfully/);
    await waitFor(() => expect(eventHandler).not.toBeNull());

    await act(async () => {
      eventHandler?.({
        jobId: "br-5",
        sequence: 2,
        timestampUnixMs: 200,
        stage: "output",
        state: "running",
        safeOutput: "line two",
        diagnostic: null,
        progressPercent: null,
      });
    });
    expect(await screen.findByText("line two")).toBeInTheDocument();

    await act(async () => {
      eventHandler?.({
        jobId: "other-job",
        sequence: 3,
        timestampUnixMs: 300,
        stage: "output",
        state: "failed",
        safeOutput: "must not appear",
        diagnostic: null,
        progressPercent: null,
      });
      eventHandler?.({
        jobId: "br-5",
        sequence: 1,
        timestampUnixMs: 150,
        stage: "output",
        state: "starting",
        safeOutput: "stale line",
        diagnostic: null,
        progressPercent: null,
      });
    });
    expect(screen.queryByText("must not appear")).not.toBeInTheDocument();
    expect(screen.queryByText("stale line")).not.toBeInTheDocument();
    expect(screen.getByText("line two")).toBeInTheDocument();
  });

  it("copies the diagnostic plus the full log", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<JobLogWindow jobId="br-5" />);
    await screen.findByText(/Export terminated successfully/);

    await user.click(screen.getByRole("button", { name: /Copiar log/ }));

    expect(writeText).toHaveBeenCalledWith(
      "Export terminated successfully without warnings.",
    );
  });

  it("shows an error state when the job cannot be loaded", async () => {
    mocks.getJob.mockResolvedValue(null);
    render(<JobLogWindow jobId="missing" />);

    expect(await screen.findByText(/não foi encontrado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar" })).toBeInTheDocument();
  });
});

describe("JobLogPanel", () => {
  it("shows the empty state when nothing was captured yet", () => {
    render(
      <JobLogPanel
        job={{ ...snapshot, safeOutput: null }}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByText("Sem saída capturada ainda.")).toBeInTheDocument();
  });
});
