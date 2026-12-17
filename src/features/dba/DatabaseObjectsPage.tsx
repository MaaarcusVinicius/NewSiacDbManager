import { useState } from "react";
import { Eye, RefreshCw, ToggleLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import {
  previewDatabaseObjects,
  setDatabaseObjectsEnabled,
  type DatabaseObjectsPreview,
  type DatabaseObjectsSetResult,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import {
  listenDatabaseObjectsProgress,
  type DatabaseObjectsProgressEvent,
} from "@/infrastructure/tauri/events";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useToastStore } from "@/stores/toast-store";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DatabaseObjectsProgressDialog } from "./components/DatabaseObjectsProgressDialog";

function initialProgress(enabled: boolean): DatabaseObjectsProgressEvent {
  return {
    enabled,
    total: 0,
    processed: 0,
    succeededCount: 0,
    failedCount: 0,
  };
}

interface DatabaseObjectsPageProps {
  onConnectOracle?: (() => void) | undefined;
}

function StatusBadge({ status }: { status: string }) {
  return status === "ENABLED" ? (
    <Badge variant="secondary">ENABLED</Badge>
  ) : (
    <Badge variant="outline">DISABLED</Badge>
  );
}

export function DatabaseObjectsPage({
  onConnectOracle,
}: DatabaseObjectsPageProps) {
  const connection = useOracleSessionStore((state) => state.connection);
  const showToast = useToastStore((state) => state.showToast);
  const connected = connection !== null;

  const [preview, setPreview] = useState<DatabaseObjectsPreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [confirmingEnabled, setConfirmingEnabled] = useState<boolean | null>(
    null,
  );
  const [isExecuting, setIsExecuting] = useState(false);
  const [progress, setProgress] =
    useState<DatabaseObjectsProgressEvent | null>(null);
  const [result, setResult] = useState<DatabaseObjectsSetResult | null>(null);

  const loadPreview = async () => {
    if (!connected || isLoading) return;
    setIsLoading(true);
    try {
      setPreview(await previewDatabaseObjects());
    } catch (error) {
      setPreview(null);
      showToast({
        title: "Falha ao carregar objetos do banco",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSetEnabled = async (enabled: boolean) => {
    if (isExecuting) return;
    setIsExecuting(true);
    setConfirmingEnabled(null);
    setProgress(initialProgress(enabled));
    let unlisten: (() => void) | undefined;
    try {
      try {
        unlisten = await listenDatabaseObjectsProgress((event) => {
          if (event.enabled === enabled) {
            setProgress(event);
          }
        });
      } catch {
        // Sem listener de progresso a operação continua e o resultado final
        // continua sendo exibido normalmente.
      }
      const outcome = await setDatabaseObjectsEnabled(enabled);
      unlisten?.();
      unlisten = undefined;
      setProgress(null);
      setResult(outcome);
      showToast({
        title: enabled
          ? "Objetos do banco ativados"
          : "Objetos do banco desativados",
        description: `${outcome.succeededCount} objeto(s) ${enabled ? "ativado(s)" : "desativado(s)"}${outcome.failedCount > 0 ? `, ${outcome.failedCount} com falha (detalhes abaixo)` : ""}.`,
        variant: outcome.failedCount > 0 ? "destructive" : "default",
      });
      await loadPreview();
    } catch (error) {
      setConfirmingEnabled(null);
      showToast({
        title: "Falha ao alterar objetos do banco",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      unlisten?.();
      setProgress(null);
      setIsExecuting(false);
    }
  };

  const enabledTriggers =
    preview?.triggers.filter((trigger) => trigger.status === "ENABLED")
      .length ?? 0;
  const disabledTriggers =
    preview?.triggers.filter((trigger) => trigger.status !== "ENABLED")
      .length ?? 0;
  const enabledConstraints =
    preview?.constraints.filter((constraint) => constraint.status === "ENABLED")
      .length ?? 0;
  const disabledConstraints =
    preview?.constraints.filter(
      (constraint) => constraint.status !== "ENABLED",
    ).length ?? 0;
  const canDisable = (enabledTriggers + enabledConstraints) > 0;
  const canEnable = (disabledTriggers + disabledConstraints) > 0;
  const failedItems = result?.items.filter((item) => !item.success) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Objetos do banco
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ativa ou desativa triggers e constraints do schema conectado. A
          desativação é reversível pela ativação.
        </p>
      </div>

      {!connected ? (
        <Card>
          <div
            aria-live="polite"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="status"
          >
            <div>
              <p className="font-medium">Oracle desconectado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Conecte-se ao Oracle para listar os objetos do banco.
              </p>
            </div>
            <Button onClick={() => onConnectOracle?.()} size="sm">
              Conectar Oracle
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
            <div className="space-y-1">
              <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                Dados / Oracle / Objetos
              </p>
              <CardTitle className="flex items-center gap-2 text-xl">
                <ToggleLeft aria-hidden="true" className="size-5" />
                Triggers e constraints
              </CardTitle>
              <CardDescription>
                Objetos do usuário conectado, com o estado atual. Alterações
                de DDL não têm rollback: cada objeto reporta seu resultado.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={isLoading || isExecuting}
                onClick={() => void loadPreview()}
                size="sm"
                variant="outline"
              >
                <Eye aria-hidden="true" className="size-4" />
                {isLoading ? "Carregando…" : "Carregar objetos"}
              </Button>
              <Button
                disabled={!preview || !canEnable || isExecuting}
                onClick={() => setConfirmingEnabled(true)}
                size="sm"
                type="button"
                variant="outline"
              >
                Ativar objetos
              </Button>
              <Button
                disabled={!preview || !canDisable || isExecuting}
                onClick={() => setConfirmingEnabled(false)}
                size="sm"
                type="button"
                variant="destructive"
              >
                Desativar objetos
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6 p-6">
            {isLoading ? (
              <p aria-live="polite" className="text-sm text-muted-foreground">
                Carregando objetos do banco…
              </p>
            ) : !preview ? (
              <p aria-live="polite" className="text-sm text-muted-foreground">
                Nenhum objeto carregado. Clique em “Carregar objetos”.
              </p>
            ) : (
              <>
                <div
                  aria-live="polite"
                  className="flex flex-wrap gap-2 text-sm"
                >
                  <Badge variant="secondary">
                    Triggers ativas: {enabledTriggers}
                  </Badge>
                  <Badge variant="outline">
                    Triggers desativadas: {disabledTriggers}
                  </Badge>
                  <Badge variant="secondary">
                    Constraints ativas: {enabledConstraints}
                  </Badge>
                  <Badge variant="outline">
                    Constraints desativadas: {disabledConstraints}
                  </Badge>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-medium">
                    Triggers ({preview.triggers.length})
                  </h3>
                  {preview.triggers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma trigger no schema conectado.
                    </p>
                  ) : (
                    <div className="max-h-64 overflow-auto">
                      <DataGrid
                        aria-label="Triggers do schema conectado"
                        className="min-w-[420px]"
                      >
                        <thead>
                          <tr>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Trigger
                            </th>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.triggers.map((trigger) => (
                            <tr key={trigger.name}>
                              <td className="technical-label text-xs">
                                {trigger.name}
                              </td>
                              <td>
                                <StatusBadge status={trigger.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </DataGrid>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-medium">
                    Constraints ({preview.constraints.length})
                  </h3>
                  {preview.constraints.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma constraint no schema conectado.
                    </p>
                  ) : (
                    <div className="max-h-64 overflow-auto">
                      <DataGrid
                        aria-label="Constraints do schema conectado"
                        className="min-w-[620px]"
                      >
                        <thead>
                          <tr>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Constraint
                            </th>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Tabela
                            </th>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Tipo
                            </th>
                            <th
                              className="technical-label text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
                              scope="col"
                            >
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.constraints.map((constraint) => (
                            <tr
                              key={`${constraint.tableName}.${constraint.name}`}
                            >
                              <td className="technical-label text-xs">
                                {constraint.name}
                              </td>
                              <td className="technical-label text-xs">
                                {constraint.tableName}
                              </td>
                              <td className="technical-label text-xs">
                                {constraint.constraintType}
                              </td>
                              <td>
                                <StatusBadge status={constraint.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </DataGrid>
                    </div>
                  )}
                </div>
              </>
            )}

            {result ? (
              <div className="space-y-3" aria-live="polite">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Última operação: {result.succeededCount} objeto(s) com
                  sucesso
                  {result.failedCount > 0
                    ? `, ${result.failedCount} com falha`
                    : ""}
                  .
                </p>
                {failedItems.length > 0 ? (
                  <ul className="space-y-2">
                    {failedItems.map((item) => (
                      <li
                        key={`${item.kind}.${item.tableName ?? ""}.${item.name}`}
                        className="text-sm"
                      >
                        <span className="technical-label text-xs">
                          {item.kind === "trigger" ? "Trigger" : "Constraint"}{" "}
                          {item.name}
                          {item.tableName ? ` (${item.tableName})` : ""}
                        </span>
                        {item.oracleError ? (
                          <pre className="mt-1 rounded-[var(--radius-control)] border border-border bg-muted/50 p-3 text-xs whitespace-pre-wrap break-words">
                            {item.oracleError.code
                              ? `Código Oracle: ${item.oracleError.code}\n`
                              : ""}
                            Mensagem original do Oracle:
                            {"\n"}
                            {item.oracleError.message}
                          </pre>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {confirmingEnabled !== null ? (
        <ConfirmDialog
          destructive={!confirmingEnabled}
          title={
            confirmingEnabled ? "Ativar objetos do banco" : "Desativar objetos do banco"
          }
          description={
            confirmingEnabled
              ? `DESEJA REALMENTE ATIVAR ${disabledTriggers + disabledConstraints} OBJETO(S) DO BANCO? Triggers e constraints desativadas voltarão a valer.`
              : `DESEJA REALMENTE DESATIVAR ${enabledTriggers + enabledConstraints} OBJETO(S) DO BANCO? ESTE PROCEDIMENTO É REVERSÍVEL pela opção Ativar objetos.`
          }
          confirmLabel={
            isExecuting
              ? confirmingEnabled
                ? "Ativando…"
                : "Desativando…"
              : confirmingEnabled
                ? "Ativar objetos"
                : "Desativar objetos"
          }
          cancelLabel="Cancelar"
          onCancel={() => !isExecuting && setConfirmingEnabled(null)}
          onConfirm={() => void handleSetEnabled(confirmingEnabled)}
        />
      ) : null}

      {progress ? (
        <DatabaseObjectsProgressDialog
          enabled={progress.enabled}
          failedCount={progress.failedCount}
          processed={progress.processed}
          succeededCount={progress.succeededCount}
          total={progress.total}
        />
      ) : null}
    </div>
  );
}
