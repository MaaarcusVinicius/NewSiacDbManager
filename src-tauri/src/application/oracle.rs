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

/// Read-only preview row of `FINANCEIRO` for one selected company.
/// Dates and the title value are serialized as strings (formatted in SQL)
/// to preserve the same representation shown by the adapter.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyFinancialMovement {
    pub company_id: Option<String>,
    pub account_type: Option<String>,
    pub document_type: Option<String>,
    pub registration_id: Option<String>,
    pub client_name: Option<String>,
    pub document_id: Option<String>,
    pub order_id: Option<String>,
    pub title_value: Option<String>,
    pub status: Option<String>,
    pub registration_date: Option<String>,
    pub issue_date: Option<String>,
    pub due_date: Option<String>,
    pub settlement_date: Option<String>,
}

/// Legacy financial filters (FUNC 000014) — typed contract from the frontend.
/// The adapter derives fixed predicates from these enums only; no free text
/// or SQL ever crosses the boundary (spec:
/// `docs/plans/2026-12-09-financial-legacy-filters-spec.md`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum FinancialAccountTypeFilter {
    #[default]
    All,
    Receivable,
    Payable,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum FinancialStatusFilter {
    #[default]
    All,
    Open,
    SettledOrCancelled,
    Discounted,
    Extended,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FinancialPeriodDateType {
    Registration,
    Issue,
    Due,
    Settlement,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FinancialPeriodFilter {
    pub date_type: FinancialPeriodDateType,
    pub start_date: String,
    pub end_date: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CompanyFinancialMovementsFilter {
    pub account_type: FinancialAccountTypeFilter,
    pub status: FinancialStatusFilter,
    pub period: Option<FinancialPeriodFilter>,
}

/// Validates a `YYYY-MM-DD` calendar date (strict shape + real day/month).
fn is_valid_iso_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !value
        .chars()
        .enumerate()
        .all(|(index, ch)| index == 4 || index == 7 || ch.is_ascii_digit())
    {
        return false;
    }
    let year: i64 = match value[0..4].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    let month: u32 = match value[5..7].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    let day: u32 = match value[8..10].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    if !(1..=12).contains(&month) {
        return false;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        _ => 28,
    };
    (1..=days_in_month).contains(&day)
}

impl CompanyFinancialMovementsFilter {
    /// Normalizes/validates the period at the application boundary — before
    /// any Oracle call. Mirrors the legacy `MessageDlg` guards
    /// (`Classe.MovimentoFinanceiro.pas:259,288`) with typed errors.
    pub fn normalized(self) -> Result<Self, OracleApplicationError> {
        if let Some(period) = &self.period
            && (!is_valid_iso_date(&period.start_date)
                || !is_valid_iso_date(&period.end_date)
                || period.end_date < period.start_date)
        {
            return Err(OracleApplicationError::InvalidPeriod);
        }
        Ok(self)
    }
}

/// The frontend sends only the selected company identifier; the adapter
/// binds it to a fixed query. Reject blank/oversized/control-bearing values
/// at the application boundary before any Oracle call.
pub fn normalize_company_id(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.chars().count() > 64
        || trimmed
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return None;
    }
    Some(trimmed.to_owned())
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
    #[error("company identifier is invalid")]
    InvalidCompanyId,
    #[error("financial filter is invalid")]
    InvalidFilter,
    #[error("financial period is invalid")]
    InvalidPeriod,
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

    fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> impl Future<Output = Result<Vec<CompanyFinancialMovement>, OracleRepositoryError>> + Send + '_;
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

    pub async fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> Result<Vec<CompanyFinancialMovement>, OracleApplicationError> {
        let company_id =
            normalize_company_id(&company_id).ok_or(OracleApplicationError::InvalidCompanyId)?;
        let filter = filter.normalized()?;

        self.repository
            .list_company_financial_movements(company_id, filter)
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
        OracleSessionSnapshotError, map_repository_error, normalize_company_id,
        validate_session_snapshot,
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
    fn company_id_is_trimmed_and_rejects_blank_control_or_oversized_values() {
        assert_eq!(
            normalize_company_id(" 01.368.970/0001-07 "),
            Some("01.368.970/0001-07".to_owned())
        );
        assert_eq!(normalize_company_id(""), None);
        assert_eq!(normalize_company_id("   "), None);
        assert_eq!(normalize_company_id("EMPRESA\n001"), None);
        assert_eq!(normalize_company_id("EMPRESA 001"), None);
        assert_eq!(normalize_company_id(&"x".repeat(65)), None);
        assert_eq!(
            normalize_company_id(&"x".repeat(64)).map(|value| value.len()),
            Some(64)
        );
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
