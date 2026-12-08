import { listen } from "@tauri-apps/api/event";

export interface BackendReadyEvent {
  databaseStatus: "connected" | "unavailable";
  schemaVersion: number;
}

export function listenBackendReady(
  handler: (payload: BackendReadyEvent) => void,
): Promise<() => void> {
  return listen<BackendReadyEvent>("system:backend-ready", ({ payload }) => {
    handler(payload);
  });
}
