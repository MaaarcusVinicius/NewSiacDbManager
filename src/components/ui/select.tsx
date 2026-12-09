import type { ComponentProps } from "react";
import { cn } from "cn";

/**
 * Select nativo estilizado com tokens do tema.
 * O destino não usa Radix/Base-UI Select; um `<select>` nativo é acessível
 * por teclado/leitores de tela sem dependência nova (ver TASK-006).
 */
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20",
        className,
      )}
      data-slot="select"
      {...props}
    >
      {children}
    </select>
  );
}
