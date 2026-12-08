use crate::application::saved_oracle_connections::{
    NewSavedOracleConnection, SavedOracleConnectionRepositoryError, SavedOracleConnectionStore,
    SavedOracleConnectionSummary, SavedOracleCredentialRecord,
};
use sqlx::{FromRow, SqlitePool};

#[derive(FromRow)]
struct SavedOracleConnectionSummaryRow {
    id: i64,
    username: String,
    server_ip: String,
    updated_at: String,
}

impl From<SavedOracleConnectionSummaryRow> for SavedOracleConnectionSummary {
    fn from(row: SavedOracleConnectionSummaryRow) -> Self {
        Self {
            id: row.id,
            username: row.username,
            server_ip: row.server_ip,
            updated_at: row.updated_at,
        }
    }
}

#[derive(FromRow)]
struct SavedOracleCredentialRow {
    id: i64,
    username: String,
    server_ip: String,
    protected_password: Vec<u8>,
    protection_version: i64,
}

impl From<SavedOracleCredentialRow> for SavedOracleCredentialRecord {
    fn from(row: SavedOracleCredentialRow) -> Self {
        Self {
            id: row.id,
            username: row.username,
            server_ip: row.server_ip,
            protected_password: row.protected_password,
            protection_version: row.protection_version,
        }
    }
}

#[derive(Clone)]
pub struct SavedOracleConnectionRepository {
    pool: Option<SqlitePool>,
}

impl SavedOracleConnectionRepository {
    pub fn new(pool: Option<SqlitePool>) -> Self {
        Self { pool }
    }

    pub fn shared_pool(&self) -> Option<SqlitePool> {
        self.pool.clone()
    }

    pub async fn list(
        &self,
    ) -> Result<Vec<SavedOracleConnectionSummary>, SavedOracleConnectionRepositoryError> {
        let pool = self
            .pool
            .as_ref()
            .ok_or(SavedOracleConnectionRepositoryError::Unavailable)?;

        sqlx::query_as::<_, SavedOracleConnectionSummaryRow>(
            "SELECT id, username, server_ip, updated_at \
             FROM saved_oracle_connections \
             ORDER BY username COLLATE BINARY, server_ip",
        )
        .fetch_all(pool)
        .await
        .map(|rows| {
            rows.into_iter()
                .map(SavedOracleConnectionSummary::from)
                .collect()
        })
        .map_err(|_| SavedOracleConnectionRepositoryError::QueryFailed)
    }

    pub async fn save(
        &self,
        username: &str,
        server_ip: &str,
        protected_password: &[u8],
        protection_version: i64,
    ) -> Result<SavedOracleConnectionSummary, SavedOracleConnectionRepositoryError> {
        let pool = self
            .pool
            .as_ref()
            .ok_or(SavedOracleConnectionRepositoryError::Unavailable)?;

        sqlx::query_as::<_, SavedOracleConnectionSummaryRow>(
            "INSERT INTO saved_oracle_connections \
               (username, server_ip, protected_password, protection_version) \
             VALUES (?, ?, ?, ?) \
             ON CONFLICT(username, server_ip) DO UPDATE SET \
               protected_password = excluded.protected_password, \
               protection_version = excluded.protection_version, \
               updated_at = CURRENT_TIMESTAMP \
             RETURNING id, username, server_ip, updated_at",
        )
        .bind(username)
        .bind(server_ip)
        .bind(protected_password)
        .bind(protection_version)
        .fetch_one(pool)
        .await
        .map(SavedOracleConnectionSummary::from)
        .map_err(|_| SavedOracleConnectionRepositoryError::QueryFailed)
    }

    pub async fn get(
        &self,
        id: i64,
    ) -> Result<SavedOracleCredentialRecord, SavedOracleConnectionRepositoryError> {
        let pool = self
            .pool
            .as_ref()
            .ok_or(SavedOracleConnectionRepositoryError::Unavailable)?;

        sqlx::query_as::<_, SavedOracleCredentialRow>(
            "SELECT id, username, server_ip, protected_password, protection_version \
             FROM saved_oracle_connections WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(|_| SavedOracleConnectionRepositoryError::QueryFailed)?
        .map(SavedOracleCredentialRecord::from)
        .ok_or(SavedOracleConnectionRepositoryError::NotFound)
    }

    pub async fn delete(&self, id: i64) -> Result<bool, SavedOracleConnectionRepositoryError> {
        let pool = self
            .pool
            .as_ref()
            .ok_or(SavedOracleConnectionRepositoryError::Unavailable)?;

        let result = sqlx::query("DELETE FROM saved_oracle_connections WHERE id = ?")
            .bind(id)
            .execute(pool)
            .await
            .map_err(|_| SavedOracleConnectionRepositoryError::QueryFailed)?;

        Ok(result.rows_affected() > 0)
    }
}

impl SavedOracleConnectionStore for SavedOracleConnectionRepository {
    async fn list(
        &self,
    ) -> Result<Vec<SavedOracleConnectionSummary>, SavedOracleConnectionRepositoryError> {
        SavedOracleConnectionRepository::list(self).await
    }

    async fn save(
        &self,
        record: NewSavedOracleConnection,
    ) -> Result<SavedOracleConnectionSummary, SavedOracleConnectionRepositoryError> {
        SavedOracleConnectionRepository::save(
            self,
            &record.username,
            &record.server_ip,
            &record.protected_password,
            record.protection_version,
        )
        .await
    }

    async fn get(
        &self,
        id: i64,
    ) -> Result<SavedOracleCredentialRecord, SavedOracleConnectionRepositoryError> {
        SavedOracleConnectionRepository::get(self, id).await
    }

    async fn delete(&self, id: i64) -> Result<bool, SavedOracleConnectionRepositoryError> {
        SavedOracleConnectionRepository::delete(self, id).await
    }
}
