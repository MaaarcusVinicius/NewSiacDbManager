use std::future::Future;
use std::sync::Arc;

use serde::Serialize;
use thiserror::Error;

use crate::application::oracle::{OracleDiagnostic, normalize_company_id};

/// Event emitted while the transactional company operations run, so the UI
/// can show real progress (stages, current table/column, processed targets).
pub const COMPANY_OPERATION_PROGRESS_EVENT_NAME: &str = "company-operations://progress";
pub const COMPANY_OPERATION_CHANGE_CNPJ: &str = "change_company_cnpj";
pub const COMPANY_OPERATION_DELETE_COMPANY: &str = "delete_company";

/// Progress snapshot of the CNPJ-change / company-deletion transactions.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyOperationProgress {
    pub operation: String,
    pub stage: String,
    pub total: usize,
    pub processed: usize,
    pub tables_total: usize,
    pub tables_completed: usize,
    pub current_table: Option<String>,
    pub current_column: Option<String>,
    pub affected_rows: i64,
}

impl CompanyOperationProgress {
    pub fn new(operation: &str, stage: &str, total: usize) -> Self {
        Self {
            operation: operation.to_owned(),
            stage: stage.to_owned(),
            total,
            processed: 0,
            tables_total: 0,
            tables_completed: 0,
            current_table: None,
            current_column: None,
            affected_rows: 0,
        }
    }
}

pub type CompanyOperationProgressCallback = Arc<dyn Fn(CompanyOperationProgress) + Send + Sync>;

/// One `(table, column)` pair reached by the legacy company operations
/// (FUNC 000004 trocar CNPJ / FUNC 000005 excluir empresa): the Oracle
/// adapter discovers these from `USER_TAB_COLUMNS`/`USER_TABLES` of the connected
/// schema and the application orders them with the legacy segment rules.
/// Identifiers never come from the frontend.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyOperationTarget {
    pub table_name: String,
    pub column_name: String,
}

/// Read-only preview of the CNPJ change (legacy `TManagerTrocaEmpresa.Gerar`):
/// every `(table, column)` whose value moves from the origin company to the
/// new one, in legacy execution order, plus whether the destination CNPJ is
/// already registered in `EMPRESAS`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyCnpjChangePreview {
    pub company_id: String,
    pub new_company_id: String,
    pub targets: Vec<CompanyOperationTarget>,
    pub target_count: usize,
    pub destination_exists: bool,
}

/// Outcome of the transactional CNPJ change.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyCnpjChangeResult {
    pub updated_tables: usize,
    pub affected_rows: i64,
}

/// Read-only validation of the company deletion: the delete never removes
/// `CADASTROS`/`FUNCIONARIOS` rows of the company, so the company can only be
/// deleted after those rows are transferred to another company; the default
/// company also needs a replacement in `EMPRESA_PADRAO`. The frontend uses
/// these counts to block the delete button with an explicit warning, and the
/// delete execution re-checks them before touching the database.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyDeletionValidation {
    pub company_id: String,
    pub registrations_count: i64,
    pub employees_count: i64,
    /// Rows in `TRANSFERENCIA_ESTOQUE` referencing the company as origin or
    /// destination. They are not deleted by the company deletion (the table
    /// uses `EMPRESA_ORIGEM`/`EMPRESA_DESTINO`), so the UI warns that the
    /// stock-transfer records and their constraints will be left orphaned.
    pub stock_transfer_references_count: i64,
    pub is_default_company: bool,
    pub default_replacement_company_id: Option<String>,
    pub can_delete: bool,
}

/// True when the company still has employees or registrations linked; the
/// legacy delete never deletes those two tables, so they must be transferred
/// (or otherwise resolved) before the company can be removed.
pub fn company_has_linked_records(registrations_count: i64, employees_count: i64) -> bool {
    registrations_count > 0 || employees_count > 0
}

/// Full deletion gate: no linked employees/registrations and, when the
/// company is the one in `EMPRESA_PADRAO`, another company must exist to
/// replace it in the same transaction.
pub fn can_delete_company(
    registrations_count: i64,
    employees_count: i64,
    is_default_company: bool,
    default_replacement_company_id: Option<&str>,
) -> bool {
    !company_has_linked_records(registrations_count, employees_count)
        && !(is_default_company && default_replacement_company_id.is_none())
}

/// Outcome of the transactional company deletion.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyDeletionResult {
    pub deleted_tables: usize,
    pub deleted_rows: i64,
    pub default_reassigned_to: Option<String>,
}

/// Transfer request (legacy `TransferirCadastros`/`TransferirFuncionarios`):
/// move `CADASTROS` and/or `FUNCIONARIOS` rows from the origin company to the
/// destination, optionally deactivating them in the same UPDATE.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CompanyTransferRequest {
    pub origin_company_id: String,
    pub destination_company_id: String,
    pub transfer_registrations: bool,
    pub deactivate_registrations: bool,
    pub transfer_employees: bool,
    pub deactivate_employees: bool,
}

/// Read-only preview of a company transfer: destination existence and the
/// row counts that would move from the origin company.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyTransferPreview {
    pub origin_company_id: String,
    pub destination_company_id: String,
    pub destination_exists: bool,
    pub registrations_count: i64,
    pub employees_count: i64,
}

/// Outcome of the transactional company transfer.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyTransferResult {
    pub registrations_affected: i64,
    pub employees_affected: i64,
}

/// One trigger of the connected schema with its current status
/// (`ENABLED`/`DISABLED`), from `USER_TRIGGERS`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseTriggerInfo {
    pub name: String,
    pub status: String,
}

/// One constraint of the connected schema with its table, type and current
/// status (`ENABLED`/`DISABLED`), from `USER_CONSTRAINTS`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseConstraintInfo {
    pub name: String,
    pub table_name: String,
    pub constraint_type: String,
    pub status: String,
}

/// Read-only preview of the database objects the legacy
/// `TScriptGeneratorTriggers` enables/disables (FUNC 000007), scoped to the
/// connected schema instead of a typed username.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseObjectsPreview {
    pub triggers: Vec<DatabaseTriggerInfo>,
    pub constraints: Vec<DatabaseConstraintInfo>,
}

/// Per-object outcome of a triggers/constraints enable/disable batch. DDL
/// cannot roll back, so each object reports its own result and the original
/// Oracle diagnostic when it fails.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseObjectOperationOutcome {
    pub kind: String,
    pub name: String,
    pub table_name: Option<String>,
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oracle_error: Option<OracleDiagnostic>,
}

/// Outcome of a triggers/constraints enable/disable batch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseObjectsSetResult {
    pub enabled: bool,
    pub items: Vec<DatabaseObjectOperationOutcome>,
    pub succeeded_count: usize,
    pub failed_count: usize,
}

/// Tauri event emitted while a triggers/constraints batch runs so the UI can
/// show real progress (`processed / total`).
pub const DATABASE_OBJECTS_PROGRESS_EVENT_NAME: &str = "database-objects://progress";

/// Progress snapshot of a triggers/constraints enable/disable batch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseObjectsProgress {
    pub enabled: bool,
    pub total: usize,
    pub processed: usize,
    pub succeeded_count: usize,
    pub failed_count: usize,
}

pub type DatabaseObjectsProgressCallback = Arc<dyn Fn(DatabaseObjectsProgress) + Send + Sync>;

/// Digits-only normalization used to compare company identifiers regardless
/// of display masks (the legacy stored the masked edit text; the new flow
/// always writes digits only — see `normalize_new_company_cnpj`).
pub fn digits_only(value: &str) -> String {
    value.chars().filter(|ch| ch.is_ascii_digit()).collect()
}

/// Renders 14 validated CNPJ digits in the canonical masked form
/// (`##.###.###/####-##`) used by `EMPRESAS.EMPRESA_ID` in the legacy
/// screens (e.g. `10.654.550/0001-88`).
pub fn format_company_cnpj_mask(digits: &str) -> String {
    if digits.len() != 14 {
        return digits.to_owned();
    }
    format!(
        "{}.{}.{}/{}-{}",
        &digits[0..2],
        &digits[2..5],
        &digits[5..8],
        &digits[8..12],
        &digits[12..14]
    )
}

/// Normalizes the new company CNPJ typed in the UI: mask characters are
/// stripped, exactly 14 digits are required (legacy `fnc_sonumeros` +
/// length guard), and the value is returned in the canonical masked form
/// the legacy writes to `EMPRESA_ID` — never the raw masked edit text.
/// Comparisons/existence checks use digits only (see `digits_only`).
pub fn normalize_new_company_cnpj(value: &str) -> Option<String> {
    let digits = digits_only(value);
    if digits.len() == 14 {
        Some(format_company_cnpj_mask(&digits))
    } else {
        None
    }
}

fn is_same_company(origin_company_id: &str, other_company_id: &str) -> bool {
    origin_company_id == other_company_id
        || (!digits_only(origin_company_id).is_empty()
            && digits_only(origin_company_id) == digits_only(other_company_id))
}

/// Orders/filters the dictionary rows for the CNPJ change with the legacy
/// segment rules (`classe.ManagerTrocaEmpresas.pas:45-67`): columns
/// `EMPRESA_ID`/`SIAC_EMPRESA_ID`/`EMPRESA_ALTERACAO` plus `EMPRESA_USO`,
/// `PROMOCOES` always excluded, non-`%PARAMETRO%` tables first, `%PARAMETRO%`
/// tables next and `EMPRESAS` itself last.
pub fn cnpj_change_targets(rows: Vec<(String, String)>) -> Vec<CompanyOperationTarget> {
    const COLUMNS: [&str; 4] = [
        "EMPRESA_ID",
        "SIAC_EMPRESA_ID",
        "EMPRESA_ALTERACAO",
        "EMPRESA_USO",
    ];
    let mut targets: Vec<(usize, CompanyOperationTarget)> = rows
        .into_iter()
        .filter_map(|(table_name, column_name)| {
            if !COLUMNS.contains(&column_name.as_str()) || table_name == "PROMOCOES" {
                return None;
            }
            let segment = if table_name == "EMPRESAS" {
                2
            } else if table_name.contains("PARAMETRO") {
                1
            } else {
                0
            };
            Some((
                segment,
                CompanyOperationTarget {
                    table_name,
                    column_name,
                },
            ))
        })
        .collect();
    targets.sort_by(|left, right| {
        (left.0, &left.1.table_name, &left.1.column_name).cmp(&(
            right.0,
            &right.1.table_name,
            &right.1.column_name,
        ))
    });
    targets.dedup_by(|left, right| left.1 == right.1);
    targets.into_iter().map(|(_, target)| target).collect()
}

/// Orders/filters the dictionary rows for the company deletion with the
/// legacy segment rules (`classe.ManagerDeleteEmpresa.pas:55-73`): columns
/// `EMPRESA_ID`/`SIAC_EMPRESA_ID`; `CADASTROS`, `FUNCIONARIOS` and
/// `PROMOCOES` are never deleted by this operation; non-`%PARAMETRO%`
/// tables first, `%PARAMETRO%` next and `EMPRESAS` itself last.
pub fn company_deletion_targets(rows: Vec<(String, String)>) -> Vec<CompanyOperationTarget> {
    const COLUMNS: [&str; 2] = ["EMPRESA_ID", "SIAC_EMPRESA_ID"];
    const NEVER_DELETED: [&str; 3] = ["CADASTROS", "FUNCIONARIOS", "PROMOCOES"];
    let mut targets: Vec<(usize, CompanyOperationTarget)> = rows
        .into_iter()
        .filter_map(|(table_name, column_name)| {
            if !COLUMNS.contains(&column_name.as_str()) {
                return None;
            }
            if table_name != "EMPRESAS" && NEVER_DELETED.contains(&table_name.as_str()) {
                return None;
            }
            let segment = if table_name == "EMPRESAS" {
                2
            } else if table_name.contains("PARAMETRO") {
                1
            } else {
                0
            };
            Some((
                segment,
                CompanyOperationTarget {
                    table_name,
                    column_name,
                },
            ))
        })
        .collect();
    targets.sort_by(|left, right| {
        (left.0, &left.1.table_name, &left.1.column_name).cmp(&(
            right.0,
            &right.1.table_name,
            &right.1.column_name,
        ))
    });
    targets.dedup_by(|left, right| left.1 == right.1);
    targets.into_iter().map(|(_, target)| target).collect()
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum CompanyOperationsRepositoryError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("origin company was not found")]
    OriginNotFound,
    #[error("destination company was not found")]
    DestinationNotFound,
    #[error("destination company already exists")]
    DestinationAlreadyExists,
    #[error("default company has no replacement company")]
    DefaultCompanyWithoutReplacement,
    #[error("company still has linked employees or registrations")]
    CompanyHasDependents,
    #[error("no targets were generated for the operation")]
    NoTargets,
    #[error("company operations query failed")]
    QueryFailed,
    #[error("company operations query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("company operation write failed")]
    WriteFailed,
    #[error("company operation write failed")]
    WriteFailedWithDiagnostic(OracleDiagnostic),
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum CompanyOperationsApplicationError {
    #[error("company identifier is invalid")]
    InvalidCompanyId,
    #[error("new company CNPJ is invalid")]
    InvalidCnpj,
    #[error("destination company is the same as the origin company")]
    SameCompany,
    #[error("transfer selection is invalid")]
    InvalidTransfer,
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("origin company was not found")]
    OriginNotFound,
    #[error("destination company was not found")]
    DestinationNotFound,
    #[error("destination company already exists")]
    DestinationAlreadyExists,
    #[error("default company has no replacement company")]
    DefaultCompanyWithoutReplacement,
    #[error("company still has linked employees or registrations")]
    CompanyHasDependents,
    #[error("no targets were generated for the operation")]
    NoTargets,
    #[error("company operations query failed")]
    QueryFailed,
    #[error("company operations query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("company operation write failed")]
    WriteFailed,
    #[error("company operation write failed")]
    WriteFailedWithDiagnostic(OracleDiagnostic),
}

pub trait CompanyOperationsRepository: Send + Sync {
    fn preview_company_cnpj_change(
        &self,
        company_id: String,
        new_company_id: String,
    ) -> impl Future<Output = Result<CompanyCnpjChangePreview, CompanyOperationsRepositoryError>>
    + Send
    + '_;

    fn change_company_cnpj(
        &self,
        company_id: String,
        new_company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> impl Future<Output = Result<CompanyCnpjChangeResult, CompanyOperationsRepositoryError>>
    + Send
    + '_;

    fn validate_company_deletion(
        &self,
        company_id: String,
    ) -> impl Future<Output = Result<CompanyDeletionValidation, CompanyOperationsRepositoryError>>
    + Send
    + '_;

    fn delete_company(
        &self,
        company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> impl Future<Output = Result<CompanyDeletionResult, CompanyOperationsRepositoryError>> + Send + '_;

    fn preview_company_transfer(
        &self,
        request: CompanyTransferRequest,
    ) -> impl Future<Output = Result<CompanyTransferPreview, CompanyOperationsRepositoryError>> + Send + '_;

    fn transfer_company_registrations(
        &self,
        request: CompanyTransferRequest,
    ) -> impl Future<Output = Result<CompanyTransferResult, CompanyOperationsRepositoryError>> + Send + '_;

    fn preview_database_objects(
        &self,
    ) -> impl Future<Output = Result<DatabaseObjectsPreview, CompanyOperationsRepositoryError>> + Send + '_;

    fn set_database_objects_enabled(
        &self,
        enabled: bool,
        on_progress: DatabaseObjectsProgressCallback,
    ) -> impl Future<Output = Result<DatabaseObjectsSetResult, CompanyOperationsRepositoryError>>
    + Send
    + '_;
}

/// Fixed legacy UPDATE for the registrations transfer, bound as
/// `:1 = destination`, `:2 = origin`. Kept here so the adapter and its tests
/// share one definition of the bound SQL.
pub fn transfer_registrations_sql(deactivate: bool) -> &'static str {
    if deactivate {
        "UPDATE CADASTROS C SET C.EMPRESA_ID = :1, C.SITUACAO = 'Inativo' WHERE C.EMPRESA_ID = :2"
    } else {
        "UPDATE CADASTROS C SET C.EMPRESA_ID = :1 WHERE C.EMPRESA_ID = :2"
    }
}

/// Fixed legacy UPDATE for the employees transfer. The legacy predicate
/// additionally required `C.EMPRESA_ID IS NULL`, which can never hold
/// together with `C.EMPRESA_ID = :2` and updated zero rows; the port drops
/// the contradictory clause (`classe.ManagerDeleteEmpresa.pas:148`).
pub fn transfer_employees_sql(deactivate: bool) -> &'static str {
    if deactivate {
        "UPDATE FUNCIONARIOS C SET C.EMPRESA_ID = :1, C.ATIVO = 'N' WHERE C.EMPRESA_ID = :2"
    } else {
        "UPDATE FUNCIONARIOS C SET C.EMPRESA_ID = :1 WHERE C.EMPRESA_ID = :2"
    }
}

pub struct CompanyOperationsService<R> {
    repository: R,
}

fn normalize_company_id_or_err(value: &str) -> Result<String, CompanyOperationsApplicationError> {
    normalize_company_id(value).ok_or(CompanyOperationsApplicationError::InvalidCompanyId)
}

fn normalize_cnpj_change_ids(
    company_id: &str,
    new_company_id: &str,
) -> Result<(String, String), CompanyOperationsApplicationError> {
    let company_id = normalize_company_id_or_err(company_id)?;
    let new_company_id = normalize_new_company_cnpj(new_company_id)
        .ok_or(CompanyOperationsApplicationError::InvalidCnpj)?;
    if is_same_company(&company_id, &new_company_id) {
        return Err(CompanyOperationsApplicationError::SameCompany);
    }
    Ok((company_id, new_company_id))
}

fn normalize_transfer_request(
    mut request: CompanyTransferRequest,
    require_selection: bool,
) -> Result<CompanyTransferRequest, CompanyOperationsApplicationError> {
    request.origin_company_id = normalize_company_id_or_err(&request.origin_company_id)?;
    request.destination_company_id = normalize_company_id_or_err(&request.destination_company_id)?;
    if is_same_company(&request.origin_company_id, &request.destination_company_id) {
        return Err(CompanyOperationsApplicationError::SameCompany);
    }
    // The preview is read-only and always reports both counts, so only the
    // execution requires an explicit selection (legacy checkbox gates).
    if require_selection && !request.transfer_registrations && !request.transfer_employees {
        return Err(CompanyOperationsApplicationError::InvalidTransfer);
    }
    Ok(request)
}

impl<R> CompanyOperationsService<R>
where
    R: CompanyOperationsRepository,
{
    pub fn new(repository: R) -> Self {
        Self { repository }
    }

    /// Read-only CNPJ-change preview (legacy `Gerar`): validated ids only;
    /// the adapter discovers the targets from the connected schema.
    pub async fn preview_company_cnpj_change(
        &self,
        company_id: String,
        new_company_id: String,
    ) -> Result<CompanyCnpjChangePreview, CompanyOperationsApplicationError> {
        let (company_id, new_company_id) = normalize_cnpj_change_ids(&company_id, &new_company_id)?;
        self.repository
            .preview_company_cnpj_change(company_id, new_company_id)
            .await
            .map_err(map_repository_error)
    }

    /// Transactional CNPJ change: every discovered `(table, column)` is
    /// updated from the origin company to the new CNPJ with binds in one
    /// transaction. The adapter re-validates existence before writing and
    /// reports real progress through `on_progress`.
    pub async fn change_company_cnpj(
        &self,
        company_id: String,
        new_company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> Result<CompanyCnpjChangeResult, CompanyOperationsApplicationError> {
        let (company_id, new_company_id) = normalize_cnpj_change_ids(&company_id, &new_company_id)?;
        self.repository
            .change_company_cnpj(company_id, new_company_id, on_progress)
            .await
            .map_err(map_repository_error)
    }

    pub async fn validate_company_deletion(
        &self,
        company_id: String,
    ) -> Result<CompanyDeletionValidation, CompanyOperationsApplicationError> {
        let company_id = normalize_company_id_or_err(&company_id)?;
        self.repository
            .validate_company_deletion(company_id)
            .await
            .map_err(map_repository_error)
    }

    /// Transactional company deletion with the default-company handover in
    /// the same transaction (legacy `ValidarEmpresaPadrao` + script batch),
    /// reporting real progress through `on_progress`.
    pub async fn delete_company(
        &self,
        company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> Result<CompanyDeletionResult, CompanyOperationsApplicationError> {
        let company_id = normalize_company_id_or_err(&company_id)?;
        self.repository
            .delete_company(company_id, on_progress)
            .await
            .map_err(map_repository_error)
    }

    pub async fn preview_company_transfer(
        &self,
        request: CompanyTransferRequest,
    ) -> Result<CompanyTransferPreview, CompanyOperationsApplicationError> {
        let request = normalize_transfer_request(request, false)?;
        self.repository
            .preview_company_transfer(request)
            .await
            .map_err(map_repository_error)
    }

    /// Transactional transfer of registrations and/or employees to the
    /// destination company (legacy `TransferirCadastros`/
    /// `TransferirFuncionarios`), with optional deactivation.
    pub async fn transfer_company_registrations(
        &self,
        request: CompanyTransferRequest,
    ) -> Result<CompanyTransferResult, CompanyOperationsApplicationError> {
        let request = normalize_transfer_request(request, true)?;
        self.repository
            .transfer_company_registrations(request)
            .await
            .map_err(map_repository_error)
    }

    pub async fn preview_database_objects(
        &self,
    ) -> Result<DatabaseObjectsPreview, CompanyOperationsApplicationError> {
        self.repository
            .preview_database_objects()
            .await
            .map_err(map_repository_error)
    }

    /// Enables (`true`) or disables (`false`) every trigger/constraint of
    /// the connected schema currently in the opposite state. DDL does not
    /// roll back, so the result reports each object individually and the
    /// callback receives progress snapshots while the batch runs.
    pub async fn set_database_objects_enabled(
        &self,
        enabled: bool,
        on_progress: DatabaseObjectsProgressCallback,
    ) -> Result<DatabaseObjectsSetResult, CompanyOperationsApplicationError> {
        self.repository
            .set_database_objects_enabled(enabled, on_progress)
            .await
            .map_err(map_repository_error)
    }
}

fn map_repository_error(
    error: CompanyOperationsRepositoryError,
) -> CompanyOperationsApplicationError {
    match error {
        CompanyOperationsRepositoryError::NotConnected => {
            CompanyOperationsApplicationError::NotConnected
        }
        CompanyOperationsRepositoryError::OriginNotFound => {
            CompanyOperationsApplicationError::OriginNotFound
        }
        CompanyOperationsRepositoryError::DestinationNotFound => {
            CompanyOperationsApplicationError::DestinationNotFound
        }
        CompanyOperationsRepositoryError::DestinationAlreadyExists => {
            CompanyOperationsApplicationError::DestinationAlreadyExists
        }
        CompanyOperationsRepositoryError::DefaultCompanyWithoutReplacement => {
            CompanyOperationsApplicationError::DefaultCompanyWithoutReplacement
        }
        CompanyOperationsRepositoryError::CompanyHasDependents => {
            CompanyOperationsApplicationError::CompanyHasDependents
        }
        CompanyOperationsRepositoryError::NoTargets => CompanyOperationsApplicationError::NoTargets,
        CompanyOperationsRepositoryError::QueryFailed => {
            CompanyOperationsApplicationError::QueryFailed
        }
        CompanyOperationsRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            CompanyOperationsApplicationError::QueryFailedWithDiagnostic(diagnostic)
        }
        CompanyOperationsRepositoryError::WriteFailed => {
            CompanyOperationsApplicationError::WriteFailed
        }
        CompanyOperationsRepositoryError::WriteFailedWithDiagnostic(diagnostic) => {
            CompanyOperationsApplicationError::WriteFailedWithDiagnostic(diagnostic)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        can_delete_company, cnpj_change_targets, company_deletion_targets,
        company_has_linked_records, digits_only, format_company_cnpj_mask,
        normalize_new_company_cnpj, transfer_employees_sql, transfer_registrations_sql,
    };

    fn rows(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(table, column)| (table.to_string(), column.to_string()))
            .collect()
    }

    fn pairs(targets: &[super::CompanyOperationTarget]) -> Vec<(String, String)> {
        targets
            .iter()
            .map(|target| (target.table_name.clone(), target.column_name.clone()))
            .collect()
    }

    #[test]
    fn new_cnpj_requires_exactly_fourteen_digits_after_unmasking() {
        // The stored convention is the canonical masked form (legacy
        // screens show `10.654.550/0001-88`), so normalization returns it.
        assert_eq!(
            normalize_new_company_cnpj("01.368.970/0001-07"),
            Some("01.368.970/0001-07".to_owned())
        );
        assert_eq!(
            normalize_new_company_cnpj("01368970000107"),
            Some("01.368.970/0001-07".to_owned())
        );
        assert_eq!(normalize_new_company_cnpj("0136897000010"), None);
        assert_eq!(normalize_new_company_cnpj(""), None);
        assert_eq!(digits_only("01.368.970/0001-07"), "01368970000107");
    }

    #[test]
    fn cnpj_mask_is_the_canonical_stored_form() {
        assert_eq!(
            format_company_cnpj_mask("10654550000188"),
            "10.654.550/0001-88"
        );
        assert_eq!(format_company_cnpj_mask("123"), "123");
    }

    #[test]
    fn transfer_sql_binds_destination_and_origin_without_the_legacy_bug() {
        assert_eq!(
            transfer_employees_sql(false),
            "UPDATE FUNCIONARIOS C SET C.EMPRESA_ID = :1 WHERE C.EMPRESA_ID = :2"
        );
        assert!(!transfer_employees_sql(false).contains("IS NULL"));
        assert!(transfer_employees_sql(true).contains("C.ATIVO = 'N'"));
        assert!(transfer_registrations_sql(true).contains("C.SITUACAO = 'Inativo'"));
        assert_eq!(
            transfer_registrations_sql(false),
            "UPDATE CADASTROS C SET C.EMPRESA_ID = :1 WHERE C.EMPRESA_ID = :2"
        );
    }

    #[test]
    fn cnpj_change_targets_follow_the_legacy_segments_and_exclusions() {
        let targets = cnpj_change_targets(rows(&[
            ("EMPRESAS", "EMPRESA_ID"),
            ("EMPRESAS", "EMPRESA_USO"),
            ("PROMOCOES", "EMPRESA_ID"),
            ("PROMOCOES", "EMPRESA_USO"),
            ("PARAMETROS_GERAIS", "SIAC_EMPRESA_ID"),
            ("PARAMETROS_GERAIS", "EMPRESA_USO"),
            ("FINANCEIRO", "EMPRESA_ID"),
            ("FINANCEIRO", "EMPRESA_ALTERACAO"),
            ("FINANCEIRO", "OUTRA_COLUNA"),
            ("CADASTROS", "EMPRESA_ID"),
            ("BAN_INTEGRA_CONTABIL", "EMPRESA_USO"),
        ]));

        assert_eq!(
            pairs(&targets),
            rows(&[
                ("BAN_INTEGRA_CONTABIL", "EMPRESA_USO"),
                ("CADASTROS", "EMPRESA_ID"),
                ("FINANCEIRO", "EMPRESA_ALTERACAO"),
                ("FINANCEIRO", "EMPRESA_ID"),
                ("PARAMETROS_GERAIS", "EMPRESA_USO"),
                ("PARAMETROS_GERAIS", "SIAC_EMPRESA_ID"),
                ("EMPRESAS", "EMPRESA_ID"),
                ("EMPRESAS", "EMPRESA_USO"),
            ])
        );
    }

    #[test]
    fn company_operation_progress_serializes_camel_case_fields() {
        let progress = super::CompanyOperationProgress::new(
            super::COMPANY_OPERATION_CHANGE_CNPJ,
            "updating",
            10,
        );

        let value = serde_json::to_value(&progress).unwrap();

        assert_eq!(value["operation"], "change_company_cnpj");
        assert_eq!(value["stage"], "updating");
        assert_eq!(value["total"], 10);
        assert_eq!(value["processed"], 0);
        assert_eq!(value["tablesTotal"], 0);
        assert_eq!(value["tablesCompleted"], 0);
        assert!(value["currentTable"].is_null());
        assert!(value["currentColumn"].is_null());
        assert_eq!(value["affectedRows"], 0);
    }

    #[test]
    fn deletion_gate_requires_no_linked_rows_and_a_default_replacement() {
        assert!(can_delete_company(0, 0, false, None));
        assert!(can_delete_company(0, 0, true, Some("01.368.970/0001-07")));
        assert!(!can_delete_company(1, 0, false, None));
        assert!(!can_delete_company(0, 1, false, None));
        assert!(!can_delete_company(3, 4, true, Some("01.368.970/0001-07")));
        assert!(!can_delete_company(0, 0, true, None));
        assert!(company_has_linked_records(1, 0));
        assert!(company_has_linked_records(0, 1));
        assert!(!company_has_linked_records(0, 0));
    }

    #[test]
    fn company_deletion_validation_serializes_camel_case_fields() {
        let validation = super::CompanyDeletionValidation {
            company_id: "10.654.550/0001-88".to_owned(),
            registrations_count: 9,
            employees_count: 4,
            stock_transfer_references_count: 2,
            is_default_company: false,
            default_replacement_company_id: None,
            can_delete: false,
        };

        let value = serde_json::to_value(&validation).unwrap();

        assert_eq!(value["companyId"], "10.654.550/0001-88");
        assert_eq!(value["registrationsCount"], 9);
        assert_eq!(value["employeesCount"], 4);
        assert_eq!(value["stockTransferReferencesCount"], 2);
        assert_eq!(value["isDefaultCompany"], false);
        assert!(value["defaultReplacementCompanyId"].is_null());
        assert_eq!(value["canDelete"], false);
    }

    #[test]
    fn company_deletion_targets_preserve_cadastros_funcionarios_and_promocoes() {
        let targets = company_deletion_targets(rows(&[
            ("EMPRESAS", "SIAC_EMPRESA_ID"),
            ("CADASTROS", "EMPRESA_ID"),
            ("FUNCIONARIOS", "EMPRESA_ID"),
            ("PROMOCOES", "EMPRESA_ID"),
            ("PARAMETROS_X", "EMPRESA_ID"),
            ("FINANCEIRO", "EMPRESA_ALTERACAO"),
            ("FINANCEIRO", "EMPRESA_ID"),
            ("EMPRESA_PADRAO", "EMPRESA_ID"),
            ("EMPRESAS", "EMPRESA_USO"),
            ("LIV_INTEGRA_CONTABIL", "EMPRESA_USO"),
        ]));

        assert_eq!(
            pairs(&targets),
            rows(&[
                ("EMPRESA_PADRAO", "EMPRESA_ID"),
                ("FINANCEIRO", "EMPRESA_ID"),
                ("PARAMETROS_X", "EMPRESA_ID"),
                ("EMPRESAS", "SIAC_EMPRESA_ID"),
            ])
        );
    }
}
