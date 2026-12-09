import { useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { cn } from "@/lib/utils";
import { useOracleInfoStore } from "@/stores/oracle-info-store";
import {
  getOracleParameterValidationResult,
  type OracleParameterValidationResult,
} from "../oracle-parameter-validation";

const VALIDATION_TOOLTIP: Record<"valid" | "invalid", string> = {
  valid: "Parâmetro validado",
  invalid: "Valor fora da configuração recomendada para o SIAC.",
};

function ValidationStatusIcon({
  validation,
}: {
  validation: OracleParameterValidationResult;
}) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setRevealed(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const isValid = validation.status === "valid";
  const Icon = isValid ? Check : X;
  const label = isValid
    ? VALIDATION_TOOLTIP.valid
    : `${VALIDATION_TOOLTIP.invalid} Esperado: ${validation.expected}.`;

  return (
    <span className="group relative inline-flex shrink-0 align-middle">
      <button
        aria-label={label}
        className={cn(
          "inline-flex size-5 items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none transition-[opacity,transform,color,background-color] duration-300 ease-out motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring/60",
          revealed
            ? isValid
              ? "scale-100 bg-success/12 text-success opacity-100"
              : "scale-100 bg-destructive/12 text-destructive opacity-100"
            : "scale-[0.65] bg-transparent text-muted-foreground/40 opacity-0",
        )}
        data-testid={`validation-icon-${validation.status}`}
        data-validation-icon={validation.status}
        type="button"
      >
        <Icon aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
      </button>
      <span
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-max max-w-64 -translate-x-1/2 rounded-[var(--radius-control)] border border-border/70 bg-popover px-2.5 py-1.5 text-[11px] leading-4 text-popover-foreground opacity-0 shadow-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
        role="tooltip"
      >
        {label}
      </span>
    </span>
  );
}

export function OracleParametersTab() {
  const parameters = useOracleInfoStore((state) => state.parameters.data) ?? [];
  const isLoading = useOracleInfoStore(
    (state) => state.parameters.isLoading,
  );
  const errorMessage = useOracleInfoStore(
    (state) => state.parameters.errorMessage,
  );
  const isLoaded = useOracleInfoStore(
    (state) => state.parameters.isLoaded,
  );
  const loadParameters = useOracleInfoStore(
    (state) => state.loadParameters,
  );

  return (
    <section
      aria-busy={isLoading}
      aria-labelledby="oracle-parameters-title"
      className="space-y-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h2
            className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl"
            id="oracle-parameters-title"
          >
            Parâmetros Oracle
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Parâmetros de inicialização, diretórios e configurações NLS.
          </p>
        </div>
        <Button
          disabled={isLoading}
          onClick={() => void loadParameters(true)}
          size="sm"
          type="button"
          variant="outline"
        >
          <RefreshCw
            aria-hidden="true"
            className={isLoading ? "animate-spin motion-reduce:animate-none" : undefined}
          />
          {isLoaded ? "Atualizar" : "Carregar"}
        </Button>
      </header>

      {errorMessage ? (
        <p aria-live="assertive" className="text-sm text-destructive" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {isLoading && parameters.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Consultando parâmetros Oracle…
        </p>
      ) : null}

      {!isLoaded && !isLoading ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          As informações ainda não foram carregadas. Clique em &ldquo;Carregar&rdquo; ou em &ldquo;Carregar todas as opções&rdquo;.
        </p>
      ) : null}

      {isLoaded && !isLoading && !errorMessage && parameters.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Nenhum parâmetro Oracle foi encontrado.
        </p>
      ) : null}

      {parameters.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Parâmetros e configuração</CardTitle>
          </CardHeader>
          <CardContent>
            <DataGrid
              aria-label="Parâmetros Oracle"
              className="oracle-parameters-grid min-w-[620px] text-xs"
            >
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="font-medium" scope="col">Parâmetro</th>
                  <th className="font-medium" scope="col">Valor</th>
                </tr>
              </thead>
              <tbody>
                {parameters.map((entry, index) => {
                  const validation = getOracleParameterValidationResult(
                    entry.parameter,
                    entry.value,
                  );

                  return (
                    <tr
                      className={
                        validation === null && index % 2 === 1
                          ? "bg-muted/50"
                          : undefined
                      }
                      data-validation={validation?.status}
                      key={`${entry.parameter}-${index}`}
                    >
                      <td className="technical-label">{entry.parameter}</td>
                      <td className="break-all">
                        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
                          <span className="break-all">{entry.value || "—"}</span>
                          {validation ? (
                            <span className="inline-flex items-center gap-1.5">
                              <ValidationStatusIcon validation={validation} />
                              {validation.status === "invalid" ? (
                                <span className="text-xs text-muted-foreground">
                                  Esperado:{" "}
                                  <span className="font-medium text-foreground/80">
                                    {validation.expected}
                                  </span>
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                        {validation?.status === "valid" ? (
                          <span className="sr-only">
                            {" "}
                            — valor validado para o SIAC.
                          </span>
                        ) : validation?.status === "invalid" ? (
                          <span className="sr-only">
                            {" "}
                            — valor fora da configuração recomendada para o SIAC.{" "}
                            Esperado: {validation.expected}.
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataGrid>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
