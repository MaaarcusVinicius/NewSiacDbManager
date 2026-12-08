use std::future::Future;

use new_siac_db_manager_lib::application::diagnostics::{
    ApplicationError, DiagnosticsRepository, DiagnosticsService, RepositoryError, RuntimeMetadata,
};
use new_siac_db_manager_lib::domain::diagnostics::{DatabaseHealth, DatabaseStatus};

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
}

#[tokio::test]
async fn maps_repository_failure_to_a_typed_application_error() {
    let repository = FakeDiagnosticsRepository(Err(RepositoryError::DatabaseUnavailable));
    let service = DiagnosticsService::new(repository, runtime_metadata());

    let result = service.execute().await;

    assert!(matches!(result, Err(ApplicationError::DatabaseUnavailable)));
}
