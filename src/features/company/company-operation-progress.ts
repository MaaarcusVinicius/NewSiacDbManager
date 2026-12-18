import type {
  CompanyOperationKind,
  CompanyOperationProgressEvent,
} from "@/infrastructure/tauri/events";

export function createInitialCompanyOperationProgress(
  operation: CompanyOperationKind,
  total: number,
  tablesTotal: number,
): CompanyOperationProgressEvent {
  return {
    operation,
    stage: "validating",
    total,
    processed: 0,
    tablesTotal,
    tablesCompleted: 0,
    currentTable: null,
    currentColumn: null,
    affectedRows: 0,
  };
}
