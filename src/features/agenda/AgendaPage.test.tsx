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
}));

describe("AgendaPage", () => {
  beforeEach(() => {
    vi.mocked(listAgendaAppointments).mockResolvedValue([]);
    vi.mocked(listAgendaProfessionals).mockResolvedValue([]);
    vi.mocked(listAgendaClients).mockResolvedValue([]);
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
