import { describe, expect, it, vi } from "vitest";
import {
  buildJobLogWindowOptions,
  JOB_LOG_WINDOW_HEIGHT,
  JOB_LOG_WINDOW_MIN_HEIGHT,
  JOB_LOG_WINDOW_MIN_WIDTH,
  JOB_LOG_WINDOW_WIDTH,
  jobLogWindowLabel,
  openJobLogWindow,
  type JobLogWindowApi,
  type JobLogWindowHandle,
} from "./job-log-window";

describe("job log window (issue #14)", () => {
  it("sanitizes labels to the Tauri alphabet, one window per job", () => {
    expect(jobLogWindowLabel("backup-restore-1")).toBe(
      "job-log-backup-restore-1",
    );
    expect(jobLogWindowLabel("job/with spaces")).toBe("job-log-job-with-spaces");
  });

  it("opens detached, freely resizable and without a parent/maximum size", () => {
    const options = buildJobLogWindowOptions("backup-restore-1");
    expect(options).toMatchObject({
      title: "Log do job backup-restore-1",
      width: JOB_LOG_WINDOW_WIDTH,
      height: JOB_LOG_WINDOW_HEIGHT,
      minWidth: JOB_LOG_WINDOW_MIN_WIDTH,
      minHeight: JOB_LOG_WINDOW_MIN_HEIGHT,
      resizable: true,
      center: true,
      focus: true,
    });
    expect(options.url).toContain("view=job-log");
    expect(options.url).toContain("jobId=backup-restore-1");
    // No owner window: an owned window would stay glued to the main window.
    expect(options).not.toHaveProperty("parent");
    expect(options).not.toHaveProperty("maxWidth");
    expect(options).not.toHaveProperty("maxHeight");
    expect(JOB_LOG_WINDOW_WIDTH).toBeLessThan(1440);
  });

  function fakeHandle(overrides: Partial<JobLogWindowHandle> = {}) {
    const handle: JobLogWindowHandle = {
      once: vi.fn((_event: string, handler: (event: unknown) => void) => {
        handler(undefined);
        return () => undefined;
      }),
      unminimize: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      ...overrides,
    };
    return handle;
  }

  it("focuses the already-open window instead of creating a second one", async () => {
    const existing = fakeHandle();
    const construct = vi.fn();
    const api: JobLogWindowApi = {
      WebviewWindow: Object.assign(construct, {
        getByLabel: vi.fn(async () => existing),
      }),
    };

    await expect(
      openJobLogWindow("backup-restore-1", async () => api),
    ).resolves.toBe(true);
    expect(construct).not.toHaveBeenCalled();
    expect(existing.unminimize).toHaveBeenCalledOnce();
    expect(existing.setFocus).toHaveBeenCalledOnce();
  });

  it("creates a new window when none exists for the job", async () => {
    const created = fakeHandle();
    // Vitest requires `function` (not an arrow) for mocks used as constructors.
    const construct = vi.fn(function () {
      return created;
    });
    const api: JobLogWindowApi = {
      WebviewWindow: Object.assign(construct, {
        getByLabel: vi.fn(async () => null),
      }),
    };

    await expect(
      openJobLogWindow("backup-restore-1", async () => api),
    ).resolves.toBe(true);
    expect(construct).toHaveBeenCalledWith(
      "job-log-backup-restore-1",
      expect.objectContaining({ resizable: true }),
    );
  });

  it("reports failure when the window cannot be created (fallback path)", async () => {
    const failing = fakeHandle({
      once: vi.fn((event: string, handler: (event: unknown) => void) => {
        if (event === "tauri://error") handler(new Error("denied"));
        return () => undefined;
      }),
    });
    const api: JobLogWindowApi = {
      WebviewWindow: Object.assign(
        vi.fn(function () {
          return failing;
        }),
        {
          getByLabel: vi.fn(async () => null),
        },
      ),
    };

    await expect(
      openJobLogWindow("backup-restore-1", async () => api),
    ).resolves.toBe(false);
  });

  it("reports failure when Tauri is unavailable", async () => {
    await expect(
      openJobLogWindow("backup-restore-1", async () => {
        throw new Error("not in Tauri");
      }),
    ).resolves.toBe(false);
  });
});
