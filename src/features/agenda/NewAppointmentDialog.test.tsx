import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAgendaAppointment,
  listAgendaAppointments,
} from "@/infrastructure/tauri/commands";
import { NewAppointmentDialog } from "./NewAppointmentDialog";

vi.mock("../../infrastructure/tauri/commands", () => ({
  createAgendaAppointment: vi.fn(),
  listAgendaAppointments: vi.fn(),
}));

const existing = {
  id: 5,
  kind: "personal" as const,
  title: "Almoço",
  clientId: null,
  clientName: null,
  professionalId: null,
  professionalName: null,
  startsAt: "2026-12-10T09:00:00",
  endsAt: "2026-12-10T10:00:00",
  note: null,
};

describe("NewAppointmentDialog", () => {
  beforeEach(() => {
    vi.mocked(listAgendaAppointments).mockResolvedValue([existing]);
    vi.mocked(createAgendaAppointment).mockResolvedValue({
      ...existing,
      id: 6,
      kind: "personal",
      title: "Novo pessoal",
    });
  });

  it("alerts concurrency and only creates after explicit confirm", async () => {
    const onCreated = vi.fn();
    render(
      <NewAppointmentDialog
        clients={[]}
        onClose={vi.fn()}
        onCreated={onCreated}
        professionals={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText("Tipo"), {
      target: { value: "personal" },
    });
    fireEvent.change(screen.getByLabelText("Título *"), {
      target: { value: "Novo pessoal" },
    });
    fireEvent.change(screen.getByLabelText("Início *"), {
      target: { value: "2026-12-10T09:30" },
    });
    fireEvent.change(screen.getByLabelText("Fim *"), {
      target: { value: "2026-12-10T10:30" },
    });

    expect(
      await screen.findByText(/concorre com outro compromisso/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Almoço/)).toBeInTheDocument();
    expect(createAgendaAppointment).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "Criar mesmo assim" }),
    );

    expect(createAgendaAppointment).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "personal",
        title: "Novo pessoal",
        startsAt: "2026-12-10T09:30",
        endsAt: "2026-12-10T10:30",
      }),
    );
    expect(onCreated).toHaveBeenCalledOnce();
  });
});
