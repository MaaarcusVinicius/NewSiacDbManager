import { listen } from "@tauri-apps/api/event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listenBackendReady, listenDatabaseObjectsProgress } from "./events";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(),
}));

describe("listenBackendReady", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("subscribes only to the backend-ready event", async () => {
    const handler = vi.fn();
    const unlisten = vi.fn();
    vi.mocked(listen).mockResolvedValue(unlisten);

    await expect(listenBackendReady(handler)).resolves.toBe(unlisten);
    expect(listen).toHaveBeenCalledWith(
      "system:backend-ready",
      expect.any(Function),
    );
  });
});

describe("listenDatabaseObjectsProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("subscribes to the database objects progress event and forwards its payload", async () => {
    const handler = vi.fn();
    const unlisten = vi.fn();
    vi.mocked(listen).mockResolvedValue(unlisten);

    await expect(listenDatabaseObjectsProgress(handler)).resolves.toBe(unlisten);

    const [eventName, listener] = vi.mocked(listen).mock.calls[0] ?? [];
    expect(eventName).toBe("database-objects://progress");
    const payload = {
      enabled: false,
      total: 4,
      processed: 2,
      succeededCount: 2,
      failedCount: 0,
    };
    (listener as (event: { payload: typeof payload }) => void)({ payload });
    expect(handler).toHaveBeenCalledWith(payload);
  });
});

