use std::{future::Future, net::Ipv4Addr};

use serde::Serialize;
use thiserror::Error;
use zeroize::Zeroizing;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleDiagnostic {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    pub message: String,
}

impl OracleDiagnostic {
    pub fn new(code: Option<String>, message: &str) -> Self {
        Self {
            code,
            message: message.to_owned(),
        }
    }
}

pub struct OracleCredentials {
    username: String,
    password: Zeroizing<String>,
    server_ip: String,
}

impl OracleCredentials {
    pub fn new(username: String, password: String, server_ip: String) -> Self {
        Self {
            username,
            password: Zeroizing::new(password),
            server_ip,
        }
    }

    fn is_valid(&self) -> bool {
        !self.username.trim().is_empty()
            && !self.password.is_empty()
            && self.server_ip.parse::<Ipv4Addr>().is_ok()
    }

    pub fn into_parts(self) -> (String, Zeroizing<String>, String) {
        (self.username, self.password, self.server_ip)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleSessionSnapshot {
    pub username: String,
    pub server_ip: String,
    pub port: u16,
    pub service: String,
    pub generation: u64,
    pub server_version: String,
}

pub type OracleConnectionInfo = OracleSessionSnapshot;

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleSessionSnapshotError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle session generation is stale")]
    StaleGeneration { expected: u64, actual: u64 },
}

pub fn validate_session_snapshot(
    snapshot: Option<&OracleSessionSnapshot>,
    expected_generation: Option<u64>,
) -> Result<OracleSessionSnapshot, OracleSessionSnapshotError> {
    let snapshot = snapshot.ok_or(OracleSessionSnapshotError::NotConnected)?;

    if let Some(expected) = expected_generation
        && expected != snapshot.generation
    {
        return Err(OracleSessionSnapshotError::StaleGeneration {
            expected,
            actual: snapshot.generation,
        });
    }

    Ok(snapshot.clone())
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveProduct {
    pub product_id: Option<String>,
    pub name: Option<String>,
    pub purchase_cost: Option<String>,
    pub price: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanySummary {
    pub company_id: Option<String>,
    pub active: Option<String>,
    pub legal_name: Option<String>,
    pub trade_name: Option<String>,
    pub employee_count: Option<String>,
    pub registration_count: Option<String>,
    pub financial_count: Option<String>,
    pub product_count: Option<String>,
    pub stock_quantity: Option<String>,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleRepositoryError {
    #[error("Oracle is unavailable")]
    Unavailable,
    #[error("Oracle is unavailable")]
    UnavailableWithDiagnostic(OracleDiagnostic),
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle query failed")]
    QueryFailed,
    #[error("Oracle query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleApplicationError {
    #[error("connection details are incomplete")]
    InvalidConnectionDetails,
    #[error("Oracle is unavailable")]
    Unavailable,
    #[error("Oracle is unavailable")]
    UnavailableWithDiagnostic(OracleDiagnostic),
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle query failed")]
    QueryFailed,
    #[error("Oracle query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
}

pub trait OracleRepository: Send + Sync {
    fn connect(
        &self,
        credentials: OracleCredentials,
    ) -> impl Future<Output = Result<OracleConnectionInfo, OracleRepositoryError>> + Send + '_;

    fn disconnect(&self) -> impl Future<Output = Result<(), OracleRepositoryError>> + Send + '_;

    fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> impl Future<Output = Result<OracleSessionSnapshot, OracleSessionSnapshotError>> + Send + '_;

    fn list_active_products(
        &self,
    ) -> impl Future<Output = Result<Vec<ActiveProduct>, OracleRepositoryError>> + Send + '_;

    fn list_companies(
        &self,
    ) -> impl Future<Output = Result<Vec<CompanySummary>, OracleRepositoryError>> + Send + '_;
}

#[derive(Clone)]
pub struct OracleService<R> {
    repository: R,
}

impl<R> OracleService<R>
where
    R: OracleRepository,
{
    pub fn new(repository: R) -> Self {
        Self { repository }
    }

    pub async fn connect(
        &self,
        credentials: OracleCredentials,
    ) -> Result<OracleConnectionInfo, OracleApplicationError> {
        if !credentials.is_valid() {
            return Err(OracleApplicationError::InvalidConnectionDetails);
        }

        self.repository
            .connect(credentials)
            .await
            .map_err(map_repository_error)
    }

    pub async fn disconnect(&self) -> Result<(), OracleApplicationError> {
        self.repository
            .disconnect()
            .await
            .map_err(map_repository_error)
    }

    pub async fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> Result<OracleSessionSnapshot, OracleSessionSnapshotError> {
        self.repository.session_snapshot(expected_generation).await
    }

    pub async fn list_active_products(&self) -> Result<Vec<ActiveProduct>, OracleApplicationError> {
        self.repository
            .list_active_products()
            .await
            .map_err(map_repository_error)
    }

    pub async fn list_companies(&self) -> Result<Vec<CompanySummary>, OracleApplicationError> {
        self.repository
            .list_companies()
            .await
            .map_err(map_repository_error)
    }
}

fn map_repository_error(error: OracleRepositoryError) -> OracleApplicationError {
    match error {
        OracleRepositoryError::Unavailable => OracleApplicationError::Unavailable,
        OracleRepositoryError::UnavailableWithDiagnostic(diagnostic) => {
            OracleApplicationError::UnavailableWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::NotConnected => OracleApplicationError::NotConnected,
        OracleRepositoryError::QueryFailed => OracleApplicationError::QueryFailed,
        OracleRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            OracleApplicationError::QueryFailedWithDiagnostic(diagnostic)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        OracleApplicationError, OracleDiagnostic, OracleRepositoryError, OracleSessionSnapshot,
        OracleSessionSnapshotError, map_repository_error, validate_session_snapshot,
    };

    fn snapshot(generation: u64) -> OracleSessionSnapshot {
        OracleSessionSnapshot {
            username: "ADMIN".to_owned(),
            server_ip: "192.168.0.206".to_owned(),
            port: 1521,
            service: "ORCL".to_owned(),
            generation,
            server_version: "19.3.0.0.0".to_owned(),
        }
    }

    #[test]
    fn oracle_session_snapshot_serializes_only_safe_connection_metadata() {
        let snapshot = snapshot(7);

        assert_eq!(
            serde_json::to_string(&snapshot).unwrap(),
            r#"{"username":"ADMIN","serverIp":"192.168.0.206","port":1521,"service":"ORCL","generation":7,"serverVersion":"19.3.0.0.0"}"#
        );
        assert_eq!(
            format!("{snapshot:?}"),
            r#"OracleSessionSnapshot { username: "ADMIN", server_ip: "192.168.0.206", port: 1521, service: "ORCL", generation: 7, server_version: "19.3.0.0.0" }"#
        );
    }

    #[test]
    fn disconnected_session_snapshot_returns_a_typed_error() {
        assert_eq!(
            validate_session_snapshot(None, None),
            Err(OracleSessionSnapshotError::NotConnected)
        );
    }

    #[test]
    fn stale_session_generation_returns_a_typed_error() {
        assert_eq!(
            validate_session_snapshot(Some(&snapshot(7)), Some(6)),
            Err(OracleSessionSnapshotError::StaleGeneration {
                expected: 6,
                actual: 7,
            })
        );
    }

    #[test]
    fn oracle_diagnostic_preserves_the_original_code_and_message() {
        let original_message =
            "ORA-00942: table or view does not exist\r\nadditional driver detail";
        let diagnostic = OracleDiagnostic::new(Some("ORA-00942".to_owned()), original_message);

        assert_eq!(diagnostic.code.as_deref(), Some("ORA-00942"));
        assert_eq!(diagnostic.message, original_message);
    }

    #[test]
    fn oracle_diagnostic_does_not_truncate_the_original_message() {
        let original_message = "x".repeat(600);
        let diagnostic = OracleDiagnostic::new(None, &original_message);

        assert_eq!(diagnostic.message, original_message);
    }

    #[test]
    fn oracle_repository_failure_keeps_its_diagnostic_in_the_application_error() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-00942".to_owned()),
            "ORA-00942: table or view does not exist",
        );

        assert_eq!(
            map_repository_error(OracleRepositoryError::QueryFailedWithDiagnostic(
                diagnostic.clone(),
            )),
            OracleApplicationError::QueryFailedWithDiagnostic(diagnostic)
        );
    }
}
