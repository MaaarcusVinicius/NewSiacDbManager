import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eraser, RefreshCw, SearchX } from "lucide-react";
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
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import { MovementCleanupProgressDialog } from "@/features/movement/MovementCleanupProgressDialog";
import {
  analyzeMovementSelection,
  cleanMovementSelection,
  type MovementSelectionEntity,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useToastStore } from "@/stores/toast-store";

interface MovementSelectionPanelProps {
  active: boolean;
  connected: boolean;
  connectionRevision: number;
  onConnectOracle?: (() => void) | undefined;
}

interface SelectionCheckboxProps {
  ariaLabel: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
}

function SelectionCheckbox({
  ariaLabel,
  checked,
  indeterminate = false,
  onChange,
}: SelectionCheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      aria-label={ariaLabel}
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      ref={inputRef}
      type="checkbox"
    />
  );
}

function formatCount(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString("pt-BR") : value || "—";
}

export function MovementSelectionPanel({
  active,
  connected,
  connectionRevision,
  onConnectOracle,
}: MovementSelectionPanelProps) {
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();
  const [preservedTables, setPreservedTables] = useState<string[] | null>(null);
  const [selectionRevision, setSelectionRevision] = useState<number | null>(
    null,
  );
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleaningSummary, setCleaningSummary] = useState<{
    tableNames: string[];
    rowCount: number;
  } | null>(null);

  const selectionQuery = useQuery({
    queryKey: ["movement-selection-analysis", connectionRevision],
    queryFn: analyzeMovementSelection,
    enabled: connected && active,
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    const data = selectionQuery.data;
    if (!data) return;
    if (selectionRevision !== connectionRevision) {
      setPreservedTables(data.defaultPreservedTables);
      setSelectionRevision(connectionRevision);
    }
  }, [connectionRevision, selectionQuery.data, selectionRevision]);

  const defaultPreservedTables = selectionQuery.data?.defaultPreservedTables;
  const effectivePreservedTables = useMemo(
    () => preservedTables ?? defaultPreservedTables ?? [],
    [defaultPreservedTables, preservedTables],
  );
  const preservedSet = useMemo(
    () => new Set(effectivePreservedTables),
    [effectivePreservedTables],
  );

  const deleteCandidates = useMemo(() => {
    const tables = selectionQuery.data?.tables ?? [];
    return tables
      .filter(
        (table) =>
          !preservedSet.has(table.tableName) && Number(table.rowCount) > 0,
      )
      .sort((a, b) => {
        const byRows = (Number(b.rowCount) || 0) - (Number(a.rowCount) || 0);
        return byRows !== 0
          ? byRows
          : a.tableName.localeCompare(b.tableName);
      });
  }, [preservedSet, selectionQuery.data]);

  const deleteTotalRows = useMemo(
    () =>
      deleteCandidates.reduce(
        (total, table) => total + (Number(table.rowCount) || 0),
        0,
      ),
    [deleteCandidates],
  );

  const toggleTable = (
    tableName: string,
    checked: boolean,
    entity?: MovementSelectionEntity,
  ) => {
    setPreservedTables((current) => {
      const base = current ?? effectivePreservedTables;
      if (!checked) {
        if (entity?.primaryTables.includes(tableName)) {
          // Golden rule: unmarking a primary table resets every table of
          // the entity to the default unchecked (delete) state.
          const entityTables = new Set(
            entity.tables.map((table) => table.tableName),
          );
          return base.filter((name) => !entityTables.has(name));
        }
        return base.filter((name) => name !== tableName);
      }
      return [...new Set([...base, tableName])];
    });
  };

  const toggleEntity = (entity: MovementSelectionEntity, checked: boolean) => {
    const names = entity.tables.map((table) => table.tableName);
    setPreservedTables((current) => {
      const base = current ?? effectivePreservedTables;
      if (checked) {
        return [...new Set([...base, ...names])];
      }
      return base.filter((name) => !names.includes(name));
    });
  };

  const handleClean = async () => {
    if (deleteCandidates.length === 0 || isCleaning) return;
    const tableNames = deleteCandidates.map((table) => table.tableName);
    const rowCount = deleteTotalRows;
    setCleaningSummary({ tableNames, rowCount });
    setIsCleaning(true);
    try {
      const result = await cleanMovementSelection(effectivePreservedTables);
      setIsCleaning(false);
      setCleaningSummary(null);
      setIsConfirming(false);
      showToast({
        title: "Tabelas da Seleção limpas",
        description: `${result.deletedRows} linha(s) removida(s) de ${result.cleanedTables} tabela(s).`,
      });
      await selectionQuery.refetch();
      await queryClient.invalidateQueries({
        queryKey: ["movement-cleanup-analysis", connectionRevision],
      });
    } catch (error) {
      setIsConfirming(false);
      showToast({
        title: "Falha na limpeza da Seleção",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsCleaning(false);
      setCleaningSummary(null);
    }
  };

  const data = selectionQuery.data;

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
          <div className="space-y-1">
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Seleção de Entidades
            </p>
            <CardTitle className="text-xl">Entidades preservadas</CardTitle>
            <CardDescription>
              Marque o que deve permanecer intacto no Oracle. O que for
              desmarcado entra na rotina de exclusão.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={!connected || selectionQuery.isFetching}
              onClick={() => void selectionQuery.refetch()}
              size="sm"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={
                  selectionQuery.isFetching
                    ? "animate-spin motion-reduce:animate-none"
                    : ""
                }
              />
              Atualizar consulta
            </Button>
          </div>
        </CardHeader>

        {!connected ? (
          <div
            aria-live="polite"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="status"
          >
            <div>
              <p className="font-medium">Oracle desconectado</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Conecte-se ao Oracle para consultar as entidades da Seleção.
              </p>
            </div>
            <Button onClick={() => onConnectOracle?.()} size="sm">
              Conectar Oracle
            </Button>
          </div>
        ) : selectionQuery.isPending ? (
          <p className="p-8 text-sm text-muted-foreground" role="status">
            Consultando as tabelas do schema conectado…
          </p>
        ) : selectionQuery.isError ? (
          <div
            aria-live="assertive"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="alert"
          >
            <p className="text-sm text-destructive">
              {normalizeIpcError(selectionQuery.error)}
            </p>
            <Button
              onClick={() => void selectionQuery.refetch()}
              size="sm"
              variant="outline"
            >
              Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="space-y-4 p-6 sm:p-8">
            {data?.entities.map((entity) => {
              const checkedCount = entity.tables.filter((table) =>
                preservedSet.has(table.tableName),
              ).length;
              const allChecked =
                entity.tables.length > 0 &&
                checkedCount === entity.tables.length;
              const someChecked = checkedCount > 0;

              return (
                <div
                  className="overflow-hidden rounded-[var(--radius-surface)] border border-border/70"
                  key={entity.id}
                >
                  <div className="flex items-center gap-3 border-b border-border/70 bg-muted/30 px-4 py-3">
                    <SelectionCheckbox
                      ariaLabel={`Preservar ${entity.label}`}
                      checked={allChecked}
                      indeterminate={someChecked && !allChecked}
                      onChange={(checked) => toggleEntity(entity, checked)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{entity.label}</p>
                      <p className="text-xs text-muted-foreground">
                        Marcadas ficam intactas; desmarcadas entram na prévia
                        de exclusão.
                      </p>
                    </div>
                    <Badge variant="secondary">
                      {checkedCount}/{entity.tables.length} preservadas
                    </Badge>
                  </div>
                  {entity.tables.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">
                      Nenhuma tabela do catálogo foi encontrada no schema
                      conectado.
                    </p>
                  ) : (
                    <ul className="grid gap-1 p-3 sm:grid-cols-2">
                      {entity.tables.map((table) => (
                        <li key={table.tableName}>
                          <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-sm hover:bg-muted/40">
                            <input
                              aria-label={`Preservar tabela ${table.tableName}`}
                              checked={preservedSet.has(table.tableName)}
                              onChange={(event) =>
                                toggleTable(
                                  table.tableName,
                                  event.target.checked,
                                  entity,
                                )
                              }
                              type="checkbox"
                            />
                            <span className="font-mono">
                              {table.tableName}
                            </span>
                            <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                              {formatCount(table.rowCount)}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {connected && data ? (
        <Card className="overflow-hidden">
          <CardHeader>
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Prévia do delete
            </p>
            <CardTitle className="text-xl">Tabelas não relacionadas</CardTitle>
            <CardDescription>
              Tabelas do schema conectado fora das preservadas. A exclusão só
              ocorre após a confirmação.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-surface)] border border-border/70 bg-muted/40 px-4 py-3 text-sm"
              role="status"
            >
              <span>
                Preservadas:{" "}
                <strong className="tabular-nums">
                  {effectivePreservedTables.length}
                </strong>
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                |
              </span>
              <span>
                A excluir:{" "}
                <strong className="tabular-nums">
                  {deleteCandidates.length}
                </strong>
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                |
              </span>
              <span>
                Total de linhas:{" "}
                <strong className="tabular-nums">
                  {deleteTotalRows.toLocaleString("pt-BR")}
                </strong>
              </span>
            </div>

            {deleteCandidates.length === 0 ? (
              <p
                aria-live="polite"
                className="flex items-center gap-2 rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
                role="status"
              >
                <SearchX aria-hidden="true" className="size-4 shrink-0" />
                Nenhuma tabela fora das preservadas com linhas para excluir.
              </p>
            ) : (
              <>
                <div className="max-h-[340px] overflow-auto rounded-[var(--radius-surface)] [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-card [&_thead_th]:z-10">
                  <DataGrid aria-label="Tabelas a excluir na Seleção">
                    <thead>
                      <tr>
                        <th scope="col">Tabela a excluir</th>
                        <th className="text-right" scope="col">
                          QTD LINHAS
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {deleteCandidates.map((table) => (
                        <tr key={table.tableName}>
                          <td className="font-medium">{table.tableName}</td>
                          <td className="text-right tabular-nums">
                            {formatCount(table.rowCount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </DataGrid>
                </div>

                <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
                  <Button
                    disabled={deleteCandidates.length === 0 || isCleaning}
                    onClick={() => setIsConfirming(true)}
                    type="button"
                    variant="destructive"
                  >
                    <Eraser aria-hidden="true" />
                    Limpar tabelas da Seleção
                  </Button>
                  <p className="text-sm text-muted-foreground" role="status">
                    {deleteCandidates.length} tabela(s) ·{" "}
                    {deleteTotalRows.toLocaleString("pt-BR")} linha(s)
                  </p>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {isCleaning && cleaningSummary ? (
        <MovementCleanupProgressDialog
          rowCount={cleaningSummary.rowCount}
          tableNames={cleaningSummary.tableNames}
        />
      ) : isConfirming ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Executar delete"
          description={`Deseja realmente excluir ${deleteCandidates.length} tabela(s) e remover aproximadamente ${deleteTotalRows.toLocaleString("pt-BR")} linha(s) das tabelas não preservadas? Esta ação é irreversível e será auditada.`}
          onCancel={() => !isCleaning && setIsConfirming(false)}
          onConfirm={() => void handleClean()}
          title="Limpar tabelas da Seleção"
        />
      ) : null}
    </>
  );
}
