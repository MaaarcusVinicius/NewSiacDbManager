import type { DiskInfo, StationInfo } from "@/infrastructure/tauri/commands";

const GIB = 1024 ** 3;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 GB";
  }
  const gigabytes = bytes / GIB;
  const decimals = gigabytes >= 100 ? 0 : 1;
  return `${gigabytes.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} GB`;
}

export function formatFrequency(mhz: number | null): string | null {
  if (mhz === null || mhz <= 0) {
    return null;
  }
  if (mhz < 1000) {
    return `${mhz.toLocaleString("pt-BR")} MHz`;
  }
  return `${(mhz / 1000).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} GHz`;
}

export function formatUptime(totalSeconds: number): string {
  if (totalSeconds <= 0) {
    return "menos de 1 min";
  }
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes}min`);
  return parts.join(" ");
}

export function percent(used: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}

export function vendorLabel(vendorId: string | null): string | null {
  if (!vendorId) return null;
  if (vendorId === "GenuineIntel") return "Intel";
  if (vendorId === "AuthenticAMD") return "AMD";
  return vendorId;
}

export function diskKindLabel(kind: string): string {
  if (kind === "SSD" || kind === "HDD") return kind;
  if (kind === "Unknown") return "Desconhecido";
  return kind;
}

export function systemDisk(disks: DiskInfo[]): DiskInfo | undefined {
  return disks.find((disk) => disk.isSystemVolume) ?? disks[0];
}

/** Build numérica do SO: prefere o kernel; senão extrai de `11 (26300)`. */
export function osBuildLabel(station: StationInfo): string | null {
  if (station.kernelVersion) return station.kernelVersion;
  if (!station.osVersion) return null;
  const match = station.osVersion.match(/\((\d+)\)/);
  return match?.[1] ?? station.osVersion;
}

export function buildStationSummaryText(station: StationInfo): string {
  const { processor, memory } = station;
  const frequency = formatFrequency(processor.frequencyMhz);
  const build = osBuildLabel(station);
  const osLine = [
    station.operatingSystemName,
    build ? `build ${build}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const diskLines = station.disks.map((disk) => {
    const traits = [
      disk.fileSystem || null,
      diskKindLabel(disk.kind),
      disk.isSystemVolume ? "sistema" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return `- ${disk.mountPoint} (${traits}): ${formatBytes(disk.availableBytes)} livres de ${formatBytes(disk.totalBytes)} (${percent(disk.usedBytes, disk.totalBytes)}% usado)`;
  });

  return [
    "Diagnóstico da estação — NewSiacDbManager",
    station.hostName ? `Computador: ${station.hostName}` : null,
    osLine ? `Sistema: ${osLine}` : null,
    `Tempo de atividade: ${formatUptime(station.uptimeSeconds)}`,
    [
      `Processador: ${processor.name ?? "não identificado"}`,
      `uso ${processor.usagePercent}%`,
      processor.physicalCores ? `${processor.physicalCores} núcleos físicos` : null,
      `${processor.logicalCores} lógicos`,
      frequency,
      `${processor.processCount} processos`,
    ]
      .filter(Boolean)
      .join(" · "),
    `Memória RAM: ${formatBytes(memory.usedBytes)} usados de ${formatBytes(memory.totalBytes)} (${percent(memory.usedBytes, memory.totalBytes)}%) · ${formatBytes(memory.availableBytes)} disponíveis`,
    "Discos:",
    ...diskLines,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}
