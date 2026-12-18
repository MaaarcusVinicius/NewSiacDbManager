import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Eraser,
  RefreshCw,
  SearchX,
  ShieldPlus,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/dba/components/ConfirmDialog";
import { AddProtectedTablesDialog } from "@/features/movement/AddProtectedTablesDialog";
import { MovementCleanupProgressDialog } from "@/features/movement/MovementCleanupProgressDialog";
import { MovementSelectionPanel } from "@/features/movement/MovementSelectionPanel";
import {
  addMovementProtectedTables,
  analyzeMovementCleanup,
  cleanMovementTables,
  removeMovementProtectedTables,
} from "@/infrastructure/tauri/commands";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { useToastStore } from "@/stores/toast-store";

interface MovementHistoryPageProps {
  onOpenFinancial?: (() => void) | undefined;
  onConnectOracle?: (() => void) | undefined;
}

function formatCount(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString("pt-BR") : value || "—";
}

const MOVEMENT_TABS = [
  { id: "selection", label: "Seleção" },
  { id: "custom", label: "Personalizada" },
] as const;

type MovementTabId = (typeof MOVEMENT_TABS)[number]["id"];

export function MovementHistoryPage({
  onOpenFinancial,
  onConnectOracle,
}: MovementHistoryPageProps) {
  const connection = useOracleSessionStore((state) => state.connection);
  const connectionRevision = useOracleSessionStore(
    (state) => state.connectionRevision,
  );
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();
  const connected = connection !== null;

  const [activeTab, setActiveTab] = useState<MovementTabId>("selection");
  const [focusedTab, setFocusedTab] = useState<MovementTabId>("selection");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [search, setSearch] = useState("");
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleaningSummary, setCleaningSummary] = useState<{
    tableNames: string[];
    rowCount: number;
  } | null>(null);
  const [isAddProtectedOpen, setIsAddProtectedOpen] = useState(false);
  // Tables moved protected -> deletable this session (legacy TIPO_ITEM
  // "PERSONALIZADA"): rendered yellow and pinned on top of the deletable
  // list. Reset whenever the Oracle session changes.
  const [movedToDeletable, setMovedToDeletable] = useState<string[]>([]);
  const [movingTable, setMovingTable] = useState<string | null>(null);

  const invalidateSelectionAnalysis = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: ["movement-selection-analysis", connectionRevision],
      exact: true,
    });
  }, [connectionRevision, queryClient]);

  const selectTab = useCallback(
    (tabId: MovementTabId) => {
      setActiveTab(tabId);
      setFocusedTab(tabId);
      if (tabId !== activeTab && connected) {
        void queryClient.invalidateQueries({
          queryKey: [
            tabId === "selection"
              ? "movement-selection-analysis"
              : "movement-cleanup-analysis",
            connectionRevision,
          ],
          exact: true,
        });
      }
    },
    [activeTab, connected, connectionRevision, queryClient],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number;

      switch (event.key) {
        case "ArrowRight":
          nextIndex = (currentIndex + 1) % MOVEMENT_TABS.length;
          break;
        case "ArrowLeft":
          nextIndex =
            (currentIndex - 1 + MOVEMENT_TABS.length) % MOVEMENT_TABS.length;
          break;
        case "Home":
          nextIndex = 0;
          break;
        case "End":
          nextIndex = MOVEMENT_TABS.length - 1;
          break;
        default:
          return;
      }

      const nextTab = MOVEMENT_TABS[nextIndex];
      if (!nextTab) {
        return;
      }

      event.preventDefault();
      setFocusedTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    },
    [],
  );

  useEffect(() => {
    setMovedToDeletable([]);
  }, [connectionRevision]);

  const analysisQuery = useQuery({
    queryKey: ["movement-cleanup-analysis", connectionRevision],
    queryFn: analyzeMovementCleanup,
    enabled: connected && activeTab === "custom",
    retry: false,
    staleTime: 0,
  });

  const analysis = analysisQuery.data;
  const customProtectedTables = useMemo(
    () => new Set(analysis?.customProtectedTables ?? []),
    [analysis],
  );
  // Yellow/pinned sources: tables moved this session on the client plus
  // reserved tables suspended on the backend (survives re-analysis).
  const movedToDeletableSet = useMemo(
    () =>
      new Set([
        ...movedToDeletable,
        ...(analysis?.suspendedReservedTables ?? []),
      ]),
    [analysis, movedToDeletable],
  );
  const pinnedDeletableOrder = useMemo(
    () => [
      ...movedToDeletable,
      ...(analysis?.suspendedReservedTables ?? []).filter(
        (name) => !movedToDeletable.includes(name),
      ),
    ],
    [analysis, movedToDeletable],
  );

  // Legacy layout: protected list shows the session-custom tables first
  // (blue), then the fixed reserved ones (green).
  const protectedDisplay = useMemo(() => {
    const all = analysis?.protectedTables ?? [];
    const customs = (analysis?.customProtectedTables ?? []).filter((name) =>
      all.includes(name),
    );
    const reserved = all.filter((name) => !customProtectedTables.has(name));
    return [...customs, ...reserved].map((name) => ({
      tableName: name,
      custom: customProtectedTables.has(name),
    }));
  }, [analysis, customProtectedTables]);

  const deletableTables = useMemo(
    () =>
      (analysis?.tables ?? []).filter(
        (table) => !table.protectedTable && Number(table.rowCount) > 0,
      ),
    [analysis],
  );

  // Deletable side ordered by descending row count (legacy
  // `ORDER BY QTD_LINHAS DESC`); tables moved from the protected side this
  // session are pinned on top in move order (yellow), as in the legacy grid.
  const visibleDeletableTables = useMemo(() => {
    const sorted = [...deletableTables].sort((a, b) => {
      const byRows = (Number(b.rowCount) || 0) - (Number(a.rowCount) || 0);
      return byRows !== 0
        ? byRows
        : a.tableName.localeCompare(b.tableName);
    });
    const term = search.trim().toUpperCase();
    const filtered = term
      ? sorted.filter((table) => table.tableName.includes(term))
      : sorted;
    const pinned = pinnedDeletableOrder
      .map((name) => filtered.find((table) => table.tableName === name))
      .filter((table) => table !== undefined);
    const rest = filtered.filter(
      (table) => !movedToDeletableSet.has(table.tableName),
    );
    return [...pinned, ...rest];
  }, [deletableTables, pinnedDeletableOrder, movedToDeletableSet, search]);

  const deletableTotalRows = useMemo(
    () =>
      deletableTables.reduce(
        (total, table) => total + (Number(table.rowCount) || 0),
        0,
      ),
    [deletableTables],
  );

  const selectedDeletable = deletableTables.filter((table) =>
    selectedTables.includes(table.tableName),
  );
  const selectedRowCount = selectedDeletable.reduce(
    (total, table) => total + (Number(table.rowCount) || 0),
    0,
  );

  const toggleTable = (tableName: string, checked: boolean) => {
    setSelectedTables((current) =>
      checked
        ? [...new Set([...current, tableName])]
        : current.filter((name) => name !== tableName),
    );
  };

  const toggleAllVisible = (checked: boolean) => {
    setSelectedTables((current) => {
      const visibleNames = visibleDeletableTables.map((table) => table.tableName);
      if (!checked) {
        return current.filter((name) => !visibleNames.includes(name));
      }
      return [...new Set([...current, ...visibleNames])];
    });
  };

  const allVisibleSelected =
    visibleDeletableTables.length > 0 &&
    visibleDeletableTables.every((table) =>
      selectedTables.includes(table.tableName),
    );

  const handleClean = async () => {
    if (selectedDeletable.length === 0 || isCleaning) return;
    const tableNames = selectedDeletable.map((table) => table.tableName);
    setCleaningSummary({ tableNames, rowCount: selectedRowCount });
    setIsCleaning(true);
    try {
      const result = await cleanMovementTables(tableNames);
      setIsCleaning(false);
      setCleaningSummary(null);
      setSelectedTables([]);
      setIsConfirming(false);
      showToast({
        title: "Movimentação limpa",
        description: `${result.deletedRows} linha(s) removida(s) de ${result.cleanedTables} tabela(s).`,
      });
      await analysisQuery.refetch();
      invalidateSelectionAnalysis();
    } catch (error) {
      setIsConfirming(false);
      showToast({
        title: "Falha na limpeza da movimentação",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsCleaning(false);
      setCleaningSummary(null);
    }
  };

  const handleAddProtectedTables = async (tableNames: string[]) => {
    const result = await addMovementProtectedTables(tableNames);
    await analysisQuery.refetch();
    invalidateSelectionAnalysis();
    showToast({
      title: "Tabelas protegidas atualizadas",
      description:
        result.addedCount > 0
          ? `${result.addedCount} tabela(s) adicionada(s) à lista protegida desta sessão.`
          : "Nenhuma tabela nova foi adicionada (duplicadas ou já reservadas).",
    });
  };

  // Legacy double-click: deletable -> protected (blue/personalizada).
  const handleMoveToProtected = async (tableName: string) => {
    if (movingTable) return;
    setMovingTable(tableName);
    try {
      const result = await addMovementProtectedTables([tableName]);
      setSelectedTables((current) =>
        current.filter((name) => name !== tableName),
      );
      setMovedToDeletable((current) =>
        current.filter((name) => name !== tableName),
      );
      await analysisQuery.refetch();
      invalidateSelectionAnalysis();
      showToast({
        title: "Tabela movida para protegidas",
        description:
          result.addedCount > 0
            ? `${tableName} agora está na lista protegida desta sessão.`
            : `${tableName} já estava protegida.`,
      });
    } catch (error) {
      showToast({
        title: "Falha ao mover para protegidas",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setMovingTable(null);
    }
  };

  // Legacy double-click: protected -> deletable (yellow). Custom tables
  // leave the custom list; reserved tables are suspended for this session
  // only (reconnecting restores their protection).
  const handleMoveToDeletable = async (tableName: string) => {
    if (movingTable) return;
    setMovingTable(tableName);
    try {
      const result = await removeMovementProtectedTables([tableName]);
      setMovedToDeletable((current) => [
        tableName,
        ...current.filter((name) => name !== tableName),
      ]);
      await analysisQuery.refetch();
      invalidateSelectionAnalysis();
      showToast({
        title: "Tabela movida para deletáveis",
        description:
          result.removedCount > 0
            ? `${tableName} voltou para as deletáveis nesta sessão.`
            : `${tableName} já não estava protegida.`,
      });
    } catch (error) {
      showToast({
        title: "Falha ao mover para deletáveis",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setMovingTable(null);
    }
  };

  return (
    <section aria-labelledby="movement-history-title" className="space-y-6">
      <header className="max-w-3xl space-y-3">
        <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
          Movimento / Movimentação
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
            id="movement-history-title"
          >
            Movimentação
          </h1>
          <Badge variant="secondary">Schema conectado</Badge>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Analise as tabelas do schema Oracle conectado, revise as protegidas
          e selecione somente as deletáveis que devem ser limpas.
        </p>
      </header>

      <div
        aria-label="Modos de exclusão de movimento"
        aria-orientation="horizontal"
        className="flex flex-wrap gap-1 border-b border-border pb-2"
        role="tablist"
      >
        {MOVEMENT_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;

          return (
            <Button
              aria-controls={`movement-tab-panel-${tab.id}`}
              aria-selected={selected}
              className={`min-w-0 ${selected ? "movement-tab-selected" : ""}`}
              id={`movement-tab-${tab.id}`}
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              onFocus={() => setFocusedTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              role="tab"
              size="sm"
              tabIndex={focusedTab === tab.id ? 0 : -1}
              type="button"
              variant={selected ? "secondary" : "ghost"}
            >
              {tab.label}
            </Button>
          );
        })}
      </div>

      <div
        aria-labelledby="movement-tab-selection"
        className="min-h-[18rem] space-y-6"
        hidden={activeTab !== "selection"}
        id="movement-tab-panel-selection"
        role="tabpanel"
        tabIndex={0}
      >
        <MovementSelectionPanel
          active={activeTab === "selection"}
          connected={connected}
          connectionRevision={connectionRevision}
          onConnectOracle={onConnectOracle}
        />
      </div>

      <div
        aria-labelledby="movement-tab-custom"
        className="space-y-6"
        hidden={activeTab !== "custom"}
        id="movement-tab-panel-custom"
        role="tabpanel"
        tabIndex={0}
      >
        {activeTab === "custom" ? (
          <>
            <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 border-b border-border/70">
          <div className="space-y-1">
            <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
              Análise de Tabelas
            </p>
            <CardTitle className="text-xl">Tabelas com dados</CardTitle>
            <CardDescription>
              As tabelas protegidas nunca são oferecidas para limpeza.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={!connected || analysisQuery.isFetching}
              onClick={() => {
                void analysisQuery.refetch();
                invalidateSelectionAnalysis();
              }}
              size="sm"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={analysisQuery.isFetching ? "animate-spin motion-reduce:animate-none" : ""}
              />
              Analisar tabelas
            </Button>
            <Button
              disabled={!connected || analysisQuery.isFetching}
              onClick={() => setIsAddProtectedOpen(true)}
              size="sm"
              variant="outline"
            >
              <ShieldPlus aria-hidden="true" />
              Add Lista Protegida
            </Button>
            <Button onClick={() => onOpenFinancial?.()} size="sm" variant="ghost">
              Abrir Financeiro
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
                Conecte-se ao Oracle para analisar as tabelas da movimentação.
              </p>
            </div>
            <Button onClick={() => onConnectOracle?.()} size="sm">
              Conectar Oracle
            </Button>
          </div>
        ) : analysisQuery.isPending ? (
          <p className="p-8 text-sm text-muted-foreground" role="status">
            Analisando as tabelas do schema conectado…
          </p>
        ) : analysisQuery.isError ? (
          <div
            aria-live="assertive"
            className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
            role="alert"
          >
            <p className="text-sm text-destructive">
              {normalizeIpcError(analysisQuery.error)}
            </p>
            <Button
              onClick={() => void analysisQuery.refetch()}
              size="sm"
              variant="outline"
            >
              Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="space-y-5 p-6 sm:p-8">
            <div
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-surface)] border border-border/70 bg-muted/40 px-4 py-3 text-sm"
              role="status"
            >
              <span>
                Tabelas protegidas:{" "}
                <strong className="tabular-nums">
                  {protectedDisplay.length}
                </strong>
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                |
              </span>
              <span>
                Tabelas deletáveis:{" "}
                <strong className="tabular-nums">
                  {deletableTables.length}
                </strong>
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                |
              </span>
              <span>
                Total de linhas:{" "}
                <strong className="tabular-nums">
                  {deletableTotalRows.toLocaleString("pt-BR")}
                </strong>
              </span>
            </div>

            <p className="text-xs text-muted-foreground" role="status">
              Duplo clique em uma linha move a tabela para o outro lado.
              Proteger/desproteger vale só nesta sessão: ao reconectar, as
              reservadas voltam à proteção integral.
            </p>

            <div className="grid items-start gap-6 xl:grid-cols-2">
              <section
                aria-labelledby="movement-protected-title"
                className="min-w-0 space-y-2"
              >
                <h3
                  className="text-sm font-semibold"
                  id="movement-protected-title"
                >
                  Lista de Tabelas Protegidas
                </h3>
                <div className="max-h-[480px] overflow-auto rounded-[var(--radius-surface)] [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-card [&_thead_th]:z-10">
                  <DataGrid
                    aria-label="Tabelas protegidas"
                    className="min-w-[340px]"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Tabela protegida</th>
                        <th scope="col">Origem</th>
                        <th scope="col">
                          <span className="sr-only">Mover</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {protectedDisplay.map(({ tableName, custom }) => (
                        <tr
                          key={tableName}
                          className={
                            custom
                              ? "bg-[color-mix(in_srgb,var(--accent)_30%,transparent)]"
                              : "bg-[color-mix(in_srgb,var(--success)_13%,transparent)]"
                          }
                          onDoubleClick={() =>
                            void handleMoveToDeletable(tableName)
                          }
                          title="Duplo clique: mover para deletáveis (só nesta sessão)"
                        >
                          <td
                            className={
                              custom ? "font-semibold" : "font-medium"
                            }
                          >
                            {tableName}
                          </td>
                          <td>
                            <Badge variant={custom ? "outline" : "secondary"}>
                              {custom ? "Personalizada" : "Sistema"}
                            </Badge>
                          </td>
                          <td>
                            <Button
                              aria-label={`Mover ${tableName} para deletáveis`}
                              disabled={movingTable !== null}
                              onClick={() =>
                                void handleMoveToDeletable(tableName)
                              }
                              onDoubleClick={(event) =>
                                event.stopPropagation()
                              }
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <ArrowRight aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </DataGrid>
                </div>
              </section>

              <section
                aria-labelledby="movement-deletable-title"
                className="min-w-0 space-y-2"
              >
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <h3
                    className="text-sm font-semibold"
                    id="movement-deletable-title"
                  >
                    Lista de Tabelas - Remover Dados
                  </h3>
                  <div className="space-y-1">
                    <Label
                      className="sr-only"
                      htmlFor="movement-table-search"
                    >
                      Buscar tabela deletável
                    </Label>
                    <Input
                      id="movement-table-search"
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Buscar tabela deletável"
                      value={search}
                    />
                  </div>
                </div>

                {deletableTables.length === 0 ? (
                  <p
                    aria-live="polite"
                    className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
                    role="status"
                  >
                    Nenhuma tabela deletável com linhas foi encontrada no
                    schema conectado.
                  </p>
                ) : visibleDeletableTables.length === 0 ? (
                  <p
                    aria-live="polite"
                    className="flex items-center gap-2 rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
                    role="status"
                  >
                    <SearchX aria-hidden="true" className="size-4 shrink-0" />
                    Nenhuma tabela deletável corresponde à busca.
                  </p>
                ) : (
                  <div className="max-h-[480px] overflow-auto rounded-[var(--radius-surface)] [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-card [&_thead_th]:z-10">
                    <DataGrid
                      aria-label="Tabelas deletáveis"
                      className="min-w-[440px]"
                    >
                      <thead>
                        <tr>
                          <th scope="col">
                            <input
                              aria-label="Selecionar tabelas visíveis"
                              checked={allVisibleSelected}
                              onChange={(event) =>
                                toggleAllVisible(event.target.checked)
                              }
                              type="checkbox"
                            />
                          </th>
                          <th scope="col">Tabela</th>
                          <th className="text-right" scope="col">
                            QTD LINHAS
                          </th>
                          <th scope="col">
                            <span className="sr-only">Mover</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleDeletableTables.map((table) => {
                          const moved = movedToDeletableSet.has(
                            table.tableName,
                          );
                          return (
                            <tr
                              key={table.tableName}
                              className={
                                moved
                                  ? "bg-[color-mix(in_srgb,var(--warning)_32%,transparent)]"
                                  : "bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)]"
                              }
                              onDoubleClick={() =>
                                void handleMoveToProtected(table.tableName)
                              }
                              title="Duplo clique: mover para protegidas"
                            >
                              <td
                                onDoubleClick={(event) =>
                                  event.stopPropagation()
                                }
                              >
                                <input
                                  aria-label={`Selecionar tabela ${table.tableName}`}
                                  checked={selectedTables.includes(
                                    table.tableName,
                                  )}
                                  onChange={(event) =>
                                    toggleTable(
                                      table.tableName,
                                      event.target.checked,
                                    )
                                  }
                                  type="checkbox"
                                />
                              </td>
                              <td
                                className={
                                  moved ? "font-semibold" : "font-medium"
                                }
                              >
                                {table.tableName}
                              </td>
                              <td className="text-right tabular-nums">
                                {formatCount(table.rowCount)}
                              </td>
                              <td>
                                <Button
                                  aria-label={`Mover ${table.tableName} para protegidas`}
                                  disabled={movingTable !== null}
                                  onClick={() =>
                                    void handleMoveToProtected(table.tableName)
                                  }
                                  onDoubleClick={(event) =>
                                    event.stopPropagation()
                                  }
                                  size="sm"
                                  type="button"
                                  variant="ghost"
                                >
                                  <ArrowLeft aria-hidden="true" />
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </DataGrid>
                  </div>
                )}
              </section>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
              <Button
                disabled={selectedDeletable.length === 0 || isCleaning}
                onClick={() => setIsConfirming(true)}
                type="button"
                variant="destructive"
              >
                <Eraser aria-hidden="true" />
                Limpar movimentação selecionada
              </Button>
              <p className="text-sm text-muted-foreground" role="status">
                {selectedDeletable.length} tabela(s) selecionada(s) ·{" "}
                {selectedRowCount.toLocaleString("pt-BR")} linha(s)
              </p>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <AlertTriangle aria-hidden="true" className="size-4 text-warning" />
            <CardTitle className="text-xl">Atenção</CardTitle>
          </div>
          <CardDescription>
            A limpeza remove todas as linhas das tabelas selecionadas no
            schema conectado. Não use o TRUNCATE legado: esta implementação
            usa DELETE transacional, confirmação e auditoria.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-6 text-muted-foreground">
          <p>
            Confira a contagem antes de confirmar. Tabelas protegidas são
            excluídas da seleção no backend, mesmo se forem enviadas pela
            interface.
          </p>
          <p>
            Se uma tabela falhar, a transação inteira é revertida e o erro
            Oracle original é exibido para diagnóstico.
          </p>
          <p>
            Duplo clique move a tabela entre as listas: a protegida movida
            para deletáveis fica amarela e no topo; a deletável movida para
            protegidas fica azul. Proteger/desproteger vale somente nesta
            sessão: ao reconectar, as reservadas voltam à proteção integral
            e as personalizadas são limpas.
          </p>
        </CardContent>
      </Card>
          </>
        ) : null}
      </div>

      {isCleaning && cleaningSummary ? (
        <MovementCleanupProgressDialog
          rowCount={cleaningSummary.rowCount}
          tableNames={cleaningSummary.tableNames}
        />
      ) : isConfirming ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Limpar movimentação"
          description={`Deseja realmente limpar ${selectedDeletable.length} tabela(s) e remover aproximadamente ${selectedRowCount.toLocaleString("pt-BR")} linha(s) do schema conectado? Esta ação é irreversível e será auditada.`}
          onCancel={() => !isCleaning && setIsConfirming(false)}
          onConfirm={() => void handleClean()}
          title="Limpar movimentação"
        />
      ) : null}

      {isAddProtectedOpen ? (
        <AddProtectedTablesDialog
          onClose={() => setIsAddProtectedOpen(false)}
          onConfirm={handleAddProtectedTables}
        />
      ) : null}
    </section>
  );
}
