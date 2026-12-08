import { AppShell } from "@/components/layout/AppShell";
import { BackendLoadingOverlay } from "@/components/ui/backend-loading-overlay";
import { ToastViewport } from "@/components/ui/toast";
import { AppearancePage } from "@/features/appearance/AppearancePage";
import { DbaUsersPage } from "@/features/dba/DbaUsersPage";
import { OracleInfoPage } from "@/features/dba/OracleInfoPage";
import { DiagnosticsPage } from "@/features/diagnostics/DiagnosticsPage";
import { OracleProductsPage } from "@/features/oracle/OracleProductsPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { useNavigationStore } from "@/stores/navigation-store";

export function App() {
  const activeView = useNavigationStore((state) => state.activeView);
  const navigateTo = useNavigationStore((state) => state.navigateTo);

  return (
    <>
      <AppShell activeView={activeView} onNavigate={navigateTo}>
        {activeView === "diagnostics" ? (
          <DiagnosticsPage />
        ) : activeView === "oracle" ? (
          <OracleProductsPage />
        ) : activeView === "oracle-dba" ? (
          <DbaUsersPage />
        ) : activeView === "oracle-info" ? (
          <OracleInfoPage />
        ) : activeView === "appearance" ? (
          <AppearancePage />
        ) : (
          <OverviewPage onNavigate={navigateTo} />
        )}
      </AppShell>
      <ToastViewport />
      <BackendLoadingOverlay />
    </>
  );
}
