import type { ComponentProps } from "react";
import { cn } from "cn";

type DataGridProps = Omit<ComponentProps<"table">, "aria-label"> & {
  "aria-label": string;
};

export function DataGrid({
  "aria-label": label,
  children,
  className,
  ...props
}: DataGridProps) {
  return (
    <div
      aria-label={`Tabela rolável: ${label}`}
      className="data-grid-scroll overflow-x-auto rounded-[var(--radius-surface)] border border-border"
      data-slot="data-grid-scroll"
      role="region"
      tabIndex={0}
    >
      <table
        aria-label={label}
        className={cn("data-grid w-full border-collapse text-left text-sm", className)}
        data-slot="data-grid"
        {...props}
      >
        {children}
      </table>
    </div>
  );
}
