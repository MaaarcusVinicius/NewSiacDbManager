use std::thread;

use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, ProcessRefreshKind, RefreshKind, System};

use crate::application::diagnostics::SystemInfoCollector;
use crate::domain::diagnostics::{DiskInfo, MemoryInfo, ProcessorInfo, StationInfo};

/// Coleta o snapshot da estação com `sysinfo` (somente leitura, sem shell).
/// Chamado sob demanda via `get_diagnostics`; nada é persistido nem enviado à rede.
pub struct SysinfoStationCollector;

fn non_empty(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let trimmed = text.trim().to_owned();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    })
}

fn usage_percent(value: f32) -> u32 {
    if !value.is_finite() {
        return 0;
    }
    value.clamp(0.0, 100.0).round() as u32
}

impl SystemInfoCollector for SysinfoStationCollector {
    fn collect(&self) -> Option<StationInfo> {
        let mut system = System::new_with_specifics(
            RefreshKind::nothing()
                .with_cpu(CpuRefreshKind::nothing().with_cpu_usage().with_frequency())
                .with_memory(MemoryRefreshKind::nothing().with_ram().with_swap())
                .with_processes(ProcessRefreshKind::nothing()),
        );
        // O uso de CPU é a diferença entre duas leituras; a primeira é inútil.
        thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        system.refresh_cpu_usage();

        let cpus = system.cpus();
        let first_cpu = cpus.first();
        let frequencies: Vec<u64> = cpus
            .iter()
            .map(|cpu| cpu.frequency())
            .filter(|frequency| *frequency > 0)
            .collect();
        let frequency_mhz = if frequencies.is_empty() {
            None
        } else {
            Some(frequencies.iter().sum::<u64>() / u64::try_from(frequencies.len()).unwrap_or(1))
        };

        let processor = ProcessorInfo {
            name: first_cpu.and_then(|cpu| {
                let brand = cpu.brand().trim();
                if brand.is_empty() {
                    non_empty(Some(cpu.name().to_owned()))
                } else {
                    Some(brand.to_owned())
                }
            }),
            vendor_id: first_cpu.and_then(|cpu| non_empty(Some(cpu.vendor_id().to_owned()))),
            frequency_mhz,
            physical_cores: System::physical_core_count()
                .and_then(|count| u32::try_from(count).ok())
                .filter(|count| *count > 0),
            logical_cores: u32::try_from(cpus.len()).unwrap_or(u32::MAX),
            usage_percent: usage_percent(system.global_cpu_usage()),
            per_cpu_usage_percent: cpus
                .iter()
                .map(|cpu| usage_percent(cpu.cpu_usage()))
                .collect(),
            process_count: system.processes().len(),
        };

        let memory = MemoryInfo {
            total_bytes: system.total_memory(),
            used_bytes: system.used_memory(),
            available_bytes: system.available_memory(),
            free_bytes: system.free_memory(),
            swap_total_bytes: system.total_swap(),
            swap_used_bytes: system.used_swap(),
        };

        let system_drive = std::env::var("SystemDrive").unwrap_or_default();
        let mut disks: Vec<DiskInfo> = Disks::new_with_refreshed_list()
            .iter()
            .filter_map(|disk| {
                let total_bytes = disk.total_space();
                if total_bytes == 0 {
                    return None;
                }
                let available_bytes = disk.available_space().min(total_bytes);
                let mount_point = disk.mount_point().to_string_lossy().into_owned();
                let kind = match disk.kind() {
                    sysinfo::DiskKind::SSD => "SSD".to_owned(),
                    sysinfo::DiskKind::HDD => "HDD".to_owned(),
                    other => {
                        let label = format!("{other:?}");
                        if label.starts_with("Unknown") {
                            "Unknown".to_owned()
                        } else {
                            label
                        }
                    }
                };
                Some(DiskInfo {
                    is_system_volume: !system_drive.is_empty()
                        && mount_point
                            .to_ascii_lowercase()
                            .starts_with(&system_drive.to_ascii_lowercase()),
                    mount_point,
                    name: disk.name().to_string_lossy().into_owned(),
                    file_system: disk.file_system().to_string_lossy().into_owned(),
                    kind,
                    total_bytes,
                    available_bytes,
                    used_bytes: total_bytes.saturating_sub(available_bytes),
                    is_removable: disk.is_removable(),
                })
            })
            .collect();
        disks.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));

        // Sem CPU/RAM detectáveis não há snapshot útil a exibir.
        if processor.logical_cores == 0 && memory.total_bytes == 0 && disks.is_empty() {
            return None;
        }

        Some(StationInfo {
            host_name: non_empty(System::host_name()),
            operating_system_name: non_empty(System::long_os_version())
                .or_else(|| non_empty(System::name())),
            os_version: non_empty(System::os_version()),
            kernel_version: non_empty(System::kernel_version()),
            uptime_seconds: System::uptime(),
            boot_time_seconds: System::boot_time(),
            processor,
            memory,
            disks,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_a_plausible_snapshot_on_this_machine() {
        let station = SysinfoStationCollector
            .collect()
            .expect("sysinfo should collect a snapshot on a supported system");

        assert!(station.processor.logical_cores > 0);
        assert!(station.processor.name.is_some());
        assert!(station.memory.total_bytes > 0);
        assert!(!station.disks.is_empty());
        assert!(
            station
                .disks
                .iter()
                .any(|disk| disk.is_system_volume && disk.total_bytes > 0)
        );
    }
}
