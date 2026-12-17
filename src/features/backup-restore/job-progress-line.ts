const CLASSIC_TABLE_LINE =
  /^\s*(?:\.\s*)+(importing|exporting)\s+table\s+(?:"([^"]+)"|([A-Za-z0-9_$#]+))/i;
const DATAPUMP_TABLE_LINE =
  /^\s*(?:\.\s*)+(imported|exported)\s+"([^"]+)"\."([^"]+)"/i;

/**
 * Extrai a posição atual do utilitário Oracle a partir da saída segura
 * acumulada para exibição em uma única linha no card do job ativo.
 * Prioriza a última linha de tabela do modo clássico
 * (`. importing/exporting table "TABELA"`) ou do Data Pump
 * (`. . imported/exported "DONO"."TABELA"`) e usa a última linha não vazia
 * como fallback (avisos e outras fases).
 */
export function extractJobProgressLine(
  safeOutput?: string | null,
): string | null {
  if (!safeOutput) return null;
  const lines = safeOutput.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line) continue;
    const classic = CLASSIC_TABLE_LINE.exec(line);
    if (classic) {
      const direction = classic[1];
      const table = classic[2] ?? classic[3];
      if (!direction || !table) continue;
      return `. ${direction.toLowerCase()} table "${table}"`;
    }
    const datapump = DATAPUMP_TABLE_LINE.exec(line);
    if (datapump) {
      const direction = datapump[1];
      const owner = datapump[2];
      const table = datapump[3];
      if (!direction || !owner || !table) continue;
      const verb = direction.toLowerCase().startsWith("import")
        ? "importing"
        : "exporting";
      return `. ${verb} table "${owner}"."${table}"`;
    }
  }
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.replace(/\s+/g, " ").trim();
    if (line) return line;
  }
  return null;
}
