/**
 * Derives the local log path from the local dump path by mirroring the
 * directory and file basename, keeping only the `.log` extension.
 *
 * Examples:
 * - `D:\Backup\backup.dmp` -> `D:\Backup\backup.log`
 * - `C:/backups/schema.DMP` -> `C:/backups/schema.log`
 * - `C:\backups\schema` -> `C:\backups\schema.log`
 * - `C:\backups\` -> `C:\backups\backup.log`
 * - `` -> ``
 */
export function deriveLogPathFromDumpPath(dumpPath: string): string {
  const trimmed = dumpPath.trim();
  if (!trimmed) return "";

  const separatorIndex = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  const directory = separatorIndex >= 0 ? trimmed.slice(0, separatorIndex + 1) : "";
  const fileName = separatorIndex >= 0 ? trimmed.slice(separatorIndex + 1) : trimmed;

  if (!fileName) {
    return `${directory}backup.log`;
  }

  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex > 0) {
    return `${directory}${fileName.slice(0, dotIndex)}.log`;
  }

  return `${directory}${fileName}.log`;
}
