import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiagnostics } from "../../infrastructure/tauri/commands";
import type { DiagnosticsResponse } from "../../infrastructure/tauri/commands";
import { listenBackendReady } from "../../infrastructure/tauri/events";
import { DiagnosticsPage } from "./DiagnosticsPage";

vi.mock("../../infrastructure/tauri/commands", () => ({
  getDiagnostics: vi.fn(),
}));

vi.mock("../../infrastructure/tauri/events", () => ({
  listenBackendReady: vi.fn(async () => () => undefined),
}));

const diagnostics: DiagnosticsResponse = {
  appName: "NewSiacDbManager",
  appVersion: "0.1.0",
  operatingSystem: "Windows",
  architecture: "x86_64",
  database: {
    status: "connected",
    schemaVersion: 0,
  },
};

const renderDiagnosticsPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <DiagnosticsPage />
    </QueryClientProvider>,
  );
};

describe("DiagnosticsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listenBackendReady).mockResolvedValue(() => undefined);
  });

  it("waits until the backend event subscription is ready before invoking Rust", async () => {
    let resolveSubscription: ((cleanup: () => void) => void) | undefined;
    vi.mocked(listenBackendReady).mockReturnValue(
      new Promise((resolve) => {
        resolveSubscription = resolve;
      }),
    );
    vi.mocked(getDiagnostics).mockResolvedValue(diagnostics);

    renderDiagnosticsPage();

    expect(listenBackendReady).toHaveBeenCalledOnce();
    expect(getDiagnostics).not.toHaveBeenCalled();

    resolveSubscription?.(() => undefined);

    expect(await screen.findByText("NewSiacDbManager")).toBeInTheDocument();
    expect(getDiagnostics).toHaveBeenCalledOnce();
  });

  it("shows controlled diagnostic details returned by Rust", async () => {
    vi.mocked(getDiagnostics).mockResolvedValue(diagnostics);

    renderDiagnosticsPage();

    expect(
      await screen.findByRole("heading", { name: "Diagnóstico do sistema" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("NewSiacDbManager")).toBeInTheDocument();
    expect(screen.getByText("Windows · x86_64")).toBeInTheDocument();
    expect(screen.getByText("Conectado")).toBeInTheDocument();
  });

  it("shows a safe message instead of exposing IPC details", async () => {
    vi.mocked(getDiagnostics).mockRejectedValue({
      code: "DATABASE_UNAVAILABLE",
      message: "sqlite internal path C:\\private\\database.sqlite",
    });

    renderDiagnosticsPage();

    expect(
      await screen.findByText(
        "A base local não está disponível. Tente novamente.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/private\\database\.sqlite/),
    ).not.toBeInTheDocument();
  });
});
