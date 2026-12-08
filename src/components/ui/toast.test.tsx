import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/stores/toast-store";
import { ToastViewport } from "./toast";

describe("ToastViewport", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    useToastStore.setState({ toasts: [] });
  });

  it("shows a fade-in toast and dismisses it after its duration", () => {
    render(<ToastViewport />);

    act(() => {
      useToastStore.getState().showToast({ title: "Teste", duration: 4500 });
    });

    const toast = screen.getByRole("status");

    expect(toast).toHaveTextContent("Teste");
    expect(toast).toHaveClass("rounded-[var(--radius-toast)]");
    expect(toast).toHaveClass("toast-enter");

    act(() => {
      vi.advanceTimersByTime(4499);
    });

    expect(screen.getByRole("status")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps error details selectable until the user dismisses them", () => {
    render(<ToastViewport />);

    act(() => {
      useToastStore.getState().showToast({
        title: "Falha na operação",
        description: "ORA-01031: insufficient privileges",
        variant: "destructive",
        duration: 0,
      });
    });

    const alert = screen.getByRole("alert");
    const description = within(alert).getByText(
      "ORA-01031: insufficient privileges",
    );
    expect(description).toHaveClass("select-text");

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();

    act(() => {
      screen.getByRole("button", { name: "Fechar notificação" }).click();
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opens a centered dialog with backend details from the toast", () => {
    render(<ToastViewport />);

    act(() => {
      useToastStore.getState().showToast({
        title: "Falha na operação",
        description: "Não foi possível concluir a operação.",
        details:
          "Comando: kill_oracle_session\nCódigo Oracle: ORA-01031\nMensagem original do Oracle:\nORA-01031: insufficient privileges",
        variant: "destructive",
        duration: 0,
      });
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show in details" }));

    const dialog = screen.getByRole("dialog", { name: "Detalhes da falha" });
    expect(dialog.parentElement).toHaveClass(
      "fixed",
      "inset-0",
      "grid",
      "place-items-center",
    );
    expect(dialog).toHaveTextContent("Comando: kill_oracle_session");
    const originalError = within(dialog).getByText(/ORA-01031: insufficient privileges/);
    expect(originalError).toHaveClass("select-text");

    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("holds an error toast for 10 seconds and fades it out over 5 seconds", () => {
    render(<ToastViewport />);

    act(() => {
      useToastStore.getState().showToast({
        title: "Falha na operação",
        description: "O backend recusou a operação.",
        variant: "destructive",
        duration: 10_000,
        fadeOutDuration: 5_000,
      });
    });

    const alert = screen.getByRole("alert");

    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(alert).not.toHaveClass("toast-fade-out");
    expect(alert).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(alert).toHaveClass("toast-fade-out");
    expect(alert).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4_999);
    });
    expect(alert).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("pauses error-toast dismissal while details are open", () => {
    render(<ToastViewport />);

    act(() => {
      useToastStore.getState().showToast({
        title: "Falha na operação",
        description: "O backend recusou a operação.",
        details: "Código do backend: UNKNOWN_FAILURE",
        variant: "destructive",
        duration: 10_000,
        fadeOutDuration: 5_000,
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Show in details" }));
    act(() => {
      vi.advanceTimersByTime(15_000);
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Detalhes da falha" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(screen.getByRole("alert")).not.toHaveClass("toast-fade-out");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole("alert")).toHaveClass("toast-fade-out");

    act(() => {
      vi.advanceTimersByTime(4_999);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
