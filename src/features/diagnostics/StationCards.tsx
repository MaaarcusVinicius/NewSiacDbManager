import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { StationInfo } from "@/infrastructure/tauri/commands";
import {
  buildStationSummaryText,
  diskKindLabel,
  formatBytes,
  formatFrequency,
  formatUptime,
  osBuildLabel,
  percent,
  systemDisk,
  vendorLabel,
} from "./station-format";

type StationSectionId = "processor" | "memory" | "disks";

function UsageBar({ label, value }: { label: string; value: number }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      aria-label={label}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={clamped}
      className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
      role="progressbar"
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] motion-reduce:transition-none",
          clamped >= 90
            ? "bg-destructive"
            : clamped >= 75
              ? "bg-warning"
              : "bg-primary",
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  if (value === null || value === "") {
    return null;
  }
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-sm font-medium break-words">{value}</dd>
    </div>
  );
}

interface StationCardProps {
  id: StationSectionId;
  title: string;
  icon: React.ReactNode;
  headline: string;
  subline: string;
  footer: string;
  usage: number;
  usageLabel: string;
  children: React.ReactNode;
}

function StationCard({
  id,
  title,
  icon,
  headline,
  subline,
  footer,
  usage,
  usageLabel,
  children,
}: StationCardProps) {
  return (
    <Card size="sm">
      <div className="flex flex-col gap-3 px-4 py-1">
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="grid size-8 place-items-center rounded-[var(--radius-control)] bg-accent text-accent-foreground">
            {icon}
          </span>
          <span className="technical-label text-[11px] font-medium tracking-[0.16em] uppercase">
            {title}
          </span>
        </span>
        <span className="min-h-10 text-base leading-snug font-semibold tracking-[-0.01em] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
          {headline}
        </span>
        <span className="text-sm text-muted-foreground">{subline}</span>
        <UsageBar label={usageLabel} value={usage} />
        <span className="text-xs text-muted-foreground">{footer}</span>
      </div>
      <CardContent
        aria-label={`Detalhes técnicos — ${title.toLowerCase()}`}
        className="border-t pt-3"
        id={`station-${id}-details`}
        role="region"
      >
        {children}
      </CardContent>
    </Card>
  );
}

interface StationSectionProps {
  station: StationInfo | null;
  isFetching: boolean;
  onRetry: () => void;
}

export function StationSection({ station, isFetching, onRetry }: StationSectionProps) {
  const [copied, setCopied] = useState(false);
  const copyTimeout = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimeout.current), []);

  const copySummary = async () => {
    if (!station) return;
    try {
      await navigator.clipboard.writeText(buildStationSummaryText(station));
      setCopied(true);
      window.clearTimeout(copyTimeout.current);
      copyTimeout.current = window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // Clipboard indisponível (permissão/contexto): nada a copiar de forma segura.
    }
  };

  if (!station) {
    return (
      <section aria-labelledby="station-title" className="space-y-3">
        <h2 id="station-title" className="text-lg font-semibold tracking-[-0.02em]">
          Informações da estação
        </h2>
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-surface)] border border-dashed bg-card/60 p-5"
          role="status"
        >
          <p className="max-w-xl text-sm leading-6 text-muted-foreground">
            As informações do processador, memória RAM e discos não puderam ser
            coletadas nesta estação. O diagnóstico do aplicativo continua
            disponível abaixo.
          </p>
          <Button disabled={isFetching} onClick={onRetry} size="sm" variant="outline">
            <RefreshCw
              aria-hidden="true"
              className={isFetching ? "animate-spin motion-reduce:animate-none" : ""}
            />
            Tentar coletar de novo
          </Button>
        </div>
      </section>
    );
  }

  const { processor, memory, disks } = station;
  const frequency = formatFrequency(processor.frequencyMhz);
  const memoryPercent = percent(memory.usedBytes, memory.totalBytes);
  const primaryDisk = systemDisk(disks);
  const disksTotal = disks.reduce((sum, disk) => sum + disk.totalBytes, 0);
  const disksUsed = disks.reduce((sum, disk) => sum + disk.usedBytes, 0);
  const disksPercent = percent(disksUsed, disksTotal);
  const bootDate =
    station.bootTimeSeconds > 0
      ? new Date(station.bootTimeSeconds * 1000).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;

  return (
    <section aria-labelledby="station-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="technical-label text-[11px] font-medium tracking-[0.22em] text-muted-foreground uppercase">
            Estação local
          </p>
          <h2 id="station-title" className="text-xl font-semibold tracking-[-0.03em]">
            Informações da estação
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <Monitor aria-hidden="true" className="size-4" />
            <span className="font-medium text-foreground">
              {station.hostName ?? "Computador"}
            </span>
            {station.operatingSystemName ? <span>· {station.operatingSystemName}</span> : null}
            {osBuildLabel(station) ? <span>· Build {osBuildLabel(station)}</span> : null}
            <span>· ligado há {formatUptime(station.uptimeSeconds)}</span>
          </p>
        </div>
        <Button onClick={() => void copySummary()} size="sm" variant="outline">
          {copied ? (
            <Check aria-hidden="true" className="text-success" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          {copied ? "Copiado!" : "Copiar resumo"}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <StationCard
          footer={[
            processor.physicalCores ? `${processor.physicalCores} núcleos` : null,
            `${processor.logicalCores} lógicos`,
            frequency,
          ]
            .filter(Boolean)
            .join(" · ")}
          headline={processor.name ?? "Processador não identificado"}
          icon={<Cpu aria-hidden="true" className="size-4" />}
          id="processor"
          subline={`Uso atual de ${processor.usagePercent}%`}
          title="Processador"
          usage={processor.usagePercent}
          usageLabel={`Uso do processador: ${processor.usagePercent}%`}
        >
          <dl className="divide-y divide-border/60">
            <DetailRow label="Nome" value={processor.name} />
            <DetailRow label="Fabricante" value={vendorLabel(processor.vendorId)} />
            <DetailRow label="Uso atual" value={`${processor.usagePercent}%`} />
            <DetailRow label="Frequência base" value={frequency} />
            <DetailRow
              label="Núcleos físicos"
              value={processor.physicalCores?.toString() ?? null}
            />
            <DetailRow label="Processadores lógicos" value={processor.logicalCores.toString()} />
            <DetailRow label="Processos em execução" value={processor.processCount.toLocaleString("pt-BR")} />
            <DetailRow label="Inicializado em" value={bootDate} />
          </dl>
          {processor.perCpuUsagePercent.length > 1 ? (
            <div className="space-y-2 border-t border-border/60 pt-3">
              <p className="text-xs text-muted-foreground">Uso por núcleo lógico</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                {processor.perCpuUsagePercent.map((usage, index) => (
                  <div className="flex items-center gap-2" key={index}>
                    <span className="w-6 shrink-0 text-[10px] text-muted-foreground">
                      {index + 1}
                    </span>
                    <UsageBar label={`Núcleo lógico ${index + 1}: ${usage}%`} value={usage} />
                    <span className="w-8 shrink-0 text-right text-[10px] text-muted-foreground">
                      {usage}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </StationCard>

        <StationCard
          footer={`${formatBytes(memory.availableBytes)} disponíveis · ${memoryPercent}% em uso`}
          headline={`${formatBytes(memory.usedBytes)} de ${formatBytes(memory.totalBytes)} em uso`}
          icon={<MemoryStick aria-hidden="true" className="size-4" />}
          id="memory"
          subline={`RAM instalada ${formatBytes(memory.totalBytes)}`}
          title="Memória RAM"
          usage={memoryPercent}
          usageLabel={`Uso de memória RAM: ${memoryPercent}%`}
        >
          <dl className="divide-y divide-border/60">
            <DetailRow label="Total instalada" value={formatBytes(memory.totalBytes)} />
            <DetailRow label="Em uso" value={`${formatBytes(memory.usedBytes)} (${memoryPercent}%)`} />
            <DetailRow label="Disponível" value={formatBytes(memory.availableBytes)} />
            <DetailRow label="Swap/paginação total" value={formatBytes(memory.swapTotalBytes)} />
            <DetailRow label="Swap/paginação em uso" value={formatBytes(memory.swapUsedBytes)} />
          </dl>
        </StationCard>

        <StationCard
          footer={
            primaryDisk
              ? `${formatBytes(primaryDisk.availableBytes)} livres em ${primaryDisk.mountPoint}`
              : "Nenhum volume detectado"
          }
          headline={
            primaryDisk
              ? `${formatBytes(primaryDisk.availableBytes)} livres de ${formatBytes(primaryDisk.totalBytes)}`
              : "Discos não detectados"
          }
          icon={<HardDrive aria-hidden="true" className="size-4" />}
          id="disks"
          subline={
            primaryDisk
              ? `Disco do sistema (${primaryDisk.mountPoint})`
              : "Armazenamento local"
          }
          title="Discos"
          usage={primaryDisk ? percent(primaryDisk.usedBytes, primaryDisk.totalBytes) : disksPercent}
          usageLabel={`Uso do disco do sistema: ${primaryDisk ? percent(primaryDisk.usedBytes, primaryDisk.totalBytes) : disksPercent}%`}
        >
          {disks.length > 0 ? (
            <div className="space-y-4">
              {disks.map((disk) => (
                <div className="space-y-1.5" key={disk.mountPoint}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">
                      {disk.mountPoint.replace(/\\$/, "")}
                      {disk.isSystemVolume ? (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          (sistema)
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(disk.availableBytes)} livres de {formatBytes(disk.totalBytes)}
                    </p>
                  </div>
                  <UsageBar
                    label={`${disk.mountPoint}: ${percent(disk.usedBytes, disk.totalBytes)}% usado`}
                    value={percent(disk.usedBytes, disk.totalBytes)}
                  />
                  <dl>
                    <DetailRow
                      label="Tipo"
                      value={[
                        diskKindLabel(disk.kind),
                        disk.fileSystem || null,
                        disk.isRemovable ? "removível" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                    <DetailRow label="Usado" value={formatBytes(disk.usedBytes)} />
                    <DetailRow label="Livre" value={formatBytes(disk.availableBytes)} />
                  </dl>
                </div>
              ))}
              <dl className="border-t border-border/60 pt-2">
                <DetailRow
                  label="Todos os volumes"
                  value={`${formatBytes(disksUsed)} usados de ${formatBytes(disksTotal)} (${disksPercent}%)`}
                />
              </dl>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nenhum disco ou volume foi detectado nesta coleta.
            </p>
          )}
        </StationCard>
      </div>
    </section>
  );
}
