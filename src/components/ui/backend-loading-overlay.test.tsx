import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useBackendActivityStore } from "@/stores/backend-activity-store";
import { BackendLoadingOverlay } from "./backend-loading-overlay";

describe("BackendLoadingOverlay", () => {
  beforeEach(() => {
    useBackendActivityStore.setState({
      pendingCount: 0,
      overlaySuppressedCount: 0,
    });
  });

  afterEach(() => {
    useBackendActivityStore.setState({
      pendingCount: 0,
      overlaySuppressedCount: 0,
    });
  });

  it("shows a centered wait indicator while a backend command is pending", () => {
    render(<BackendLoadingOverlay />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    act(() => {
      useBackendActivityStore.getState().beginCommand();
    });

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Aguarde");
    expect(status).toHaveTextContent("Processando comando no backend.");
    expect(status).toHaveClass(
      "fixed",
      "inset-0",
      "grid",
      "place-items-center",
    );
    expect(status).toHaveAttribute("aria-busy", "true");
  });

  it("disappears when the last backend command finishes", () => {
    const finishCommand = useBackendActivityStore.getState().beginCommand();
    render(<BackendLoadingOverlay />);

    expect(screen.getByRole("status")).toBeInTheDocument();

    act(finishCommand);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("stays hidden when the only pending command suppresses the overlay", () => {
    render(<BackendLoadingOverlay />);

    act(() => {
      useBackendActivityStore
        .getState()
        .beginCommand({ hideOverlay: true });
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
