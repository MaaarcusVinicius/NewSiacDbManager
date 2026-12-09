import type { BackupRestoreTableFilter } from "@/infrastructure/tauri/commands";

export type TableFilterMode = "all" | "tables" | "exclude";

/**
 * Legacy-compatible table list parsing: uppercase, split on commas,
 * whitespace or semicolons, drop empties and duplicates (first wins).
 */
export function parseTableList(value: string): string[] {
  const seen = new Set<string>();
  const tables: string[] = [];
  for (const item of value.split(/[\s,;]+/)) {
    const normalized = item.trim().toUpperCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    tables.push(normalized);
  }
  return tables;
}

export interface BuiltTableFilter {
  filter: BackupRestoreTableFilter | null;
  error: string | null;
}

export function buildTableFilter(
  mode: TableFilterMode,
  rawTables: string,
): BuiltTableFilter {
  if (mode === "all") {
    return { filter: null, error: null };
  }
  const tables = parseTableList(rawTables);
  if (tables.length === 0) {
    return { filter: null, error: "Informe ao menos uma tabela." };
  }
  return { filter: { kind: mode, tables }, error: null };
}
