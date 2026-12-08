import { listen } from "@tauri-apps/api/event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listenBackendReady } from "./events";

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

