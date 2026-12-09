import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAgendaPasswordStatus,
  getAgendaSmtpConfig,
  removeAgendaPassword,
  sendAgendaPasswordConfirmation,
  setAgendaPassword,
} from "@/infrastructure/tauri/commands";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { AgendaPasswordPanel } from "./AgendaPasswordPanel";

vi.mock("../../infrastructure/tauri/commands", () => ({
  changeAgendaPassword: vi.fn(),
  getAgendaPasswordStatus: vi.fn(),
  getAgendaSmtpConfig: vi.fn(),
  removeAgendaPassword: vi.fn(),
  saveAgendaSmtpConfig: vi.fn(),
  sendAgendaPasswordConfirmation: vi.fn(),
  setAgendaPassword: vi.fn(),
}));

describe("AgendaPasswordPanel — e-mail de confirmação", () => {
  beforeEach(() => {
    vi.mocked(getAgendaSmtpConfig).mockResolvedValue({
      host: "smtp.kinghost.net",
      port: 587,
      username: "cliente@siacsistemas.com.br",
      fromAddress: "cliente@siacsistemas.com.br",
      hasPassword: false,
    });
  });

  it("shows resend guidance when the confirmation email fails after saving", async () => {
    useAgendaAccessStore.setState({
      defined: false,
      unlocked: true,
      recoveryEmail: null,
    });
    vi.mocked(setAgendaPassword).mockRejectedValueOnce({
      code: "AGENDA_EMAIL_NOT_CONFIGURED",
    });
    vi.mocked(getAgendaPasswordStatus).mockResolvedValue({
      defined: true,
      unlocked: true,
      recoveryEmail: "user@example.com",
    });
    vi.mocked(sendAgendaPasswordConfirmation).mockResolvedValue(
      "user@example.com",
    );
    const user = userEvent.setup();
    render(<AgendaPasswordPanel />);

    await user.type(screen.getByLabelText("Nova senha"), "segredo");
    await user.type(screen.getByLabelText("Confirmar nova senha"), "segredo");
    await user.type(
      screen.getByLabelText("E-mail de recuperação *"),
      "user@example.com",
    );
    await user.click(screen.getByRole("button", { name: "Definir senha" }));

    expect(
      await screen.findByText(/A senha foi definida, mas o e-mail/),
    ).toBeInTheDocument();
    // Status sincronizado: o painel saiu do modo "Definir".
    expect(useAgendaAccessStore.getState().defined).toBe(true);

    await user.click(
      screen.getByRole("button", { name: "Reenviar e-mail de confirmação" }),
    );
    expect(sendAgendaPasswordConfirmation).toHaveBeenCalledOnce();
    expect(
      screen.queryByText(/A senha foi definida, mas o e-mail/),
    ).not.toBeInTheDocument();
  });
});

describe("AgendaPasswordPanel — remover senha", () => {
  beforeEach(() => {
    vi.mocked(getAgendaSmtpConfig).mockResolvedValue({
      host: "smtp.kinghost.net",
      port: 587,
      username: "cliente@siacsistemas.com.br",
      fromAddress: "cliente@siacsistemas.com.br",
      hasPassword: true,
    });
    useAgendaAccessStore.setState({
      defined: true,
      unlocked: true,
      recoveryEmail: "user@example.com",
    });
  });

  it("asks for the current password in a dialog before removing", async () => {
    vi.mocked(removeAgendaPassword)
      .mockRejectedValueOnce({ code: "AGENDA_INVALID_PASSWORD" })
      .mockResolvedValueOnce({
        defined: false,
        unlocked: true,
        recoveryEmail: null,
      });
    const user = userEvent.setup();
    render(<AgendaPasswordPanel />);

    await user.click(screen.getByRole("button", { name: "Remover senha" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Remover senha da Agenda",
    });
    const passwordInput = within(dialog).getByLabelText("Senha atual");

    await user.type(passwordInput, "errada");
    await user.click(
      within(dialog).getByRole("button", { name: "Remover senha" }),
    );
    expect(removeAgendaPassword).toHaveBeenCalledWith("errada");
    const dialogAlert = await within(dialog).findByRole("alert");
    expect(dialogAlert).toHaveTextContent("Senha incorreta.");

    await user.type(passwordInput, "correta");
    await user.click(
      within(dialog).getByRole("button", { name: "Remover senha" }),
    );

    // O campo é limpo após a tentativa inválida.
    expect(removeAgendaPassword).toHaveBeenCalledWith("correta");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useAgendaAccessStore.getState().defined).toBe(false);
  });
});
