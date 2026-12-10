import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Eraser,
  RefreshCw,
  SearchX,
  ShieldPlus,
  Trash2,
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

export function MovementHistoryPage({
  onOpenFinancial,
  onConnectOracle,
}: MovementHistoryPageProps) {
  const connection = useOracleSessionStore((state) => state.connection);
  const connectionRevision = useOracleSessionStore(
    (state) => state.connectionRevision,
  );
  const showToast = useToastStore((state) => state.showToast);
  const connected = connection !== null;

  const [search, setSearch] = useState("");
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [isAddProtectedOpen, setIsAddProtectedOpen] = useState(false);
  const [protectedToRemove, setProtectedToRemove] = useState<string | null>(
    null,
  );
  const [isRemovingProtected, setIsRemovingProtected] = useState(false);

  const analysisQuery = useQuery({
    queryKey: ["movement-cleanup-analysis", connectionRevision],
    queryFn: analyzeMovementCleanup,
    enabled: connected,
    retry: false,
    staleTime: 30_000,
  });

  const analysis = analysisQuery.data;
  const customProtectedTables = useMemo(
    () => new Set(analysis?.customProtectedTables ?? []),
    [analysis],
  );
  const deletableTables = useMemo(
    () =>
      (analysis?.tables ?? []).filter(
        (table) => !table.protectedTable && Number(table.rowCount) > 0,
      ),
    [analysis],
  );
  const visibleDeletableTables = useMemo(() => {
    const term = search.trim().toUpperCase();
    return term
      ? deletableTables.filter((table) => table.tableName.includes(term))
      : deletableTables;
  }, [deletableTables, search]);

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
    setIsCleaning(true);
    try {
      const result = await cleanMovementTables(
        selectedDeletable.map((table) => table.tableName),
      );
      showToast({
        title: "Movimentação limpa",
        description: `${result.deletedRows} linha(s) removida(s) de ${result.cleanedTables} tabela(s).`,
      });
      setSelectedTables([]);
      setIsConfirming(false);
      await analysisQuery.refetch();
    } catch (error) {
      setIsConfirming(false);
      showToast({
        title: "Falha na limpeza da movimentação",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsCleaning(false);
    }
  };

  const handleAddProtectedTables = async (tableNames: string[]) => {
    const result = await addMovementProtectedTables(tableNames);
    await analysisQuery.refetch();
    showToast({
      title: "Tabelas protegidas atualizadas",
      description:
        result.addedCount > 0
          ? `${result.addedCount} tabela(s) adicionada(s) à lista protegida desta sessão.`
          : "Nenhuma tabela nova foi adicionada (duplicadas ou já reservadas).",
    });
  };

  const handleRemoveProtectedTable = async () => {
    if (!protectedToRemove || isRemovingProtected) return;
    setIsRemovingProtected(true);
    try {
      const result = await removeMovementProtectedTables([protectedToRemove]);
      setProtectedToRemove(null);
      await analysisQuery.refetch();
      showToast({
        title: "Proteção personalizada removida",
        description: `${result.removedCount} tabela(s) removida(s) da lista personalizada desta sessão.`,
      });
    } catch (error) {
      setProtectedToRemove(null);
      showToast({
        title: "Falha ao remover tabela protegida",
        description: normalizeIpcError(error),
        variant: "destructive",
      });
    } finally {
      setIsRemovingProtected(false);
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
              onClick={() => void analysisQuery.refetch()}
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
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[var(--radius-surface)] border border-border/70 p-4">
                <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                  Tabelas protegidas
                </p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {analysis?.protectedCount ?? 0}
                </p>
              </div>
              <div className="rounded-[var(--radius-surface)] border border-border/70 p-4">
                <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                  Tabelas deletáveis com dados
                </p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {deletableTables.length}
                </p>
              </div>
              <div className="rounded-[var(--radius-surface)] border border-border/70 p-4">
                <p className="technical-label text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                  Linhas deletáveis
                </p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {formatCount(analysis?.deletableRowCount ?? "0")}
                </p>
              </div>
            </div>

            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => event.preventDefault()}
            >
              <div className="min-w-64 flex-1 space-y-2">
                <Label htmlFor="movement-table-search">Buscar tabela deletável</Label>
                <Input
                  id="movement-table-search"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Digite o nome da tabela"
                  value={search}
                />
              </div>
            </form>

            {deletableTables.length === 0 ? (
              <p
                aria-live="polite"
                className="rounded-[var(--radius-surface)] border border-dashed p-6 text-sm text-muted-foreground"
                role="status"
              >
                Nenhuma tabela deletável com linhas foi encontrada no schema
                conectado.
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
              <DataGrid aria-label="Tabelas deletáveis" className="min-w-[720px]">
                <thead>
                  <tr>
                    <th scope="col">
                      <input
                        aria-label="Selecionar tabelas visíveis"
                        checked={allVisibleSelected}
                        onChange={(event) => toggleAllVisible(event.target.checked)}
                        type="checkbox"
                      />
                    </th>
                    <th scope="col">Tabela</th>
                    <th className="text-right" scope="col">
                      Qtd. linhas
                    </th>
                    <th scope="col">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDeletableTables.map((table) => (
                    <tr key={table.tableName}>
                      <td>
                        <input
                          aria-label={`Selecionar tabela ${table.tableName}`}
                          checked={selectedTables.includes(table.tableName)}
                          onChange={(event) =>
                            toggleTable(table.tableName, event.target.checked)
                          }
                          type="checkbox"
                        />
                      </td>
                      <td className="font-medium">{table.tableName}</td>
                      <td className="text-right tabular-nums">
                        {formatCount(table.rowCount)}
                      </td>
                      <td>
                        <Badge variant="outline">Deletável</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataGrid>
            )}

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

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-xl">Tabelas protegidas</CardTitle>
            <CardDescription>
              Lista reservada fixa do legado acrescida das personalizadas
              desta sessão. Estas tabelas nunca são limpas por esta tela.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!connected ? (
              <p className="text-sm text-muted-foreground" role="status">
                Conecte-se ao Oracle para carregar a análise.
              </p>
            ) : analysisQuery.isPending ? (
              <p className="text-sm text-muted-foreground" role="status">
                Carregando tabelas protegidas…
              </p>
            ) : analysisQuery.isError ? (
              <p className="text-sm text-destructive" role="alert">
                {normalizeIpcError(analysisQuery.error)}
              </p>
            ) : (
              <DataGrid aria-label="Tabelas protegidas" className="min-w-[420px]">
                <thead>
                  <tr>
                    <th scope="col">Tabela protegida</th>
                    <th scope="col">Origem</th>
                    <th scope="col">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {(analysis?.protectedTables ?? []).map((tableName) => {
                    const isCustom = customProtectedTables.has(tableName);
                    return (
                      <tr key={tableName}>
                        <td className="font-medium">{tableName}</td>
                        <td>
                          {isCustom ? (
                            <Badge variant="outline">Personalizada</Badge>
                          ) : (
                            <Badge variant="secondary">Protegida</Badge>
                          )}
                        </td>
                        <td>
                          {isCustom ? (
                            <Button
                              aria-label={`Remover proteção de ${tableName}`}
                              disabled={isRemovingProtected}
                              onClick={() => setProtectedToRemove(tableName)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <Trash2 aria-hidden="true" />
                              Remover
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataGrid>
            )}
          </CardContent>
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
              As tabelas protegidas personalizadas valem somente nesta
              sessão; apenas elas podem ser removidas da lista. As reservadas
              do legado são permanentes.
            </p>
          </CardContent>
        </Card>
      </div>

      {isConfirming ? (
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

      {protectedToRemove ? (
        <ConfirmDialog
          cancelLabel="Cancelar"
          confirmLabel="Remover proteção"
          description={`Remover ${protectedToRemove} da lista protegida personalizada desta sessão? A tabela voltará a ser deletável nas próximas análises. As tabelas reservadas do legado não podem ser removidas.`}
          onCancel={() => !isRemovingProtected && setProtectedToRemove(null)}
          onConfirm={() => void handleRemoveProtectedTable()}
          title="Remover proteção personalizada"
        />
      ) : null}
    </section>
  );
}
