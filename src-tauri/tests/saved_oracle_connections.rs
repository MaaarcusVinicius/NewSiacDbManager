use std::time::Duration;

use new_siac_db_manager_lib::application::saved_oracle_connections::SavedOracleConnectionRepositoryError;
use new_siac_db_manager_lib::infrastructure::{
    saved_oracle_connections::SavedOracleConnectionRepository, sqlite::SqliteDiagnosticsRepository,
};
use sqlx::sqlite::SqliteConnectOptions;

async fn repository() -> SavedOracleConnectionRepository {
    let diagnostics = SqliteDiagnosticsRepository::connect_with_options(
        SqliteConnectOptions::new()
            .in_memory(true)
            .busy_timeout(Duration::from_secs(5)),
    )
    .await
    .expect("in-memory SQLite initializes and applies migrations");

    SavedOracleConnectionRepository::new(diagnostics.shared_pool())
}

#[tokio::test]
async fn foundation_migration_creates_the_saved_connections_table() {
    let repository = repository().await;
    let pool = repository
        .shared_pool()
        .expect("saved connection repository shares the SQLite pool");

    let table_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_schema \
         WHERE type = 'table' AND name = 'saved_oracle_connections'",
    )
    .fetch_one(&pool)
    .await
    .expect("SQLite schema can be inspected");

    assert_eq!(table_count, 1);
}

#[tokio::test]
async fn saves_and_lists_only_non_secret_connection_metadata() {
    let repository = repository().await;
    let ciphertext = [0xA1, 0xB2, 0xC3, 0xD4];

    let saved = repository
        .save("ADMIN", "192.168.0.206", &ciphertext, 1)
        .await
        .expect("encrypted credential is saved");
    let listed = repository
        .list()
        .await
        .expect("saved metadata can be listed");

    assert_eq!(listed, vec![saved.clone()]);
    assert_eq!(saved.username, "ADMIN");
    assert_eq!(saved.server_ip, "192.168.0.206");
    let json = serde_json::to_value(&saved).expect("summary is serializable");
    assert!(json.get("protectedPassword").is_none());
    assert!(json.get("password").is_none());

    let stored = repository
        .get(saved.id)
        .await
        .expect("encrypted credential can be loaded by id");
    assert_eq!(stored.protected_password, ciphertext);
    assert_eq!(stored.protection_version, 1);
}

#[tokio::test]
async fn saving_same_exact_username_and_ip_updates_instead_of_duplicating() {
    let repository = repository().await;

    let first = repository
        .save("ADMIN", "192.168.0.206", &[0xA1], 1)
        .await
        .expect("first credential is saved");
    let updated = repository
        .save("ADMIN", "192.168.0.206", &[0xB2], 1)
        .await
        .expect("duplicate key updates the saved credential");
    let listed = repository
        .list()
        .await
        .expect("saved connection metadata can be listed");
    let stored = repository
        .get(updated.id)
        .await
        .expect("updated credential can be loaded");

    assert_eq!(first.id, updated.id);
    assert_eq!(listed.len(), 1);
    assert_eq!(stored.protected_password, vec![0xB2]);
}

#[tokio::test]
async fn username_comparison_is_binary_and_preserves_oracle_case() {
    let repository = repository().await;

    repository
        .save("Admin", "192.168.0.206", &[0xA1], 1)
        .await
        .expect("mixed-case username is saved");
    repository
        .save("ADMIN", "192.168.0.206", &[0xB2], 1)
        .await
        .expect("uppercase username remains distinct");

    let listed = repository
        .list()
        .await
        .expect("saved entries can be listed");

    assert_eq!(listed.len(), 2);
    assert!(listed.iter().any(|entry| entry.username == "Admin"));
    assert!(listed.iter().any(|entry| entry.username == "ADMIN"));
}

#[tokio::test]
async fn delete_removes_only_the_requested_saved_connection() {
    let repository = repository().await;
    let first = repository
        .save("ADMIN", "192.168.0.206", &[0xA1], 1)
        .await
        .expect("first credential is saved");
    let second = repository
        .save("REPORT", "192.168.0.207", &[0xB2], 1)
        .await
        .expect("second credential is saved");

    assert!(
        repository
            .delete(first.id)
            .await
            .expect("saved entry can be deleted")
    );
    assert!(
        !repository
            .delete(first.id)
            .await
            .expect("deleting an already-removed entry is repeat-safe")
    );
    assert_eq!(
        repository
            .list()
            .await
            .expect("remaining entries can be listed"),
        vec![second]
    );
}

#[tokio::test]
async fn unavailable_sqlite_returns_a_typed_error() {
    let repository = SavedOracleConnectionRepository::new(None);

    assert!(matches!(
        repository.list().await,
        Err(SavedOracleConnectionRepositoryError::Unavailable)
    ));
}
