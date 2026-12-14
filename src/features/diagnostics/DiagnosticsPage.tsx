import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Database, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDiagnostics } from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { listenBackendReady } from "@/infrastructure/tauri/events";
import { StationSection } from "./StationCards";

export function DiagnosticsPage() {
  const [backendEventReceived, setBackendEventReceived] = useState(false);
  const [eventListenerReady, setEventListenerReady] = useState(false);
  const diagnostics = useQuery({
    queryKey: ["diagnostics"],
    queryFn: getDiagnostics,
    enabled: eventListenerReady,
    staleTime: 15_000,
    retry: false,
  });

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void listenBackendReady(() => {
      setBackendEventReceived(true);
    })
      .then((cleanup) => {
        if (disposed) {
          cleanup();
          return;
        }

        unlisten = cleanup;
        setEventListenerReady(true);
      })
      .catch(() => {
        if (!disposed) {
          setEventListenerReady(true);
        }
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const databaseConnected = diagnostics.data?.database.status === "connected";

  return (
    <section aria-labelledby="diagnostics-title" className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl space-y-3">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Sistema / Verificação
          </p>
          <h1
            id="diagnostics-title"
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
          >
            Diagnóstico do sistema
          </h1>
          <p className="max-w-xl text-sm leading-6 text-muted-foreground">
            Estado do aplicativo, da persistência local e informações somente
            leitura desta estação (processador, memória e discos). Nenhuma
            operação de negócio é executada nesta tela.
          </p>
        </div>

        <Button
          disabled={diagnostics.isFetching}
          onClick={() => void diagnostics.refetch()}
          size="sm"
          variant="outline"
        >
          <RefreshCw
            aria-hidden="true"
            className={diagnostics.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
          />
          Atualizar diagnóstico
        </Button>
      </header>

      {diagnostics.isPending ? (
        <div
          aria-live="polite"
          className="rounded-[var(--radius-surface)] border border-dashed bg-card/60 p-8 text-sm text-muted-foreground"
          role="status"
        >
          Consultando o núcleo local…
        </div>
      ) : null}

      {diagnostics.isError ? (
        <div
          aria-live="assertive"
          className="flex flex-col items-start gap-4 rounded-[var(--radius-surface)] border border-destructive/30 bg-destructive/5 p-6"
          role="alert"
        >
          <div>
            <p className="font-medium text-destructive">
              {normalizeIpcError(diagnostics.error)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Tente novamente. Detalhes técnicos permanecem no log local.
            </p>
          </div>
          <Button
            onClick={() => void diagnostics.refetch()}
            size="sm"
            variant="outline"
          >
            Tentar novamente
          </Button>
        </div>
      ) : null}

      {diagnostics.data ? (
        <>
          <Card className="relative overflow-hidden border-primary/15 shadow-sm">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-14 size-64 rounded-full border border-primary/10"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 -right-4 size-44 rounded-full border border-primary/10"
            />
            <CardHeader className="relative flex flex-row items-start justify-between gap-5">
              <div className="space-y-2">
                <p className="technical-label text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
                  Aplicativo
                </p>
                <CardTitle className="text-2xl tracking-[-0.03em]">
                  {diagnostics.data.appName}
                </CardTitle>
                <CardDescription>
                  Versão {diagnostics.data.appVersion}
                </CardDescription>
              </div>
              <Badge
                className="gap-1.5 border-border bg-muted/40 text-muted-foreground"
                variant="outline"
              >
                <ShieldCheck aria-hidden="true" />
                Desktop local
              </Badge>
            </CardHeader>
            <CardContent className="relative grid gap-3 border-t pt-5 sm:grid-cols-2">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
                  <Activity aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <p className="technical-label text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                    Plataforma
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {diagnostics.data.operatingSystem} ·{" "}
                    {diagnostics.data.architecture}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
                  <Database aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <p className="technical-label text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                    SQLite local
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {databaseConnected ? "Conectado" : "Indisponível"}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <StationSection
            isFetching={diagnostics.isFetching}
            onRetry={() => void diagnostics.refetch()}
            station={diagnostics.data.station}
          />

          <div className="grid gap-4 md:grid-cols-2">
            <Card size="sm">
              <CardHeader>
                <CardDescription>Versão do esquema</CardDescription>
                <CardTitle className="technical-label text-xl">
                  {diagnostics.data.database.schemaVersion.toString().padStart(3, "0")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs leading-5 text-muted-foreground">
                  Somente migrations técnicas estão configuradas; não há tabelas
                  de negócio nesta fundação.
                </p>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader>
                <CardDescription>Canal de eventos</CardDescription>
                <CardTitle className="text-xl">
                  {backendEventReceived ? "Backend sinalizou pronto" : "Aguardando evento"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs leading-5 text-muted-foreground">
                  {backendEventReceived
                    ? "O evento local do backend foi recebido."
                    : "Aguarda o evento system:backend-ready do Rust."}
                </p>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </section>
  );
}
