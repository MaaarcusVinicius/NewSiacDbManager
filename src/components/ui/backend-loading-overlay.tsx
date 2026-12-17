import { RefreshCw } from "lucide-react";
import { useBackendActivityStore } from "@/stores/backend-activity-store";

export function BackendLoadingOverlay() {
  const pendingCount = useBackendActivityStore((state) => state.pendingCount);
  const overlaySuppressedCount = useBackendActivityStore(
    (state) => state.overlaySuppressedCount,
  );

  if (pendingCount - overlaySuppressedCount <= 0) {
    return null;
  }

  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="fixed inset-0 z-[70] grid place-items-center bg-background/70 p-4 backdrop-blur-[2px]"
      role="status"
    >
      <div className="flex items-center gap-4 rounded-[var(--radius-surface)] border border-border bg-card px-6 py-5 text-card-foreground shadow-lg">
        <RefreshCw
          aria-hidden="true"
          className="size-7 shrink-0 animate-spin text-primary motion-reduce:animate-none"
        />
        <div className="space-y-1">
          <p className="text-sm font-semibold">Aguarde</p>
          <p className="text-sm leading-5 text-muted-foreground">
            Processando comando no backend.
          </p>
        </div>
      </div>
    </div>
  );
}
