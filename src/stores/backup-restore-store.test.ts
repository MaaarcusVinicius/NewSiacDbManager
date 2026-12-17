import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelBackupRestoreJob,
  dismissBackupRestoreJob,
  getBackupRestoreCapabilities,
  listBackupRestoreJobs,
  startBackupRestoreJob,
} from "@/infrastructure/tauri/commands";
import { listenBackupRestoreJobEvent } from "@/infrastructure/tauri/events";
import {
  resetBackupRestoreStoreForTests,
  useBackupRestoreStore,
} from "./backup-restore-store";

vi.mock("@/infrastructure/tauri/commands", () => ({
  cancelBackupRestoreJob: vi.fn(),
  dismissBackupRestoreJob: vi.fn(),
  getBackupRestoreCapabilities: vi.fn(),
  listBackupRestoreJobs: vi.fn(),
  startBackupRestoreJob: vi.fn(),
}));

vi.mock("@/infrastructure/tauri/events", () => ({
  listenBackupRestoreJobEvent: vi.fn(),
}));

const snapshot = {
  jobId: "br-1",
  operation: "export" as const,
  mode: "classic" as const,
  schema: "ADMIN",
  targetLabel: "CLIENTES",
  connection: {
    generation: 7,
    username: "ADMIN",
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

describe("backup-restore store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBackupRestoreStoreForTests();
  });

  it("hydrates jobs from backend", async () => {
    vi.mocked(listBackupRestoreJobs).mockResolvedValue([snapshot]);
    await useBackupRestoreStore.getState().hydrate();
    expect(useBackupRestoreStore.getState().jobsById["br-1"]).toEqual(snapshot);
  });

  it("applies events only for known jobs and ignores stale sequence", async () => {
    useBackupRestoreStore.setState({
      jobsById: { "br-1": snapshot },
      jobOrder: ["br-1"],
      hydrated: true,
    });
    useBackupRestoreStore.getState().applyEvent({
      jobId: "br-unknown",
      sequence: 2,
      timestampUnixMs: 200,
      stage: "output",
      state: "running",
    });
    expect(useBackupRestoreStore.getState().jobsById["br-unknown"]).toBeUndefined();

    useBackupRestoreStore.getState().applyEvent({
      jobId: "br-1",
      sequence: 0,
      timestampUnixMs: 200,
      stage: "old",
      state: "running",
    });
    expect(useBackupRestoreStore.getState().jobsById["br-1"]!.stage).toBe("running");

    useBackupRestoreStore.getState().applyEvent({
      jobId: "br-1",
      sequence: 2,
      timestampUnixMs: 201,
      stage: "output",
      state: "running",
      safeOutput: "ok",
    });
    expect(useBackupRestoreStore.getState().jobsById["br-1"]!.sequence).toBe(2);
    expect(useBackupRestoreStore.getState().jobsById["br-1"]!.safeOutput).toBe("ok");
  });

  it("starts and cancels jobs through commands", async () => {
    vi.mocked(startBackupRestoreJob).mockResolvedValue({ jobId: "br-1", snapshot });
    vi.mocked(cancelBackupRestoreJob).mockResolvedValue({
      ...snapshot,
      state: "cancellation_requested",
      sequence: 2,
      stage: "cancellation_requested",
    });
    vi.mocked(getBackupRestoreCapabilities).mockResolvedValue({ tools: [] });
    vi.mocked(listenBackupRestoreJobEvent).mockResolvedValue(() => undefined);

    await useBackupRestoreStore.getState().startJob({
      request: {
        operation: "export",
        request: {
          mode: "classic",
          schema: "ADMIN",
          destination: { location: "local", dumpPath: "C:/a.dmp", logPath: "C:/a.log" },
        },
      },
      password: "secret",
      expectedGeneration: 7,
    });
    expect(useBackupRestoreStore.getState().jobsById["br-1"]).toBeTruthy();

    await useBackupRestoreStore.getState().cancelJob("br-1");
    expect(useBackupRestoreStore.getState().jobsById["br-1"]!.state).toBe("cancellation_requested");
  });

  it("orders jobs newest first (3rd attempt above 2nd above 1st)", async () => {
    vi.mocked(listBackupRestoreJobs).mockResolvedValue([
      { ...snapshot, jobId: "backup-restore-1", startedAtUnixMs: 100 },
      { ...snapshot, jobId: "backup-restore-2", startedAtUnixMs: 300 },
      { ...snapshot, jobId: "backup-restore-3", startedAtUnixMs: 200 },
    ]);

    await useBackupRestoreStore.getState().hydrate();

    expect(useBackupRestoreStore.getState().jobOrder).toEqual([
      "backup-restore-2",
      "backup-restore-3",
      "backup-restore-1",
    ]);
  });

  it("carries progressPercent from progress events into the snapshot", () => {
    useBackupRestoreStore.setState({
      jobsById: { "br-1": snapshot },
      jobOrder: ["br-1"],
      hydrated: true,
    });

    useBackupRestoreStore.getState().applyEvent({
      jobId: "br-1",
      sequence: 2,
      timestampUnixMs: 300,
      stage: "compacting",
      state: "running",
      progressPercent: 43,
    });

    expect(useBackupRestoreStore.getState().jobsById["br-1"]!.progressPercent).toBe(43);
  });

  it("rehydrates when an event arrives for an unknown job", async () => {
    vi.mocked(listBackupRestoreJobs).mockResolvedValue([snapshot]);

    useBackupRestoreStore.getState().applyEvent({
      jobId: "br-1",
      sequence: 2,
      timestampUnixMs: 200,
      stage: "output",
      state: "running",
    });

    await vi.waitFor(() => {
      expect(useBackupRestoreStore.getState().jobsById["br-1"]).toBeTruthy();
    });
    expect(listBackupRestoreJobs).toHaveBeenCalled();
  });

  it("dismisses a job from the local history only after backend confirmation", async () => {
    const terminal = {
      ...snapshot,
      jobId: "br-2",
      state: "failed" as const,
      sequence: 3,
    };
    useBackupRestoreStore.setState({
      jobsById: { "br-1": snapshot, "br-2": terminal },
      jobOrder: ["br-2", "br-1"],
      hydrated: true,
    });
    vi.mocked(dismissBackupRestoreJob).mockResolvedValue(undefined);

    await useBackupRestoreStore.getState().dismissJob("br-2");

    expect(dismissBackupRestoreJob).toHaveBeenCalledWith("br-2");
    expect(useBackupRestoreStore.getState().jobsById["br-2"]).toBeUndefined();
    expect(useBackupRestoreStore.getState().jobOrder).toEqual(["br-1"]);
  });

  it("keeps the job in the store when dismissal is rejected", async () => {
    useBackupRestoreStore.setState({
      jobsById: { "br-1": snapshot },
      jobOrder: ["br-1"],
      hydrated: true,
    });
    vi.mocked(dismissBackupRestoreJob).mockRejectedValue(
      new Error("job is still active and cannot be dismissed"),
    );

    await expect(
      useBackupRestoreStore.getState().dismissJob("br-1"),
    ).rejects.toThrow("still active");
    expect(useBackupRestoreStore.getState().jobsById["br-1"]).toEqual(snapshot);
    expect(useBackupRestoreStore.getState().jobOrder).toEqual(["br-1"]);
  });

  it("a failed listen does not stick listening=true and can be retried", async () => {
    vi.mocked(listenBackupRestoreJobEvent)
      .mockRejectedValueOnce(new Error("ipc down"))
      .mockResolvedValue(() => undefined);
    vi.mocked(listBackupRestoreJobs).mockResolvedValue([]);

    await expect(
      useBackupRestoreStore.getState().beginListening(),
    ).rejects.toThrow("ipc down");
    expect(useBackupRestoreStore.getState().listening).toBe(false);

    await useBackupRestoreStore.getState().beginListening();
    expect(useBackupRestoreStore.getState().listening).toBe(true);
  });
});
