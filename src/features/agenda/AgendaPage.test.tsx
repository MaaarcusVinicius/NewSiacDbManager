import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgendaPage } from "./AgendaPage";

describe("AgendaPage", () => {
  it("renders the heading and the empty state", () => {
    render(<AgendaPage />);

    expect(
      screen.getByRole("heading", { name: "Agenda" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Compromissos")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Nenhum compromisso agendado.",
    );
  });
});
