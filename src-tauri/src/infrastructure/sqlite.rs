use std::{path::Path, time::Duration};

use sqlx::SqlitePool;
use sqlx::migrate::{MigrateError, Migrator};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use thiserror::Error;
use tracing::error;

use crate::application::diagnostics::{DiagnosticsRepository, RepositoryError};
use crate::domain::diagnostics::{DatabaseHealth, DatabaseStatus};

static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

#[derive(Debug, Error)]
pub enum SqliteInitializationError {
    #[error("SQLite connection failed")]
    Connection(#[from] sqlx::Error),
    #[error("SQLite migration failed")]
    Migration(#[from] MigrateError),
}

pub struct SqliteDiagnosticsRepository {
    pool: Option<SqlitePool>,
}

impl SqliteDiagnosticsRepository {
    pub async fn connect(database_path: &Path) -> Result<Self, SqliteInitializationError> {
        let options = SqliteConnectOptions::new()
            .filename(database_path)
            .create_if_missing(true)
            .busy_timeout(Duration::from_secs(5))
            .foreign_keys(true);

        Self::connect_with_options(options).await
    }

    pub async fn connect_with_options(
        options: SqliteConnectOptions,
    ) -> Result<Self, SqliteInitializationError> {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await?;

        MIGRATOR.run(&pool).await?;

        Ok(Self { pool: Some(pool) })
    }

    pub fn unavailable() -> Self {
        Self { pool: None }
    }

    pub fn shared_pool(&self) -> Option<SqlitePool> {
        self.pool.clone()
    }
}

impl DiagnosticsRepository for SqliteDiagnosticsRepository {
    async fn inspect(&self) -> Result<DatabaseHealth, RepositoryError> {
        let Some(pool) = &self.pool else {
            return Err(RepositoryError::DatabaseUnavailable);
        };

        let applied_migrations: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations WHERE success = 1")
                .fetch_one(pool)
                .await
                .map_err(|error| {
                    error!(%error, "Could not inspect local SQLite database health");
                    RepositoryError::DatabaseUnavailable
                })?;

        let schema_version = u32::try_from(applied_migrations).map_err(|_| {
            error!(
                applied_migrations,
                "SQLite migration count is outside the supported range"
            );
            RepositoryError::DatabaseUnavailable
        })?;

        Ok(DatabaseHealth {
            status: DatabaseStatus::Connected,
            schema_version,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn applies_foundation_and_saved_connections_migrations() {
        let repository = SqliteDiagnosticsRepository::connect_with_options(
            SqliteConnectOptions::new().in_memory(true),
        )
        .await
        .expect("in-memory SQLite initializes");

        let pool = repository
            .pool
            .as_ref()
            .expect("connected repository owns a pool");
        let saved_connections_table_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_schema \
             WHERE type = 'table' \
             AND name NOT LIKE 'sqlite_%' \
             AND name = 'saved_oracle_connections'",
        )
        .fetch_one(pool)
        .await
        .expect("SQLite schema can be inspected");

        let health = repository
            .inspect()
            .await
            .expect("migrated database reports its health");

        assert_eq!(saved_connections_table_count, 1);
        assert_eq!(health.status, DatabaseStatus::Connected);
        // 3 = fundação + conexões salvas + módulo Agenda (20261209000000_agenda.sql)
        assert_eq!(health.schema_version, 3);
    }
}
