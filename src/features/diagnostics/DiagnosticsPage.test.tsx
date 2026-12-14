import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  station: {
    hostName: "ESTACAO-01",
    operatingSystemName: "Windows 11 Pro",
    osVersion: "10.0.26200",
    kernelVersion: "10.0.26200",
    uptimeSeconds: 23_580,
    bootTimeSeconds: 1_735_000_000,
    processor: {
      name: "Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz",
      vendorId: "GenuineIntel",
      frequencyMhz: 3_300,
      physicalCores: 6,
      logicalCores: 12,
      usagePercent: 11,
      perCpuUsagePercent: [10, 12],
      processCount: 340,
    },
    memory: {
      totalBytes: 25_769_803_776,
      usedBytes: 21_685_182_464,
      availableBytes: 4_084_621_312,
      freeBytes: 1_000_000_000,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
    },
    disks: [
      {
        mountPoint: "C:\\",
        name: "C:",
        fileSystem: "NTFS",
        kind: "SSD",
        totalBytes: 253_000_000_000,
        availableBytes: 23_000_000_000,
        usedBytes: 230_000_000_000,
        isRemovable: false,
        isSystemVolume: true,
      },
    ],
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

  it("shows all station details expanded by default without any click", async () => {
    vi.mocked(getDiagnostics).mockResolvedValue(diagnostics);

    renderDiagnosticsPage();

    expect(
      await screen.findAllByText("Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz"),
    ).not.toHaveLength(0);
    expect(screen.getByText("ESTACAO-01")).toBeInTheDocument();
    expect(screen.getByText(/Windows 11 Pro/)).toBeInTheDocument();
    // Os cards não são botões de expansão: nenhum aria-expanded existe.
    expect(
      screen.queryByRole("button", { name: /Processador/i }),
    ).not.toBeInTheDocument();
    expect(document.querySelector("[aria-expanded]")).toBeNull();

    const processorPanel = screen.getByRole("region", {
      name: /detalhes técnicos — processador/i,
    });
    expect(within(processorPanel).getByText("Frequência base")).toBeInTheDocument();
    expect(within(processorPanel).getByText("Núcleos físicos")).toBeInTheDocument();

    const memoryPanel = screen.getByRole("region", {
      name: /detalhes técnicos — memória/i,
    });
    expect(within(memoryPanel).getByText("Total instalada")).toBeInTheDocument();
    expect(within(memoryPanel).getByText("Disponível")).toBeInTheDocument();

    const disksPanel = screen.getByRole("region", {
      name: /detalhes técnicos — discos/i,
    });
    expect(within(disksPanel).getByText(/C:/)).toBeInTheDocument();
    expect(within(disksPanel).getByText(/SSD · NTFS/)).toBeInTheDocument();
  });

  it("copies a station summary without sensitive data", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(getDiagnostics).mockResolvedValue(diagnostics);

    renderDiagnosticsPage();

    await user.click(
      await screen.findByRole("button", { name: "Copiar resumo" }),
    );

    expect(writeText).toHaveBeenCalledOnce();
    const copiedText = writeText.mock.calls[0]?.[0] ?? "";
    expect(copiedText).toContain("ESTACAO-01");
    expect(copiedText).toContain("Intel(R) Core(TM) i5-10400");
    expect(copiedText).toContain("C:\\");
    expect(await screen.findByRole("button", { name: "Copiado!" })).toBeInTheDocument();
  });

  it("degrades the station block when collection is unavailable", async () => {
    vi.mocked(getDiagnostics).mockResolvedValue({ ...diagnostics, station: null });

    renderDiagnosticsPage();

    expect(
      await screen.findByText(/não puderam ser coletadas/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tentar coletar de novo" }),
    ).toBeInTheDocument();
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
