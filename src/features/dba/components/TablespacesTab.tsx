import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { useOracleInfoStore } from "@/stores/oracle-info-store";

export function TablespacesTab() {
  const tablespaces = useOracleInfoStore((state) => state.tablespaces.data) ?? [];
  const isLoading = useOracleInfoStore((state) => state.tablespaces.isLoading);
  const errorMessage = useOracleInfoStore(
    (state) => state.tablespaces.errorMessage,
  );
  const isLoaded = useOracleInfoStore(
    (state) => state.tablespaces.isLoaded,
  );
  const loadTablespaces = useOracleInfoStore(
    (state) => state.loadTablespaces,
  );

  return (
    <section
      aria-busy={isLoading}
      aria-labelledby="tablespaces-title"
      className="space-y-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h2
            className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl"
            id="tablespaces-title"
          >
            Tablespaces
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Espaço total, ocupado e livre em cada tablespace.
          </p>
        </div>
        <Button
          disabled={isLoading}
          onClick={() => void loadTablespaces(true)}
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

      {isLoading && tablespaces.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Consultando tablespaces…
        </p>
      ) : null}

      {!isLoaded && !isLoading ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          As informações ainda não foram carregadas. Clique em &ldquo;Carregar&rdquo; ou em &ldquo;Carregar todas as opções&rdquo;.
        </p>
      ) : null}

      {isLoaded && !isLoading && !errorMessage && tablespaces.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Nenhum tablespace foi encontrado.
        </p>
      ) : null}

      {tablespaces.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Uso de espaço</CardTitle>
            <CardDescription>
              O espaço livre ausente no dicionário é apresentado como zero.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataGrid
              aria-label="Resumo de tablespaces"
              className="min-w-[760px]"
            >
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="font-medium" scope="col">Tablespace</th>
                  <th className="text-right font-medium" scope="col">Total (MB)</th>
                  <th className="text-right font-medium" scope="col">Usado (MB)</th>
                  <th className="text-right font-medium" scope="col">Livre (MB)</th>
                  <th className="text-right font-medium" scope="col">% Usado</th>
                  <th className="text-right font-medium" scope="col">% Livre</th>
                </tr>
              </thead>
              <tbody>
                {tablespaces.map((tablespace) => (
                  <tr key={tablespace.tablespaceName}>
                    <td className="technical-label">{tablespace.tablespaceName}</td>
                    <td className="technical-label text-right">{tablespace.totalMb}</td>
                    <td className="technical-label text-right">{tablespace.usedMb}</td>
                    <td className="technical-label text-right">{tablespace.freeMb}</td>
                    <td className="technical-label text-right">
                      {tablespace.usedPercent}%
                    </td>
                    <td className="technical-label text-right">
                      {tablespace.freePercent}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataGrid>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
