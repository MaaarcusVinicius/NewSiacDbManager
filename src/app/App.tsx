import { useEffect, useRef } from "react";
import { isAgendaView } from "@/app/routes";
import { AppShell } from "@/components/layout/AppShell";
import { BackendLoadingOverlay } from "@/components/ui/backend-loading-overlay";
import { ToastViewport } from "@/components/ui/toast";
import { AgendaGate } from "@/features/agenda/AgendaGate";
import { AgendaPage } from "@/features/agenda/AgendaPage";
import { ClientsPage } from "@/features/agenda/ClientsPage";
import { ProfessionalsPage } from "@/features/agenda/ProfessionalsPage";
import { AppearancePage } from "@/features/appearance/AppearancePage";
import { DbaUsersPage } from "@/features/dba/DbaUsersPage";
import { OracleInfoPage } from "@/features/dba/OracleInfoPage";
import { BackupRestorePage } from "@/features/backup-restore/BackupRestorePage";
import { CompanyChangePage } from "@/features/company/CompanyChangePage";
import { CompanyDeletePage } from "@/features/company/CompanyDeletePage";
import { DatabaseObjectsPage } from "@/features/dba/DatabaseObjectsPage";
import { FinancialPage } from "@/features/movement/FinancialPage";
import { MovementHistoryPage } from "@/features/movement/MovementHistoryPage";
import { DiagnosticsPage } from "@/features/diagnostics/DiagnosticsPage";
import { OracleProductsPage } from "@/features/oracle/OracleProductsPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { useAgendaAccessStore } from "@/stores/agenda-access-store";
import { useBackupRestoreStore } from "@/stores/backup-restore-store";
import { useNavigationStore } from "@/stores/navigation-store";

export function App() {
  const activeView = useNavigationStore((state) => state.activeView);
  const navigateTo = useNavigationStore((state) => state.navigateTo);
  const beginBackupRestoreListening = useBackupRestoreStore((state) => state.beginListening);

  useEffect(() => {
    void beginBackupRestoreListening().catch(() => undefined);
  }, [beginBackupRestoreListening]);

  // Sair da Agenda encerra a sessão do módulo: ao voltar para qualquer tela
  // dela, o gate pede a senha novamente (decisão do usuário, 2026-12-09).
  const lockAgendaAccess = useAgendaAccessStore((state) => state.lock);
  const previousViewRef = useRef(activeView);
  useEffect(() => {
    const previousView = previousViewRef.current;
    previousViewRef.current = activeView;
    if (isAgendaView(previousView) && !isAgendaView(activeView)) {
      void lockAgendaAccess().catch(() => undefined);
    }
  }, [activeView, lockAgendaAccess]);

  return (
    <>
      <AppShell activeView={activeView} onNavigate={navigateTo}>
        {activeView === "diagnostics" ? (
          <DiagnosticsPage />
        ) : activeView === "movement-financial" ? (
          <FinancialPage onConnectOracle={() => navigateTo("oracle")} />
        ) : activeView === "movement-history" ? (
          <MovementHistoryPage
            onConnectOracle={() => navigateTo("oracle")}
            onOpenFinancial={() => navigateTo("movement-financial")}
          />
        ) : activeView === "movement" ? (
          <FinancialPage onConnectOracle={() => navigateTo("oracle")} />
        ) : activeView === "oracle" ? (
          <OracleProductsPage />
        ) : activeView === "company-change" || activeView === "company" ? (
          <CompanyChangePage
            onConnectOracle={() => navigateTo("oracle")}
          />
        ) : activeView === "company-delete" ? (
          <CompanyDeletePage
            onConnectOracle={() => navigateTo("oracle")}
          />
        ) : activeView === "oracle-objects" ? (
          <DatabaseObjectsPage
            onConnectOracle={() => navigateTo("oracle")}
          />
        ) : activeView === "oracle-dba" ? (
          <DbaUsersPage />
        ) : activeView === "backup-restore" ? (
          <BackupRestorePage />
        ) : activeView === "oracle-info" ? (
          <OracleInfoPage />
        ) : activeView === "appearance" ? (
          <AppearancePage />
        ) : activeView === "agenda" ? (
          <AgendaGate>
            <AgendaPage />
          </AgendaGate>
        ) : activeView === "agenda-clients" ? (
          <AgendaGate>
            <ClientsPage />
          </AgendaGate>
        ) : activeView === "agenda-professionals" ? (
          <AgendaGate>
            <ProfessionalsPage />
          </AgendaGate>
        ) : (
          <OverviewPage onNavigate={navigateTo} />
        )}
      </AppShell>
      <ToastViewport />
      <BackendLoadingOverlay />
    </>
  );
}
