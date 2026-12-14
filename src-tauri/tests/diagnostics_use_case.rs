use std::future::Future;

use new_siac_db_manager_lib::application::diagnostics::{
    ApplicationError, DiagnosticsRepository, DiagnosticsService, RepositoryError, RuntimeMetadata,
    SystemInfoCollector,
};
use new_siac_db_manager_lib::domain::diagnostics::{
    DatabaseHealth, DatabaseStatus, DiskInfo, MemoryInfo, ProcessorInfo, StationInfo,
};

#[derive(Clone)]
struct FakeDiagnosticsRepository(Result<DatabaseHealth, RepositoryError>);

impl DiagnosticsRepository for FakeDiagnosticsRepository {
    fn inspect(&self) -> impl Future<Output = Result<DatabaseHealth, RepositoryError>> + Send + '_ {
        let result = self.0.clone();
        async move { result }
    }
}

fn runtime_metadata() -> RuntimeMetadata {
    RuntimeMetadata {
        app_name: "NewSiacDbManager".to_owned(),
        app_version: "0.1.0".to_owned(),
        operating_system: "Windows".to_owned(),
        architecture: "x86_64".to_owned(),
    }
}

#[tokio::test]
async fn returns_controlled_runtime_and_database_diagnostics() {
    let repository = FakeDiagnosticsRepository(Ok(DatabaseHealth {
        status: DatabaseStatus::Connected,
        schema_version: 1,
    }));
    let service = DiagnosticsService::new(repository, runtime_metadata());

    let report = service
        .execute()
        .await
        .expect("healthy database is reported");

    assert_eq!(report.app_name, "NewSiacDbManager");
    assert_eq!(report.app_version, "0.1.0");
    assert_eq!(report.operating_system, "Windows");
    assert_eq!(report.architecture, "x86_64");
    assert_eq!(report.database.status, DatabaseStatus::Connected);
    assert_eq!(report.database.schema_version, 1);
    // Sem coletor configurado, a estação degrada para None sem erro global.
    assert_eq!(report.station, None);
}

struct FakeStationCollector(Option<StationInfo>);

impl SystemInfoCollector for FakeStationCollector {
    fn collect(&self) -> Option<StationInfo> {
        self.0.clone()
    }
}

fn fake_station() -> StationInfo {
    StationInfo {
        host_name: Some("ESTACAO-01".to_owned()),
        operating_system_name: Some("Windows 11 Pro".to_owned()),
        os_version: Some("10.0.26200".to_owned()),
        kernel_version: None,
        uptime_seconds: 23_580,
        boot_time_seconds: 1_700_000_000,
        processor: ProcessorInfo {
            name: Some("Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz".to_owned()),
            vendor_id: Some("GenuineIntel".to_owned()),
            frequency_mhz: Some(3_300),
            physical_cores: Some(6),
            logical_cores: 12,
            usage_percent: 11,
            per_cpu_usage_percent: vec![10, 12],
            process_count: 340,
        },
        memory: MemoryInfo {
            total_bytes: 25_769_803_776,
            used_bytes: 21_685_182_464,
            available_bytes: 4_084_621_312,
            free_bytes: 1_000_000_000,
            swap_total_bytes: 0,
            swap_used_bytes: 0,
        },
        disks: vec![DiskInfo {
            mount_point: "C:\\".to_owned(),
            name: "C:".to_owned(),
            file_system: "NTFS".to_owned(),
            kind: "SSD".to_owned(),
            total_bytes: 253_000_000_000,
            available_bytes: 23_000_000_000,
            used_bytes: 230_000_000_000,
            is_removable: false,
            is_system_volume: true,
        }],
    }
}

#[tokio::test]
async fn includes_the_collected_station_snapshot() {
    let repository = FakeDiagnosticsRepository(Ok(DatabaseHealth {
        status: DatabaseStatus::Connected,
        schema_version: 1,
    }));
    let service = DiagnosticsService::new(repository, runtime_metadata())
        .with_system_info_collector(FakeStationCollector(Some(fake_station())));

    let report = service
        .execute()
        .await
        .expect("healthy database is reported");

    assert_eq!(report.station, Some(fake_station()));
}

#[tokio::test]
async fn station_collection_failure_degrades_without_failing_diagnostics() {
    let repository = FakeDiagnosticsRepository(Ok(DatabaseHealth {
        status: DatabaseStatus::Connected,
        schema_version: 1,
    }));
    let service = DiagnosticsService::new(repository, runtime_metadata())
        .with_system_info_collector(FakeStationCollector(None));

    let report = service
        .execute()
        .await
        .expect("diagnostics stay available without the station snapshot");

    assert_eq!(report.station, None);
    assert_eq!(report.database.status, DatabaseStatus::Connected);
}

#[tokio::test]
async fn maps_repository_failure_to_a_typed_application_error() {
    let repository = FakeDiagnosticsRepository(Err(RepositoryError::DatabaseUnavailable));
    let service = DiagnosticsService::new(repository, runtime_metadata());

    let result = service.execute().await;

    assert!(matches!(result, Err(ApplicationError::DatabaseUnavailable)));
}
