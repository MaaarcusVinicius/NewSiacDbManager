use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DatabaseStatus {
    Connected,
    Unavailable,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseHealth {
    pub status: DatabaseStatus,
    pub schema_version: u32,
}

/// Snapshot somente leitura da estação local, coletado sob demanda pelo backend.
/// Campos desconhecidos são `None`/vazios em vez de valores inventados.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StationInfo {
    pub host_name: Option<String>,
    pub operating_system_name: Option<String>,
    pub os_version: Option<String>,
    pub kernel_version: Option<String>,
    pub uptime_seconds: u64,
    pub boot_time_seconds: u64,
    pub processor: ProcessorInfo,
    pub memory: MemoryInfo,
    pub disks: Vec<DiskInfo>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessorInfo {
    pub name: Option<String>,
    pub vendor_id: Option<String>,
    /// Média das frequências reportadas pelos núcleos lógicos, em MHz.
    /// No Windows o `sysinfo` reporta a frequência base/nominal.
    pub frequency_mhz: Option<u64>,
    pub physical_cores: Option<u32>,
    pub logical_cores: u32,
    /// Uso global arredondado para inteiro (0–100).
    pub usage_percent: u32,
    /// Uso por núcleo lógico (0–100), na ordem reportada pelo sistema.
    pub per_cpu_usage_percent: Vec<u32>,
    pub process_count: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub free_bytes: u64,
    pub swap_total_bytes: u64,
    pub swap_used_bytes: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    /// Ponto de montagem/volume, ex.: `C:\`.
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    /// `SSD`, `HDD` ou `Unknown` conforme o sistema reporta.
    pub kind: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub is_removable: bool,
    pub is_system_volume: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsReport {
    pub app_name: String,
    pub app_version: String,
    pub operating_system: String,
    pub architecture: String,
    pub database: DatabaseHealth,
    /// `None` quando a coleta da estação falhou; o restante do diagnóstico
    /// permanece válido (degradação graciosa, Issue #12).
    pub station: Option<StationInfo>,
}
