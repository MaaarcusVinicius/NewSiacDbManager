import { useCallback, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOracleInfoStore } from "@/stores/oracle-info-store";
import { useOracleSessionStore } from "@/stores/oracle-session-store";
import { DatafilesTab } from "./components/DatafilesTab";
import { OracleInstanceTab } from "./components/OracleInstanceTab";
import { OracleParametersTab } from "./components/OracleParametersTab";
import { TablespacesTab } from "./components/TablespacesTab";

const ORACLE_INFO_TABS = [
  { id: "instance", label: "Instância" },
  { id: "tablespaces", label: "Tablespaces" },
  { id: "datafiles", label: "Arquivos de dados" },
  { id: "parameters", label: "Parâmetros Oracle" },
] as const;

type OracleInfoTabId = (typeof ORACLE_INFO_TABS)[number]["id"];

interface MasterLoadSummary {
  kind: "success" | "warning";
  message: string;
}

export function OracleInfoPage() {
  const [activeTab, setActiveTab] = useState<OracleInfoTabId>("instance");
  const [focusedTab, setFocusedTab] = useState<OracleInfoTabId>("instance");
  const [loadSummary, setLoadSummary] = useState<MasterLoadSummary | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const connection = useOracleSessionStore((state) => state.connection);
  const loadAll = useOracleInfoStore((state) => state.loadAll);
  const isLoading = useOracleInfoStore(
    (state) =>
      state.instance.isLoading ||
      state.tablespaces.isLoading ||
      state.datafiles.isLoading ||
      state.parameters.isLoading,
  );
  const selectTab = useCallback((tabId: OracleInfoTabId) => {
    setActiveTab(tabId);
    setFocusedTab(tabId);
    setLoadSummary(null);
  }, []);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number;

      switch (event.key) {
        case "ArrowRight":
          nextIndex = (currentIndex + 1) % ORACLE_INFO_TABS.length;
          break;
        case "ArrowLeft":
          nextIndex =
            (currentIndex - 1 + ORACLE_INFO_TABS.length) % ORACLE_INFO_TABS.length;
          break;
        case "Home":
          nextIndex = 0;
          break;
        case "End":
          nextIndex = ORACLE_INFO_TABS.length - 1;
          break;
        default:
          return;
      }

      const nextTab = ORACLE_INFO_TABS[nextIndex];
      if (!nextTab) {
        return;
      }

      event.preventDefault();
      setFocusedTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    },
    [],
  );

  const handleLoadAll = useCallback(async () => {
    if (!connection || isLoading) {
      return;
    }

    setLoadSummary(null);
    try {
      await loadAll(true);
      const state = useOracleInfoStore.getState();
      const failedTabs = ORACLE_INFO_TABS.filter(
        (tab) => state[tab.id].errorMessage !== null,
      ).map((tab) => ({
        label: tab.label,
        message: state[tab.id].errorMessage!,
      }));

      if (failedTabs.length > 0) {
        setLoadSummary({
          kind: "warning",
          message: `Falha ao carregar: ${failedTabs.map(({ label, message }) => `${label} — ${message}`).join("; ")}`,
        });
        return;
      }

      setLoadSummary({
        kind: "success",
        message: "As quatro abas foram atualizadas.",
      });
    } catch {
      setLoadSummary({
        kind: "warning",
        message:
          "Não foi possível concluir o carregamento das informações Oracle.",
      });
    }
  }, [connection, isLoading, loadAll]);

  return (
    <section aria-labelledby="oracle-info-title" className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Dados / Conexão Oracle
          </p>
          <h1
            className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl"
            id="oracle-info-title"
          >
            Informações Oracle
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Versão da instância, parâmetros, tablespaces e arquivos de dados.
          </p>
          {loadSummary ? (
            <p
              aria-live={loadSummary.kind === "warning" ? "assertive" : "polite"}
              className={
                loadSummary.kind === "warning"
                  ? "text-sm text-destructive"
                  : "text-sm text-muted-foreground"
              }
              role={loadSummary.kind === "warning" ? "alert" : "status"}
            >
              {loadSummary.message}
            </p>
          ) : null}
        </div>
        <Button
          aria-busy={isLoading}
          disabled={!connection || isLoading}
          onClick={() => void handleLoadAll()}
          size="sm"
          type="button"
          variant="outline"
        >
          <RefreshCw
            aria-hidden="true"
            className={isLoading ? "animate-spin motion-reduce:animate-none" : undefined}
          />
          {isLoading ? "Carregando todas as opções…" : "Carregar todas as opções"}
        </Button>
      </header>

      <div
        aria-label="Seções Informações Oracle"
        aria-orientation="horizontal"
        className="flex flex-wrap gap-1 border-b border-border pb-2"
        role="tablist"
      >
        {ORACLE_INFO_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;

          return (
            <Button
              aria-controls={`oracle-info-panel-${tab.id}`}
              aria-selected={selected}
              className={`min-w-0 ${selected ? "oracle-info-tab-selected" : ""}`}
              id={`oracle-info-tab-${tab.id}`}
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

      {ORACLE_INFO_TABS.map((tab) => {
        const selected = activeTab === tab.id;

        return (
          <div
            aria-labelledby={`oracle-info-tab-${tab.id}`}
            hidden={!selected}
            id={`oracle-info-panel-${tab.id}`}
            key={tab.id}
            role="tabpanel"
            tabIndex={0}
          >
            {selected && tab.id === "instance" ? (
              <OracleInstanceTab />
            ) : selected && tab.id === "tablespaces" ? (
              <TablespacesTab />
            ) : selected && tab.id === "datafiles" ? (
              <DatafilesTab />
            ) : selected ? (
              <OracleParametersTab />
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
