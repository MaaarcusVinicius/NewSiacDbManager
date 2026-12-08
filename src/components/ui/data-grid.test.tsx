import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DataGrid } from "./data-grid";

describe("DataGrid", () => {
  it("renders a labelled semantic table in a keyboard-accessible scroll region", () => {
    render(
      <DataGrid aria-label="Pagamentos" className="min-w-[420px]">
        <thead>
          <tr>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Concluído</td>
          </tr>
        </tbody>
      </DataGrid>,
    );

    const table = screen.getByRole("table", { name: "Pagamentos" });
    const region = screen.getByRole("region", {
      name: "Tabela rolável: Pagamentos",
    });

    expect(region).toContainElement(table);
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveClass("data-grid-scroll");
    expect(table).toHaveClass("data-grid", "min-w-[420px]");
    expect(screen.getByRole("columnheader", { name: "Status" })).toHaveAttribute(
      "scope",
      "col",
    );
    expect(screen.getByRole("cell", { name: "Concluído" })).toBeInTheDocument();
  });
});
