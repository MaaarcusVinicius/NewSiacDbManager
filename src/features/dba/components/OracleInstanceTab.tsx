import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useOracleInfoStore } from "@/stores/oracle-info-store";

export function OracleInstanceTab() {
  const instance = useOracleInfoStore((state) => state.instance.data);
  const isLoading = useOracleInfoStore((state) => state.instance.isLoading);
  const errorMessage = useOracleInfoStore(
    (state) => state.instance.errorMessage,
  );
  const isLoaded = useOracleInfoStore((state) => state.instance.isLoaded);
  const loadInstance = useOracleInfoStore((state) => state.loadInstance);

  return (
    <section
      aria-busy={isLoading}
      aria-labelledby="oracle-instance-title"
      className="space-y-5"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h2
            className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl"
            id="oracle-instance-title"
          >
            Instância Oracle
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Versão, nome global e tempo desde a última inicialização.
          </p>
        </div>
        <Button
          disabled={isLoading}
          onClick={() => void loadInstance(true)}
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

      {isLoading && !instance ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Consultando a instância Oracle…
        </p>
      ) : null}

      {!isLoaded && !isLoading ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          As informações ainda não foram carregadas. Clique em &ldquo;Carregar&rdquo; ou em &ldquo;Carregar todas as opções&rdquo;.
        </p>
      ) : null}

      {isLoaded && !isLoading && !errorMessage && !instance ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          Nenhuma informação de instância foi retornada.
        </p>
      ) : null}

      {instance ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="xl:col-span-2">
            <CardHeader>
              <CardTitle>Versão Oracle</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="break-words font-mono text-sm leading-6">
                {instance.versionBanner}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Nome global</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="technical-label text-lg">{instance.globalName}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Última inicialização</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm">{instance.startupTime}</p>
              <p className="text-sm text-muted-foreground">
                <span className="technical-label text-foreground">
                  {instance.daysOnline}
                </span>{" "}
                dias online
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </section>
  );
}
