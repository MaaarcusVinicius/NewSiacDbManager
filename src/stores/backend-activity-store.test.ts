import { beforeEach, describe, expect, it } from "vitest";
import { useBackendActivityStore } from "./backend-activity-store";

describe("useBackendActivityStore", () => {
  beforeEach(() => {
    useBackendActivityStore.setState({
      pendingCount: 0,
      overlaySuppressedCount: 0,
    });
  });

  it("stays busy until every concurrent backend command finishes", () => {
    const finishFirst = useBackendActivityStore.getState().beginCommand();
    const finishSecond = useBackendActivityStore.getState().beginCommand();

    expect(useBackendActivityStore.getState().pendingCount).toBe(2);

    finishFirst();
    expect(useBackendActivityStore.getState().pendingCount).toBe(1);

    finishSecond();
    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
  });

  it("does not decrement the pending count twice for one command", () => {
    const finishCommand = useBackendActivityStore.getState().beginCommand();

    finishCommand();
    finishCommand();

    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
  });

  it("keeps the app busy while suppressing only the generic overlay", () => {
    const finishCommand = useBackendActivityStore
      .getState()
      .beginCommand({ hideOverlay: true });

    expect(useBackendActivityStore.getState().pendingCount).toBe(1);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(1);

    finishCommand();

    expect(useBackendActivityStore.getState().pendingCount).toBe(0);
    expect(useBackendActivityStore.getState().overlaySuppressedCount).toBe(0);
  });
});
