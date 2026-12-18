use std::{future::Future, net::Ipv4Addr};

use serde::Serialize;
use thiserror::Error;
use tokio::sync::Mutex;
use zeroize::{Zeroize, Zeroizing};

use crate::application::oracle::{
    OracleApplicationError, OracleConnectionInfo, OracleCredentials, OracleDiagnostic,
    OracleRepository, OracleService,
};

pub const SAVED_CREDENTIAL_PROTECTION_VERSION: i64 = 1;
const MAX_SAVED_USERNAME_BYTES: usize = 128;
const MAX_SAVED_PASSWORD_BYTES: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedOracleConnectionSummary {
    pub id: i64,
    pub username: String,
    pub server_ip: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewSavedOracleConnection {
    pub username: String,
    pub server_ip: String,
    pub protected_password: Vec<u8>,
    pub protection_version: i64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SavedOracleCredentialRecord {
    pub id: i64,
    pub username: String,
    pub server_ip: String,
    pub protected_password: Vec<u8>,
    pub protection_version: i64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SaveOracleConnectionRequest {
    pub username: String,
    pub password: String,
    pub server_ip: String,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum SavedOracleConnectionRepositoryError {
    #[error("local credential storage is unavailable")]
    Unavailable,
    #[error("saved Oracle connection was not found")]
    NotFound,
    #[error("saved Oracle connection storage operation failed")]
    QueryFailed,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum CredentialProtectionError {
    #[error("credential protection is unavailable")]
    Unavailable,
    #[error("credential cannot be decrypted")]
    CannotUnprotect,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum SavedOracleConnectionsError {
    #[error("local credential storage is unavailable")]
    StorageUnavailable,
    #[error("saved Oracle connection was not found")]
    NotFound,
    #[error("saved Oracle connection storage operation failed")]
    StorageFailed,
    #[error("Oracle username, password, or IPv4 address is invalid")]
    InvalidConnectionDetails,
    #[error("Windows credential protection is unavailable")]
    CredentialProtectionUnavailable,
    #[error("saved password cannot be decrypted in this Windows profile")]
    CredentialCannotBeDecrypted,
    #[error("saved credential format is not supported")]
    UnsupportedProtectionVersion,
    #[error("saved Oracle connection failed")]
    OracleConnectionFailed,
    #[error("saved Oracle connection failed")]
    OracleConnectionFailedWithDiagnostic(OracleDiagnostic),
}

pub trait SavedOracleConnectionStore: Send + Sync {
    fn list(
        &self,
    ) -> impl Future<
        Output = Result<Vec<SavedOracleConnectionSummary>, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_;

    fn save(
        &self,
        record: NewSavedOracleConnection,
    ) -> impl Future<
        Output = Result<SavedOracleConnectionSummary, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_;

    fn get(
        &self,
        id: i64,
    ) -> impl Future<
        Output = Result<SavedOracleCredentialRecord, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_;

    fn delete(
        &self,
        id: i64,
    ) -> impl Future<Output = Result<bool, SavedOracleConnectionRepositoryError>> + Send + '_;
}

pub trait SavedCredentialProtector: Send + Sync {
    fn protect(&self, plaintext: &[u8]) -> Result<Vec<u8>, CredentialProtectionError>;

    fn unprotect(&self, ciphertext: &[u8])
    -> Result<Zeroizing<Vec<u8>>, CredentialProtectionError>;
}

pub trait SavedOracleConnector: Send + Sync {
    fn connect_saved(
        &self,
        credentials: OracleCredentials,
    ) -> impl Future<Output = Result<OracleConnectionInfo, OracleApplicationError>> + Send + '_;
}

impl<R> SavedOracleConnector for OracleService<R>
where
    R: OracleRepository,
{
    fn connect_saved(
        &self,
        credentials: OracleCredentials,
    ) -> impl Future<Output = Result<OracleConnectionInfo, OracleApplicationError>> + Send + '_
    {
        self.connect(credentials)
    }
}

pub struct SavedOracleConnectionsService<S, P, C> {
    store: S,
    protector: P,
    connector: C,
    operation_gate: Mutex<()>,
}

impl<S, P, C> SavedOracleConnectionsService<S, P, C>
where
    S: SavedOracleConnectionStore,
    P: SavedCredentialProtector,
    C: SavedOracleConnector,
{
    pub fn new(store: S, protector: P, connector: C) -> Self {
        Self {
            store,
            protector,
            connector,
            operation_gate: Mutex::new(()),
        }
    }

    pub async fn list(
        &self,
    ) -> Result<Vec<SavedOracleConnectionSummary>, SavedOracleConnectionsError> {
        self.store.list().await.map_err(map_repository_error)
    }

    pub async fn save(
        &self,
        request: SaveOracleConnectionRequest,
    ) -> Result<SavedOracleConnectionSummary, SavedOracleConnectionsError> {
        let username = validate_username(request.username)?;
        let server_ip = request
            .server_ip
            .parse::<Ipv4Addr>()
            .map_err(|_| SavedOracleConnectionsError::InvalidConnectionDetails)?
            .to_string();
        let mut password = Zeroizing::new(request.password.into_bytes());
        if password.is_empty() || password.len() > MAX_SAVED_PASSWORD_BYTES {
            return Err(SavedOracleConnectionsError::InvalidConnectionDetails);
        }

        let _operation = self.operation_gate.lock().await;
        let protected_password = self
            .protector
            .protect(password.as_slice())
            .map_err(map_protection_error)?;
        password.zeroize();

        self.store
            .save(NewSavedOracleConnection {
                username,
                server_ip,
                protected_password,
                protection_version: SAVED_CREDENTIAL_PROTECTION_VERSION,
            })
            .await
            .map_err(map_repository_error)
    }

    pub async fn connect_saved(
        &self,
        id: i64,
    ) -> Result<OracleConnectionInfo, SavedOracleConnectionsError> {
        let _operation = self.operation_gate.lock().await;
        let record = self.store.get(id).await.map_err(map_repository_error)?;
        if record.protection_version != SAVED_CREDENTIAL_PROTECTION_VERSION {
            return Err(SavedOracleConnectionsError::UnsupportedProtectionVersion);
        }

        let username = validate_username(record.username)?;
        let server_ip = record
            .server_ip
            .parse::<Ipv4Addr>()
            .map_err(|_| SavedOracleConnectionsError::InvalidConnectionDetails)?
            .to_string();
        let plaintext = self
            .protector
            .unprotect(&record.protected_password)
            .map_err(map_protection_error)?;
        if plaintext.is_empty() || plaintext.len() > MAX_SAVED_PASSWORD_BYTES {
            return Err(SavedOracleConnectionsError::CredentialCannotBeDecrypted);
        }
        let password = String::from_utf8(plaintext.to_vec())
            .map_err(|_| SavedOracleConnectionsError::CredentialCannotBeDecrypted)?;
        drop(plaintext);

        self.connector
            .connect_saved(OracleCredentials::new(username, password, server_ip))
            .await
            .map_err(map_oracle_connection_error)
    }

    pub async fn delete(&self, id: i64) -> Result<(), SavedOracleConnectionsError> {
        let _operation = self.operation_gate.lock().await;
        let deleted = self.store.delete(id).await.map_err(map_repository_error)?;
        if deleted {
            Ok(())
        } else {
            Err(SavedOracleConnectionsError::NotFound)
        }
    }
}

fn validate_username(username: String) -> Result<String, SavedOracleConnectionsError> {
    if username.is_empty()
        || username.len() > MAX_SAVED_USERNAME_BYTES
        || username.chars().any(char::is_control)
    {
        return Err(SavedOracleConnectionsError::InvalidConnectionDetails);
    }

    Ok(username)
}

fn map_repository_error(
    error: SavedOracleConnectionRepositoryError,
) -> SavedOracleConnectionsError {
    match error {
        SavedOracleConnectionRepositoryError::Unavailable => {
            SavedOracleConnectionsError::StorageUnavailable
        }
        SavedOracleConnectionRepositoryError::NotFound => SavedOracleConnectionsError::NotFound,
        SavedOracleConnectionRepositoryError::QueryFailed => {
            SavedOracleConnectionsError::StorageFailed
        }
    }
}

fn map_protection_error(error: CredentialProtectionError) -> SavedOracleConnectionsError {
    match error {
        CredentialProtectionError::Unavailable => {
            SavedOracleConnectionsError::CredentialProtectionUnavailable
        }
        CredentialProtectionError::CannotUnprotect => {
            SavedOracleConnectionsError::CredentialCannotBeDecrypted
        }
    }
}

fn map_oracle_connection_error(error: OracleApplicationError) -> SavedOracleConnectionsError {
    match error {
        OracleApplicationError::InvalidConnectionDetails
        | OracleApplicationError::InvalidCompanyId
        | OracleApplicationError::InvalidFilter
        | OracleApplicationError::InvalidPeriod
        | OracleApplicationError::FinancialWriteFailed
        | OracleApplicationError::FinancialCreditDeleteFailed
        | OracleApplicationError::MovementCleanupFailed
        | OracleApplicationError::MovementCleanupBusy => {
            SavedOracleConnectionsError::InvalidConnectionDetails
        }
        OracleApplicationError::Unavailable
        | OracleApplicationError::NotConnected
        | OracleApplicationError::QueryFailed => {
            SavedOracleConnectionsError::OracleConnectionFailed
        }
        OracleApplicationError::UnavailableWithDiagnostic(diagnostic)
        | OracleApplicationError::QueryFailedWithDiagnostic(diagnostic)
        | OracleApplicationError::FinancialWriteFailedWithDiagnostic(diagnostic)
        | OracleApplicationError::FinancialCreditDeleteFailedWithDiagnostic(diagnostic)
        | OracleApplicationError::MovementCleanupFailedWithDiagnostic(diagnostic) => {
            SavedOracleConnectionsError::OracleConnectionFailedWithDiagnostic(diagnostic)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{SavedOracleConnectionsError, map_oracle_connection_error};
    use crate::application::oracle::{OracleApplicationError, OracleDiagnostic};

    #[test]
    fn saved_connection_error_mapping_keeps_oracle_diagnostic() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-01017".to_owned()),
            "ORA-01017: invalid username/password",
        );

        assert_eq!(
            map_oracle_connection_error(OracleApplicationError::UnavailableWithDiagnostic(
                diagnostic.clone()
            )),
            SavedOracleConnectionsError::OracleConnectionFailedWithDiagnostic(diagnostic)
        );
    }
}
