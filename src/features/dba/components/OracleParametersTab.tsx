import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { useOracleInfoStore } from "@/stores/oracle-info-store";
import { getOracleParameterValidation } from "../oracle-parameter-validation";

export function OracleParametersTab() {
  const parameters = useOracleInfoStore((state) => state.parameters.data) ?? [];
  const isLoading = useOracleInfoStore(
    (state) => state.parameters.isLoading,
  );
  const errorMessage = useOracleInfoStore(
    (state) => state.parameters.errorMessage,
  );
  const loadParameters = useOracleInfoStore(
    (state) => state.loadParameters,
  );

  useEffect(() => {
    void loadParameters();
  }, [loadParameters]);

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
            className={isLoading ? "animate-spin" : undefined}
          />
          Atualizar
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

      {!isLoading && !errorMessage && parameters.length === 0 ? (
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
                  const validation = getOracleParameterValidation(
                    entry.parameter,
                    entry.value,
                  );
                  const validationStyle =
                    validation === "valid"
                      ? {
                          backgroundColor: "rgb(200, 230, 255)",
                          color: "#000000",
                        }
                      : validation === "invalid"
                        ? {
                            backgroundColor: "rgb(255, 200, 200)",
                            color: "#000000",
                            fontWeight: 700,
                          }
                        : undefined;

                  return (
                    <tr
                      className={
                        validation === null && index % 2 === 1
                          ? "bg-muted/50"
                          : undefined
                      }
                      data-validation={validation ?? undefined}
                      key={`${entry.parameter}-${index}`}
                      style={validationStyle}
                    >
                      <td className="technical-label">{entry.parameter}</td>
                      <td className="break-all">
                        {entry.value || "—"}
                        {validation === "valid" ? (
                          <span className="sr-only">
                            {" "}
                            — valor validado para o SIAC.
                          </span>
                        ) : validation === "invalid" ? (
                          <span className="sr-only">
                            {" "}
                            — valor fora da configuração recomendada para o SIAC.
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
