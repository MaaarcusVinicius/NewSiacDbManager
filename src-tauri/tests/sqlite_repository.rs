use new_siac_db_manager_lib::application::diagnostics::DiagnosticsRepository;
use new_siac_db_manager_lib::domain::diagnostics::DatabaseStatus;
use new_siac_db_manager_lib::infrastructure::sqlite::SqliteDiagnosticsRepository;
use sqlx::sqlite::SqliteConnectOptions;

#[tokio::test]
async fn applies_foundation_and_saved_connection_migrations() {
    let repository = SqliteDiagnosticsRepository::connect_with_options(
        SqliteConnectOptions::new().in_memory(true),
    )
    .await
    .expect("in-memory SQLite initializes");

    let health = repository
        .inspect()
        .await
        .expect("initialized database reports health");

    assert_eq!(health.status, DatabaseStatus::Connected);
    // 4 = fundação + conexões salvas + módulo Agenda + e-mail da Agenda
    assert_eq!(health.schema_version, 4);
}
