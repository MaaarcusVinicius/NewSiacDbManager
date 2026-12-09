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

export function DatafilesTab() {
  const datafiles = useOracleInfoStore((state) => state.datafiles.data) ?? [];
  const isLoading = useOracleInfoStore((state) => state.datafiles.isLoading);
  const errorMessage = useOracleInfoStore(
    (state) => state.datafiles.errorMessage,
  );
  const isLoaded = useOracleInfoStore((state) => state.datafiles.isLoaded);
  const loadDatafiles = useOracleInfoStore((state) => state.loadDatafiles);

  return (
    <section
      aria-busy={isLoading}
      aria-labelledby="datafiles-title"
      className="space-y-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h2
            className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl"
            id="datafiles-title"
          >
            Arquivos de dados
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Caminhos físicos, tamanho e status dos arquivos Oracle.
          </p>
        </div>
        <Button
          disabled={isLoading}
          onClick={() => void loadDatafiles(true)}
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

      {isLoading && datafiles.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Consultando arquivos de dados…
        </p>
      ) : null}

      {!isLoaded && !isLoading ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          As informações ainda não foram carregadas. Clique em &ldquo;Carregar&rdquo; ou em &ldquo;Carregar todas as opções&rdquo;.
        </p>
      ) : null}

      {isLoaded && !isLoading && !errorMessage && datafiles.length === 0 ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Nenhum arquivo de dados foi encontrado.
        </p>
      ) : null}

      {datafiles.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Arquivos físicos</CardTitle>
          </CardHeader>
          <CardContent>
            <DataGrid
              aria-label="Arquivos de dados Oracle"
              className="min-w-[900px]"
            >
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="font-medium" scope="col">Tablespace</th>
                  <th className="font-medium" scope="col">Diretório físico</th>
                  <th className="text-right font-medium" scope="col">Tamanho (GB)</th>
                  <th className="font-medium" scope="col">Status online</th>
                  <th className="font-medium" scope="col">Autoextend</th>
                </tr>
              </thead>
              <tbody>
                {datafiles.map((datafile) => (
                  <tr key={datafile.fileName}>
                    <td className="technical-label">{datafile.tablespaceName}</td>
                    <td className="font-mono text-xs whitespace-nowrap">
                      {datafile.fileName}
                    </td>
                    <td className="technical-label text-right">{datafile.sizeGb}</td>
                    <td>{datafile.onlineStatus}</td>
                    <td>{datafile.autoExtensible}</td>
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
