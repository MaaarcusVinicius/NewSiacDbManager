import { beforeEach, describe, expect, it } from "vitest";
import { useNavigationStore } from "./navigation-store";

describe("navigation store", () => {
  beforeEach(() => {
    useNavigationStore.setState({ activeView: "overview" });
  });

  it("switches the active view to diagnostics", () => {
    useNavigationStore.getState().navigateTo("diagnostics");

    expect(useNavigationStore.getState().activeView).toBe("diagnostics");
  });
});

