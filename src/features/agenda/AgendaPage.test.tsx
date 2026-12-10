import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listAgendaAppointments,
  listAgendaClients,
  listAgendaProfessionals,
} from "@/infrastructure/tauri/commands";
import { AgendaPage } from "./AgendaPage";

vi.mock("../../infrastructure/tauri/commands", () => ({
  listAgendaAppointments: vi.fn(),
  listAgendaClients: vi.fn(),
  listAgendaProfessionals: vi.fn(),
  deleteAgendaAppointment: vi.fn(),
  createAgendaAppointment: vi.fn(),
  updateAgendaAppointment: vi.fn(),
}));

describe("AgendaPage", () => {
  beforeEach(() => {
    vi.mocked(listAgendaAppointments).mockResolvedValue([]);
    vi.mocked(listAgendaProfessionals).mockResolvedValue([]);
    vi.mocked(listAgendaClients).mockResolvedValue([]);
  });

  it("alerts appointments that run concurrently with another", async () => {
    vi.mocked(listAgendaAppointments).mockResolvedValue([
      {
        id: 1,
        kind: "professional",
        title: null,
        clientId: 9,
        clientName: "MARCUS VINICIUS",
        professionalId: 3,
        professionalName: "DEV -1",
        startsAt: "2026-12-09T12:09:00",
        endsAt: "2026-12-09T13:09:00",
        note: null,
      },
      {
        id: 2,
        kind: "personal",
        title: "Oficial Training",
        clientId: null,
        clientName: null,
        professionalId: null,
        professionalName: null,
        startsAt: "2026-12-09T12:15:00",
        endsAt: "2026-12-09T13:15:00",
        note: null,
      },
      {
        id: 3,
        kind: "personal",
        title: "Sem concorrência",
        clientId: null,
        clientName: null,
        professionalId: null,
        professionalName: null,
        startsAt: "2026-12-09T15:00:00",
        endsAt: "2026-12-09T16:00:00",
        note: null,
      },
    ]);

    render(<AgendaPage />);

    // Indicação sutil por linha: "concorrente · <intervalo do choque>".
    const subtleAlerts = await screen.findAllByText(
      /concorrente · 12:15–13:09/,
    );
    expect(subtleAlerts).toHaveLength(2);
    // Sem banner e sem o selo antigo.
    expect(
      screen.queryByText(/em horário concorrente com outro/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Concorrente")).not.toBeInTheDocument();
  });

  it("renders the heading and the empty state", async () => {
    render(<AgendaPage />);

    expect(
      screen.getByRole("heading", { name: "Agendamentos" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Compromissos")).toBeInTheDocument();
    expect(
      await screen.findByText(/Nenhum compromisso no período/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Novo compromisso/ }),
    ).toBeInTheDocument();
  });
});
