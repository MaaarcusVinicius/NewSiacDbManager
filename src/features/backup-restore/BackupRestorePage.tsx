import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArchiveRestore, ChevronDown, ChevronRight, Flag, FolderOpen, FolderInput, Loader2, Play, Settings2, ShieldAlert } from "lucide-react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataGrid } from "@/components/ui/data-grid";
import { normalizeIpcError } from "@/infrastructure/tauri/errors";
import {
  listBackupRestoreDirectories,
  listBackupRestoreSchemas,
  listBackupRestoreTables,
  previewBackupRestoreCommand,
  type BackupRestoreCapabilities,
  type BackupRestoreCompressionFormat,
  type BackupRestoreExportOptions,
  type BackupRestoreJobSnapshot,
  type BackupRestoreMode,
  type BackupRestoreRequest,
  type OracleDirectoryOption,
} from "@/infrastructure/tauri/commands";
import { useBackupRestoreStore } from "@/stores/backup-restore-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { BackupRestoreCommandConfirmation } from "./BackupRestoreCommandConfirmation";
import { BackupRestoreConfirmation } from "./BackupRestoreConfirmation";
import { BackupRestoreJobCard } from "./BackupRestoreJobCard";
import { jobOccupiesSlot } from "./job-state";
import { deriveLogPathFromDumpPath } from "./log-path-model";
import { SchemaCombobox } from "./SchemaCombobox";
import { buildTableFilter } from "./table-filter-model";

type Tab = "export" | "import";

const TABLES_PANEL_DEFAULT_HEIGHT = 288;
const TABLES_PANEL_MIN_HEIGHT = 120;

function tablesPanelMaxHeight() {
  return Math.max(
    TABLES_PANEL_DEFAULT_HEIGHT,
    typeof window === "undefined" ? 640 : Math.floor(window.innerHeight * 0.7),
  );
}

function clampTablesPanelHeight(height: number) {
  return Math.min(
    tablesPanelMaxHeight(),
    Math.max(TABLES_PANEL_MIN_HEIGHT, Math.round(height)),
  );
}

function capabilityForMode(capabilities: BackupRestoreCapabilities | null, mode: BackupRestoreMode, operation: "export" | "import") {
  const name = mode === "classic" ? (operation === "export" ? "exp.exe" : "imp.exe") : operation === "export" ? "expdp.exe" : "impdp.exe";
  return capabilities?.tools.find((tool) => tool.name === name) ?? null;
}

function ipcErrorField(error: unknown, field: "code" | "detail"): string | null {
  if (typeof error !== "object" || error === null) return null;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === "string" ? value : null;
}

export function BackupRestorePage() {
  const connection = useOracleSessionStore((s) => s.connection);
  const jobsById = useBackupRestoreStore((s) => s.jobsById);
  const jobOrder = useBackupRestoreStore((s) => s.jobOrder);
  const capabilities = useBackupRestoreStore((s) => s.capabilities);
  const hydrate = useBackupRestoreStore((s) => s.hydrate);
  const loadCapabilities = useBackupRestoreStore((s) => s.loadCapabilities);
  const startJob = useBackupRestoreStore((s) => s.startJob);
  const cancelJob = useBackupRestoreStore((s) => s.cancelJob);
  const dismissJob = useBackupRestoreStore((s) => s.dismissJob);

  const [jobsError, setJobsError] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>("export");
  const [showUtilities, setShowUtilities] = useState(false);
  const [schemas, setSchemas] = useState<string[]>([]);
  const [directories, setDirectories] = useState<OracleDirectoryOption[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Export form
  const [exportMode, setExportMode] = useState<BackupRestoreMode>("classic");
  const [exportSchema, setExportSchema] = useState("");
  const [exportFilterMode, setExportFilterMode] = useState<"all" | "tables" | "exclude">("all");
  const [exportTables, setExportTables] = useState("");
  const [exportLocalDump, setExportLocalDump] = useState("");
  const [exportLocalLog, setExportLocalLog] = useState("");
  const [exportLogCustomized, setExportLogCustomized] = useState(false);
  const [exportDirectory, setExportDirectory] = useState("");
  const [exportDumpName, setExportDumpName] = useState("");
  const [exportLogName, setExportLogName] = useState("");
  const [exportOverwrite, setExportOverwrite] = useState(false);
  const [exportConfirmOverwrite, setExportConfirmOverwrite] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  // Advanced export (table picker + object options + compression)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [availableTables, setAvailableTables] = useState<string[]>([]);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [tableSearch, setTableSearch] = useState("");
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [tablesPanelHeight, setTablesPanelHeight] = useState(
    TABLES_PANEL_DEFAULT_HEIGHT,
  );
  const tableAnchorRef = useRef<string | null>(null);
  const [advConstraints, setAdvConstraints] = useState(true);
  const [advGrants, setAdvGrants] = useState(true);
  const [advIndexes, setAdvIndexes] = useState(true);
  const [advTriggers, setAdvTriggers] = useState(true);
  const [advStatistics, setAdvStatistics] =
    useState<BackupRestoreExportOptions["statistics"]>("none");
  const [compression, setCompression] =
    useState<BackupRestoreCompressionFormat | null>(null);

  // Import form
  const [importMode, setImportMode] = useState<BackupRestoreMode>("classic");
  const [importSourceSchema, setImportSourceSchema] = useState("");
  const [importDestSchema, setImportDestSchema] = useState("");
  const [importFilterMode, setImportFilterMode] = useState<"all" | "tables" | "exclude">("all");
  const [importTables, setImportTables] = useState("");
  const [importLocalDump, setImportLocalDump] = useState("");
  const [importLocalLog, setImportLocalLog] = useState("");
  const [importLogCustomized, setImportLogCustomized] = useState(false);
  const [importDirectory, setImportDirectory] = useState("");
  const [importDumpName, setImportDumpName] = useState("");
  const [importLogName, setImportLogName] = useState("");
  const [importReplace, setImportReplace] = useState(false);
  const [importConfirmReplace, setImportConfirmReplace] = useState(false);
  const [importPassword, setImportPassword] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<string | null>(null);
  const [importConflict, setImportConflict] = useState<{ jobId: string } | null>(null);

  const jobs = useMemo(() => jobOrder.map((id) => jobsById[id]).filter((j): j is BackupRestoreJobSnapshot => Boolean(j)), [jobOrder, jobsById]);
  const activeCount = jobs.filter((job) => jobOccupiesSlot(job.state)).length;

  useEffect(() => {
    void hydrate().catch(() => undefined);
    void loadCapabilities().catch(() => undefined);
  }, [hydrate, loadCapabilities]);

  useEffect(() => {
    if (!connection) {
      setSchemas([]);
      setDirectories([]);
      return;
    }
    let cancelled = false;
    setLoadingMeta(true);
    setMetaError(null);
    Promise.all([listBackupRestoreSchemas(), listBackupRestoreDirectories()])
      .then(([nextSchemas, nextDirs]) => {
        if (cancelled) return;
        setSchemas(nextSchemas);
        setDirectories(nextDirs);
        setExportSchema((current) => current || nextSchemas[0] || connection.username);
        setImportDestSchema((current) => current || connection.username);
        setExportDirectory((current) => current || nextDirs[0]?.directoryName || "");
        setImportDirectory((current) => current || nextDirs[0]?.directoryName || "");
      })
      .catch((error) => {
        if (!cancelled) setMetaError(normalizeIpcError(error));
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  useEffect(() => {
    if (!connection || !exportSchema) {
      setAvailableTables([]);
      return;
    }
    let cancelled = false;
    setTablesLoading(true);
    setTablesError(null);
    listBackupRestoreTables(exportSchema)
      .then((tables) => {
        if (cancelled) return;
        setAvailableTables(tables);
        setSelectedTables([]);
        tableAnchorRef.current = null;
      })
      .catch((error) => {
        if (!cancelled) {
          setAvailableTables([]);
          setTablesError(normalizeIpcError(error));
        }
      })
      .finally(() => {
        if (!cancelled) setTablesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, exportSchema]);

  const filteredTables = useMemo(() => {
    const query = tableSearch.trim().toUpperCase();
    return query
      ? availableTables.filter((table) => table.includes(query))
      : availableTables;
  }, [availableTables, tableSearch]);

  const selectedTableSet = useMemo(() => new Set(selectedTables), [selectedTables]);

  const allTablesSelected =
    availableTables.length > 0 &&
    availableTables.every((table) => selectedTableSet.has(table));

  function handleSelectAllTablesToggle() {
    if (allTablesSelected) {
      setSelectedTables([]);
      tableAnchorRef.current = null;
    } else {
      setSelectedTables([...availableTables]);
    }
  }

  function handleTablesPanelResizeStart(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = tablesPanelHeight;
    const handleMove = (moveEvent: PointerEvent) => {
      setTablesPanelHeight(
        clampTablesPanelHeight(startHeight + moveEvent.clientY - startY),
      );
    };
    const handleEnd = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleEnd);
  }

  function handleTablesPanelResizeKeyDown(
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setTablesPanelHeight((height) => clampTablesPanelHeight(height + step));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setTablesPanelHeight((height) => clampTablesPanelHeight(height - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      setTablesPanelHeight(TABLES_PANEL_MIN_HEIGHT);
    } else if (event.key === "End") {
      event.preventDefault();
      setTablesPanelHeight(tablesPanelMaxHeight());
    }
  }

  function handleTableRowClick(tableName: string, event: { shiftKey: boolean }) {
    const anchor = tableAnchorRef.current;
    if (event.shiftKey && anchor && anchor !== tableName) {
      const anchorIndex = filteredTables.indexOf(anchor);
      const targetIndex = filteredTables.indexOf(tableName);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const [from, to] = [
          Math.min(anchorIndex, targetIndex),
          Math.max(anchorIndex, targetIndex),
        ];
        const range = filteredTables.slice(from, to + 1);
        setSelectedTables((previous) =>
          Array.from(new Set([...previous, ...range])),
        );
        return;
      }
    }
    tableAnchorRef.current = tableName;
    setSelectedTables((previous) =>
      previous.includes(tableName)
        ? previous.filter((table) => table !== tableName)
        : [...previous, tableName],
    );
  }

  function handleExportDumpChange(value: string) {
    setExportLocalDump(value);
    if (!exportLogCustomized) setExportLocalLog(deriveLogPathFromDumpPath(value));
  }

  function handleExportLogChange(value: string) {
    setExportLocalLog(value);
    setExportLogCustomized(value.trim() !== "");
  }

  function handleImportDumpChange(value: string) {
    setImportLocalDump(value);
    if (!importLogCustomized) setImportLocalLog(deriveLogPathFromDumpPath(value));
  }

  function handleImportLogChange(value: string) {
    setImportLocalLog(value);
    setImportLogCustomized(value.trim() !== "");
  }

  async function pickExportDumpPath() {
    const selected = await saveDialog({
      title: "Selecionar arquivo de dump (exportação)",
      defaultPath: exportLocalDump || "backup.dmp",
      filters: [{ name: "Dump Oracle", extensions: ["dmp"] }, { name: "Todos os arquivos", extensions: ["*"] }],
    });
    if (typeof selected === "string") handleExportDumpChange(selected);
  }

  async function pickExportLogPath() {
    const selected = await saveDialog({
      title: "Selecionar arquivo de log (exportação)",
      defaultPath: exportLocalLog || "backup_export.log",
      filters: [{ name: "Log", extensions: ["log", "txt"] }, { name: "Todos os arquivos", extensions: ["*"] }],
    });
    if (typeof selected === "string") handleExportLogChange(selected);
  }

  async function pickImportDumpPath() {
    const selected = await openDialog({
      title: "Selecionar arquivo de dump para restauração",
      multiple: false,
      directory: false,
      filters: [{ name: "Dump Oracle", extensions: ["dmp"] }, { name: "Todos os arquivos", extensions: ["*"] }],
    });
    if (typeof selected === "string") handleImportDumpChange(selected);
  }

  async function pickImportLogPath() {
    const selected = await saveDialog({
      title: "Selecionar arquivo de log (restauração)",
      defaultPath: importLocalLog || "backup_import.log",
      filters: [{ name: "Log", extensions: ["log", "txt"] }, { name: "Todos os arquivos", extensions: ["*"] }],
    });
    if (typeof selected === "string") handleImportLogChange(selected);
  }

  function buildExportRequest(): BackupRestoreRequest {
    const filter =
      selectedTables.length > 0
        ? { kind: "tables" as const, tables: [...selectedTables].sort() }
        : buildTableFilter(exportFilterMode, exportTables).filter;
    const exportOptions: BackupRestoreExportOptions = {
      constraints: advConstraints,
      grants: advGrants,
      indexes: advIndexes,
      triggers: advTriggers,
      statistics: advStatistics,
    };
    return exportMode === "classic"
      ? {
          operation: "export",
          request: {
            mode: "classic",
            schema: exportSchema,
            filter,
            destination: { location: "local", dumpPath: exportLocalDump.trim(), logPath: exportLocalLog.trim() },
            overwriteExisting: exportOverwrite,
            exportOptions,
            compression: compression ?? null,
          },
        }
      : {
          operation: "export",
          request: {
            mode: "data_pump",
            schema: exportSchema,
            filter,
            destination: { location: "oracle_directory", directory: exportDirectory, dumpFilename: exportDumpName.trim(), logFilename: exportLogName.trim() },
            overwriteExisting: exportOverwrite,
            exportOptions,
            compression: null,
          },
        };
  }

  function validateExport(): boolean {
    setExportError(null);
    const cap = capabilityForMode(capabilities, exportMode, "export");
    if (!cap?.available) { setExportError("Utilitário Oracle indisponível nesta máquina."); return false; }

    if (!exportSchema.trim()) { setExportError("Selecione o schema."); return false; }
    if (!exportPassword) { setExportError("Informe a senha do banco para esta operação."); return false; }
    if (activeCount >= 2) { setExportError("Limite de 2 jobs ativos atingido."); return false; }
    const filterBuild = buildTableFilter(exportFilterMode, exportTables);
    if (selectedTables.length === 0 && filterBuild.error) { setExportError(filterBuild.error); return false; }
    if (exportMode === "classic") {
      if (!exportLocalDump.trim() || !exportLocalLog.trim()) { setExportError("Informe os caminhos locais do dump e do log."); return false; }
      if (exportOverwrite && !exportConfirmOverwrite) { setExportError("Confirme a sobrescrita do arquivo de dump."); return false; }
    } else {
      if (!exportDirectory || !exportDumpName.trim() || !exportLogName.trim()) { setExportError("Informe diretório Oracle e nomes de arquivo."); return false; }
      if (exportOverwrite && !exportConfirmOverwrite) { setExportError("Confirme a sobrescrita do dump no diretório Oracle."); return false; }
    }
    return true;
  }

  async function handleExportClick() {
    if (!connection || !validateExport()) return;
    setExportBusy(true);
    try {
      setExportPreview(
        await previewBackupRestoreCommand(buildExportRequest(), connection.connectionGeneration),
      );
    } catch (error) {
      setExportError(normalizeIpcError(error));
    } finally {
      setExportBusy(false);
    }
  }

  async function handleExport() {
    if (!connection || !validateExport()) return;
    setExportBusy(true);
    try {
      await startJob({
        expectedGeneration: connection.connectionGeneration,
        password: exportPassword,
        request: buildExportRequest(),
      });
      setExportPassword("");
      setExportConfirmOverwrite(false);
    } catch (error) {
      setExportError(normalizeIpcError(error));
    } finally {
      setExportBusy(false);
    }
  }

  function buildImportRequest(): BackupRestoreRequest {
    const filter = buildTableFilter(importFilterMode, importTables).filter;
    return importMode === "classic"
      ? {
          operation: "import",
          request: {
            mode: "classic",
            sourceSchema: importSourceSchema,
            destinationSchema: importDestSchema,
            filter,
            source: { location: "local", dumpPath: importLocalDump.trim(), logPath: importLocalLog.trim() },
            replaceExisting: importReplace,
          },
        }
      : {
          operation: "import",
          request: {
            mode: "data_pump",
            sourceSchema: importSourceSchema,
            destinationSchema: importDestSchema,
            filter,
            source: { location: "oracle_directory", directory: importDirectory, dumpFilename: importDumpName.trim(), logFilename: importLogName.trim() },
            replaceExisting: importReplace,
          },
        };
  }

  function validateImport(): boolean {
    setImportError(null);
    const cap = capabilityForMode(capabilities, importMode, "import");
    if (!cap?.available) { setImportError("Utilitário Oracle indisponível nesta máquina."); return false; }

    if (!importSourceSchema.trim() || !importDestSchema.trim()) { setImportError("Informe schema de origem e destino."); return false; }
    if (!importPassword) { setImportError("Informe a senha do banco para esta operação."); return false; }
    if (activeCount >= 2) { setImportError("Limite de 2 jobs ativos atingido."); return false; }
    const filterBuild = buildTableFilter(importFilterMode, importTables);
    if (filterBuild.error) { setImportError(filterBuild.error); return false; }
    if (importReplace && !importConfirmReplace) { setImportError("Confirme explicitamente o replace de objetos existentes."); return false; }
    if (importMode === "classic") {
      if (!importLocalDump.trim() || !importLocalLog.trim()) { setImportError("Informe os caminhos locais do dump e do log."); return false; }
    } else {
      if (!importDirectory || !importDumpName.trim() || !importLogName.trim()) { setImportError("Informe diretório Oracle e nomes de arquivo."); return false; }
    }
    return true;
  }

  async function handleDismissJob(jobId: string) {
    setJobsError(null);
    try {
      await dismissJob(jobId);
    } catch (error) {
      setJobsError(normalizeIpcError(error));
    }
  }

  async function handleImportClick() {
    if (!connection || !validateImport()) return;
    setImportBusy(true);
    try {
      setImportPreview(
        await previewBackupRestoreCommand(buildImportRequest(), connection.connectionGeneration),
      );
    } catch (error) {
      setImportError(normalizeIpcError(error));
    } finally {
      setImportBusy(false);
    }
  }

  async function handleImport(forceOverlap = false) {
    if (!connection || !validateImport()) return;
    // Overlap with an active import is enforced by the backend; on conflict it
    // returns BACKUP_RESTORE_IMPORT_CONFLICT and the dialog below offers
    // retrying with forceOverlap=true.

    setImportBusy(true);
    try {
      await startJob({
        expectedGeneration: connection.connectionGeneration,
        password: importPassword,
        forceOverlap,
        request: buildImportRequest(),
      });
      setImportPassword("");
      setImportConfirmReplace(false);
    } catch (error) {
      if (ipcErrorField(error, "code") === "BACKUP_RESTORE_IMPORT_CONFLICT") {
        setImportConflict({
          jobId: ipcErrorField(error, "detail") ?? "job ativo",
        });
      } else {
        setImportError(normalizeIpcError(error));
      }
    } finally {
      setImportBusy(false);
    }
  }

  return (
    <section aria-labelledby="backup-restore-title" className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-3xl space-y-3">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Dados / Oracle
          </p>
          <h1 id="backup-restore-title" className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">
            Backup e Restauração
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Exportação e importação Oracle usando utilitários legados (exp/imp) e Data Pump (expdp/impdp).
            A senha é solicitada a cada operação e nunca é salva ou registrada.
          </p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <Badge
            className="h-auto max-w-full shrink items-start justify-start py-1 text-left leading-4 whitespace-normal"
            variant={connection ? "default" : "secondary"}
          >
            <span className="min-w-0 break-words">
              {connection
                ? `Conectado: ${connection.username}@${connection.serverIp}/${connection.service} · Schema ${connection.schema}`
                : "Sem conexão Oracle"}
            </span>
          </Badge>
          <Badge className="shrink-0" variant="outline">Jobs ativos: {activeCount}/2</Badge>
        </div>
      </header>

      {!connection ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="size-4" /> Conexão necessária</CardTitle>
            <CardDescription>Conecte-se ao Oracle na tela "Conexão Oracle" antes de exportar ou restaurar.</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <div>
        <div className="flex items-center justify-between gap-3 px-1">
          <button
            aria-controls="backup-restore-utilities"
            aria-expanded={showUtilities}
            className="inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-1 text-xs font-medium text-muted-foreground transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            onClick={() => setShowUtilities((value) => !value)}
            type="button"
          >
            <ChevronRight
              aria-hidden="true"
              className={`size-3.5 transition-transform motion-reduce:transition-none ${showUtilities ? "rotate-90" : ""}`}
            />
            Utilitários detectados
          </button>
          <span className="text-xs text-muted-foreground">
            {capabilities
              ? `${capabilities.tools.filter((tool) => tool.available).length} de ${capabilities.tools.length} disponíveis`
              : "Verificando utilitários…"}
          </span>
        </div>
        {showUtilities ? (
          <div id="backup-restore-utilities">
            <Card className="mt-2">
              <CardContent>
                <p className="mb-3 text-xs text-muted-foreground">
                  Detecção local por PATH. A senha é enviada somente após o prompt exato do utilitário e nunca registrada.
                </p>
                <DataGrid aria-label="Utilitários Oracle detectados" className="min-w-[640px]">
                  <thead><tr><th scope="col">Utilitário</th><th scope="col">Disponível</th><th scope="col">Caminho</th></tr></thead>
                  <tbody>
                    {(capabilities?.tools ?? []).map((tool) => (
                      <tr key={tool.name}>
                        <td className="font-medium">{tool.name}</td>
                        <td>{tool.available ? <Badge>Sim</Badge> : <Badge variant="secondary">Não</Badge>}</td>
                        <td className="max-w-[520px] truncate text-xs text-muted-foreground" title={tool.path ?? ""}>{tool.path ?? "—"}</td>
                      </tr>
                    ))}
                    {!capabilities ? <tr><td colSpan={3} className="text-muted-foreground">Carregando capacidades...</td></tr> : null}
                  </tbody>
                </DataGrid>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>

      <div className="flex gap-2">
        <Button variant={tab === "export" ? "default" : "outline"} onClick={() => setTab("export")}><ArchiveRestore className="size-4" /> Exportar</Button>
        <Button variant={tab === "import" ? "default" : "outline"} onClick={() => setTab("import")}><FolderInput className="size-4" /> Restaurar</Button>
      </div>
      {tab === "export" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Exportar</CardTitle>
            <CardDescription>Modo clássico grava dump/log em arquivos locais. Data Pump grava no servidor (diretório Oracle).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {metaError ? <p className="text-sm text-destructive">{metaError}</p> : null}
            <p className="text-sm text-warning">Limitação herdada: estatísticas, índices e constraints ficam fora desta exportação — não é uma cópia completa do schema nem um backup físico/RMAN.</p>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">Modo
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportMode} onChange={(e) => { const mode = e.target.value as BackupRestoreMode; setExportMode(mode); if (mode === "classic" && exportFilterMode === "exclude") setExportFilterMode("all"); if (mode !== "classic") setCompression(null); }}>
                  <option value="classic">Clássico (exp/imp)</option>
                  <option value="data_pump">Data Pump (expdp/impdp)</option>
                </select>
              </label>
              <label className="space-y-1 text-sm">Schema (owner)
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportSchema} onChange={(e) => { setExportSchema(e.target.value); setSelectedTables([]); tableAnchorRef.current = null; }} disabled={!connection || loadingMeta}>
                  <option value="">Selecione...</option>
                  {schemas.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">Escopo de tabelas
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportFilterMode} onChange={(e) => setExportFilterMode(e.target.value as "all" | "tables" | "exclude") }>
                  <option value="all">Todas as tabelas</option>
                  <option value="tables">Somente tabelas informadas</option>
                  <option value="exclude" disabled={exportMode === "classic"}>Excluir tabelas informadas (somente Data Pump)</option>
                </select>
              </label>
              {exportFilterMode !== "all" ? (
                <label className="space-y-1 text-sm">Tabelas (separadas por vírgula)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportTables} onChange={(e) => setExportTables(e.target.value)} placeholder="TABELA1, TABELA2" />
                </label>
              ) : <div />}
            </div>

            <div className="space-y-3 rounded-[var(--radius-surface)] border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAdvancedOpen((open) => !open)} aria-expanded={advancedOpen}>
                  <Settings2 className="size-4" /> Avançado Export
                  <ChevronDown className={advancedOpen ? "size-4 rotate-180" : "size-4"} />
                </Button>
                <span className="text-xs text-muted-foreground">
                  {selectedTables.length} selecionada(s)
                  {selectedTables.length > 0 ? " — a seleção abaixo define o escopo da exportação" : ""}
                </span>
              </div>
              {advancedOpen ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      aria-label="Buscar tabela"
                      className="w-full max-w-xs rounded-[var(--radius-control)] border border-input bg-background px-3 py-2 text-sm"
                      value={tableSearch}
                      onChange={(e) => setTableSearch(e.target.value)}
                      placeholder="Buscar tabela..."
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={availableTables.length === 0}
                      onClick={handleSelectAllTablesToggle}
                    >
                      {allTablesSelected ? "Desmarcar todas" : "Selecionar todas"}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => { setSelectedTables([]); tableAnchorRef.current = null; }}>
                      Limpar seleção
                    </Button>
                  </div>
                  {tablesError ? <p className="text-sm text-destructive">{tablesError}</p> : null}
                  <div className="relative">
                    <div
                      className="overflow-auto rounded-[var(--radius-surface)] border"
                      style={{ height: tablesPanelHeight }}
                    >
                    <DataGrid aria-label="Tabelas do schema para exportação">
                      <thead>
                        <tr>
                          <th scope="col" aria-label="Selecionada" />
                          <th scope="col">Nome</th>
                          <th scope="col">Tipo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTables.map((tableName) => {
                          const selected = selectedTableSet.has(tableName);
                          return (
                            <tr
                              key={tableName}
                              aria-selected={selected}
                              className={`cursor-pointer select-none ${selected ? "bg-primary/15" : ""}`}
                              onClick={(event) => handleTableRowClick(tableName, event)}
                            >
                              <td className="w-10">
                                {selected ? (
                                  <Flag className="size-4 text-primary" fill="currentColor" aria-label="Selecionada" />
                                ) : (
                                  <Flag className="size-4 text-muted-foreground/30" aria-hidden="true" />
                                )}
                              </td>
                              <td className="font-mono">{tableName}</td>
                              <td>TABLE</td>
                            </tr>
                          );
                        })}
                        {tablesLoading ? (
                          <tr><td colSpan={3} className="text-muted-foreground">Carregando tabelas...</td></tr>
                        ) : null}
                        {!tablesLoading && filteredTables.length === 0 ? (
                          <tr><td colSpan={3} className="text-muted-foreground">Nenhuma tabela encontrada para o schema selecionado.</td></tr>
                        ) : null}
                      </tbody>
                    </DataGrid>
                    </div>
                    <div
                      aria-label="Redimensionar altura da lista de tabelas"
                      aria-orientation="horizontal"
                      aria-valuemax={tablesPanelMaxHeight()}
                      aria-valuemin={TABLES_PANEL_MIN_HEIGHT}
                      aria-valuenow={tablesPanelHeight}
                      className="absolute inset-x-0 -bottom-2 z-10 flex h-4 cursor-ns-resize touch-none items-center justify-center select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      onDoubleClick={() =>
                        setTablesPanelHeight(TABLES_PANEL_DEFAULT_HEIGHT)
                      }
                      onKeyDown={handleTablesPanelResizeKeyDown}
                      onPointerDown={handleTablesPanelResizeStart}
                      role="separator"
                      tabIndex={0}
                      title="Arraste para ajustar a altura da lista"
                    >
                      <span
                        aria-hidden="true"
                        className="h-1 w-16 rounded-full bg-muted-foreground/50"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Clique no nome da tabela para marcar/desmarcar · Ctrl+clique alterna a seleção · Shift+clique marca o intervalo a partir da última tabela clicada.
                  </p>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 rounded-[var(--radius-surface)] border p-3">
                      <p className="text-sm font-medium">Objetos da exportação</p>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={advConstraints} onChange={(e) => setAdvConstraints(e.target.checked)} /> Constraints</label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={advGrants} onChange={(e) => setAdvGrants(e.target.checked)} /> Grants</label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={advIndexes} onChange={(e) => setAdvIndexes(e.target.checked)} /> Indexes</label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={advTriggers} onChange={(e) => setAdvTriggers(e.target.checked)} /> Triggers</label>
                      <label className="flex items-center gap-2 text-sm">Statistics
                        <select className="rounded-[var(--radius-control)] border border-input bg-background px-2 py-1" value={advStatistics} onChange={(e) => setAdvStatistics(e.target.value as BackupRestoreExportOptions["statistics"])}>
                          <option value="none">None (padrão)</option>
                          <option value="estimate">Estimate</option>
                          <option value="compute">Compute</option>
                        </select>
                      </label>
                    </div>
                    <div className="space-y-2 rounded-[var(--radius-surface)] border p-3">
                      <p className="text-sm font-medium">Compactar dump após exportar</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" variant={compression === "zip" ? "default" : "outline"} aria-pressed={compression === "zip"} disabled={exportMode !== "classic"} onClick={() => setCompression((current) => (current === "zip" ? null : "zip"))}>
                          .ZIP
                        </Button>
                        {exportMode !== "classic" ? (
                          <span className="text-xs text-muted-foreground">Disponível apenas no modo clássico (arquivo local).</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Clica novamente para desmarcar.</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {exportMode === "classic" ? (
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">Arquivo dump local (.dmp)
                  <div className="flex gap-2">
                    <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportLocalDump} onChange={(e) => handleExportDumpChange(e.target.value)} placeholder="C:\backups\schema.dmp" />
                    <Button type="button" variant="outline" size="icon" aria-label="Selecionar arquivo de dump para exportação" title="Selecionar local do dump" onClick={() => void pickExportDumpPath()}>
                      <FolderOpen className="size-4" />
                    </Button>
                  </div>
                </label>
                <label className="space-y-1 text-sm">Arquivo log local (.log)
                  <div className="flex gap-2">
                    <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportLocalLog} onChange={(e) => handleExportLogChange(e.target.value)} placeholder="C:\backups\schema.log" />
                    <Button type="button" variant="outline" size="icon" aria-label="Selecionar arquivo de log para exportação" title="Selecionar local do log" onClick={() => void pickExportLogPath()}>
                      <FolderOpen className="size-4" />
                    </Button>
                  </div>
                  <span className="block text-xs text-muted-foreground">Espelha o caminho do dump (.log) — edite para outro local; limpe para voltar a espelhar.</span>
                </label>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                <label className="space-y-1 text-sm">Diretório Oracle (DBA_DIRECTORIES)
                  <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportDirectory} onChange={(e) => setExportDirectory(e.target.value)}>
                    <option value="">Selecione...</option>
                    {directories.map((d) => <option key={d.directoryName} value={d.directoryName}>{d.directoryName} — {d.directoryPath}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-sm">Nome dump (servidor)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportDumpName} onChange={(e) => setExportDumpName(e.target.value)} placeholder="schema.dmp" />
                </label>
                <label className="space-y-1 text-sm">Nome log (servidor)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportLogName} onChange={(e) => setExportLogName(e.target.value)} placeholder="schema_export.log" />
                </label>
              </div>
            )}

            <div className="space-y-2 rounded-[var(--radius-surface)] border p-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={exportOverwrite} onChange={(e) => setExportOverwrite(e.target.checked)} /> Permitir sobrescrever dump existente (desativado por padrão)</label>
              {exportOverwrite ? (
                <label className="flex items-center gap-2 text-sm text-warning"><input type="checkbox" checked={exportConfirmOverwrite} onChange={(e) => setExportConfirmOverwrite(e.target.checked)} /> Confirmo que desejo sobrescrever o arquivo de dump existente.</label>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">Senha Oracle (caixa alta — não será salva)
                <input type="password" className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={exportPassword} onChange={(e) => setExportPassword(e.target.value.toUpperCase())} autoComplete="off" />
              </label>
            </div>

            {exportError ? <p className="text-sm text-destructive">{exportError}</p> : null}
            <div className="flex items-center gap-3">
              <Button onClick={() => void handleExportClick()} disabled={!connection || exportBusy || loadingMeta}>
                {exportBusy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Play className="size-4" />} Iniciar exportação
              </Button>
              <p className="text-xs text-muted-foreground">Pre-flight: ferramenta disponível + conexão ativa + confirmação de sobrescrita.</p>
            </div>
            <BackupRestoreCommandConfirmation
              preview={exportPreview}
              busy={exportBusy}
              onBack={() => setExportPreview(null)}
              onConfirm={() => {
                setExportPreview(null);
                void handleExport();
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Restaurar</CardTitle>
            <CardDescription>Sem overwrite por padrão. Substituição de objetos existentes exige confirmação explícita.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {metaError ? <p className="text-sm text-destructive">{metaError}</p> : null}
            <div className="grid gap-4 md:grid-cols-3">
              <label className="space-y-1 text-sm">Modo
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importMode} onChange={(e) => { const mode = e.target.value as BackupRestoreMode; setImportMode(mode); if (mode === "classic") { setImportReplace(false); setImportConfirmReplace(false); if (importFilterMode === "exclude") setImportFilterMode("all"); } }}>
                  <option value="classic">Clássico (imp)</option>
                  <option value="data_pump">Data Pump (impdp)</option>
                </select>
              </label>
              <div className="space-y-1 text-sm">
                <label htmlFor="import-source-schema">Schema origem (dump)</label>
                <SchemaCombobox
                  describedBy="import-source-schema-hint"
                  disabled={!connection || loadingMeta}
                  id="import-source-schema"
                  onChange={setImportSourceSchema}
                  options={schemas}
                  value={importSourceSchema}
                />
                <span className="block text-xs text-muted-foreground" id="import-source-schema-hint">
                  Digite o schema do dump (convertido para caixa alta) ou escolha na lista.
                </span>
              </div>
              <label className="space-y-1 text-sm">Schema destino
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importDestSchema} onChange={(e) => setImportDestSchema(e.target.value)} disabled={!connection || loadingMeta}>
                  <option value="">Selecione...</option>
                  {schemas.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">Escopo de tabelas
                <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importFilterMode} onChange={(e) => setImportFilterMode(e.target.value as "all" | "tables" | "exclude") }>
                  <option value="all">Todas as tabelas</option>
                  <option value="tables">Somente tabelas informadas</option>
                  <option value="exclude" disabled={importMode === "classic"}>Excluir tabelas informadas (somente Data Pump)</option>
                </select>
              </label>
              {importFilterMode !== "all" ? (
                <label className="space-y-1 text-sm">Tabelas (separadas por vírgula)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importTables} onChange={(e) => setImportTables(e.target.value)} placeholder="TABELA1, TABELA2" />
                </label>
              ) : <div />}
            </div>

            {importMode === "classic" ? (
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">Arquivo dump local (.dmp)
                  <div className="flex gap-2">
                    <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importLocalDump} onChange={(e) => handleImportDumpChange(e.target.value)} placeholder="C:\backups\schema.dmp" />
                    <Button type="button" variant="outline" size="icon" aria-label="Selecionar arquivo de dump para restauração" title="Selecionar dump" onClick={() => void pickImportDumpPath()}>
                      <FolderOpen className="size-4" />
                    </Button>
                  </div>
                </label>
                <label className="space-y-1 text-sm">Arquivo log local (.log)
                  <div className="flex gap-2">
                    <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importLocalLog} onChange={(e) => handleImportLogChange(e.target.value)} placeholder="C:\backups\schema_import.log" />
                    <Button type="button" variant="outline" size="icon" aria-label="Selecionar arquivo de log para restauração" title="Selecionar local do log" onClick={() => void pickImportLogPath()}>
                      <FolderOpen className="size-4" />
                    </Button>
                  </div>
                  <span className="block text-xs text-muted-foreground">Espelha o caminho do dump (.log) — edite para outro local; limpe para voltar a espelhar.</span>
                </label>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                <label className="space-y-1 text-sm">Diretório Oracle (DBA_DIRECTORIES)
                  <select className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importDirectory} onChange={(e) => setImportDirectory(e.target.value)}>
                    <option value="">Selecione...</option>
                    {directories.map((d) => <option key={d.directoryName} value={d.directoryName}>{d.directoryName} — {d.directoryPath}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-sm">Nome dump (servidor)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importDumpName} onChange={(e) => setImportDumpName(e.target.value)} placeholder="schema.dmp" />
                </label>
                <label className="space-y-1 text-sm">Nome log (servidor)
                  <input className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importLogName} onChange={(e) => setImportLogName(e.target.value)} placeholder="schema_import.log" />
                </label>
              </div>
            )}

            <div className="space-y-2 rounded-[var(--radius-surface)] border p-3">
              {importMode === "data_pump" ? (
                <>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={importReplace} onChange={(e) => setImportReplace(e.target.checked)} /> Permitir substituir objetos existentes (TABLE_EXISTS_ACTION=REPLACE no Data Pump)</label>
                  {importReplace ? (
                    <label className="flex items-center gap-2 text-sm text-warning"><input type="checkbox" checked={importConfirmReplace} onChange={(e) => setImportConfirmReplace(e.target.checked)} /> Confirmo que entendo o risco de substituição de objetos existentes.</label>
                  ) : null}
                  <p className="text-xs text-muted-foreground">Padrão seguro: sem sobrescrita/replace. Imp/impdp podem falhar se objetos já existirem; isso será mostrado como erro do Oracle.</p>
                </>
              ) : (
                <p className="text-sm text-warning">
                  Modo clássico (imp): usa IGNORE=YES e COMMIT=NO. Tabelas existentes podem receber linhas (com risco de duplicação) e falhas podem deixar commits parciais — não há rollback integral. Não existe REPLACE no modo clássico.
                </p>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">Senha Oracle (caixa alta — não será salva)
                <input type="password" className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2" value={importPassword} onChange={(e) => setImportPassword(e.target.value.toUpperCase())} autoComplete="off" />
              </label>
            </div>

            {importError ? <p className="text-sm text-destructive">{importError}</p> : null}
            <BackupRestoreConfirmation
              conflictJobId={importConflict?.jobId ?? null}
              destinationSchema={importDestSchema}
              busy={importBusy}
              onBack={() => setImportConflict(null)}
              onConfirm={() => {
                setImportConflict(null);
                void handleImport(true);
              }}
            />
            <div className="flex items-center gap-3">
              <Button onClick={() => void handleImportClick()} disabled={!connection || importBusy || loadingMeta}>
                {importBusy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Play className="size-4" />} Iniciar restauração
              </Button>
              <p className="text-xs text-muted-foreground">Destino nunca é inferido silenciosamente; schema destino é explícito.</p>
            </div>
            <BackupRestoreCommandConfirmation
              preview={importPreview}
              busy={importBusy}
              onBack={() => setImportPreview(null)}
              onConfirm={() => {
                setImportPreview(null);
                void handleImport();
              }}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Jobs</CardTitle>
          <CardDescription>Jobs gerenciados pelo app (máx. 2 ativos). Saída sensível é redigida; erros Oracle são preservados.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {jobsError ? (
            <p className="text-sm text-destructive">{jobsError}</p>
          ) : null}
          {jobs.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum job nesta sessão.</p> : null}
          {jobs.map((job) => (
            <BackupRestoreJobCard
              key={job.jobId}
              job={job}
              onCancel={(jobId) => void cancelJob(jobId)}
              onDismiss={handleDismissJob}
            />
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
