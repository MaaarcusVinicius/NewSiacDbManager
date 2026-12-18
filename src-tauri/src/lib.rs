pub mod application;
pub mod domain;
pub mod infrastructure;

use std::path::Path;
use std::sync::OnceLock;

use application::agenda::{
    AgendaApplicationError, AgendaPasswordStatus, AgendaService, AppointmentFilter,
    AppointmentInput, AppointmentRecord, ClientInput, ClientRecord, ProfessionalInput,
    ProfessionalRecord, SmtpConfigInput, SmtpConfigView,
};
use application::company_operations::{
    COMPANY_OPERATION_PROGRESS_EVENT_NAME, CompanyCnpjChangePreview, CompanyCnpjChangeResult,
    CompanyDeletionResult, CompanyDeletionValidation, CompanyOperationProgress,
    CompanyOperationsApplicationError, CompanyOperationsService, CompanyTransferPreview,
    CompanyTransferRequest, CompanyTransferResult, DATABASE_OBJECTS_PROGRESS_EVENT_NAME,
    DatabaseObjectsPreview, DatabaseObjectsProgress, DatabaseObjectsSetResult,
};
use application::dba::{
    CreateOracleUserRequest, CreateOracleUserResult, DbaApplicationError, DbaService, DbaUser,
    KillOracleSessionRequest, OracleUserCreationProgress,
};
use application::diagnostics::{
    ApplicationError, DiagnosticsRepository, DiagnosticsService, RuntimeMetadata,
};
use application::oracle::{
    ActiveProduct, CompanyFinancialMovementsFilter, CompanyFinancialMovementsPage, CompanySummary,
    FinancialAccountTypeFilter, FinancialCreditDeletionResult, FinancialDocumentIdMode,
    FinancialMovementAlteration, FinancialMovementWriteResult, FinancialPeriodDateType,
    FinancialPeriodFilter, FinancialStatusFilter, MovementCleanupAnalysis, MovementCleanupResult,
    MovementProtectedTablesResult, MovementSelectionAnalysis, OracleApplicationError,
    OracleConnectionInfo, OracleCredentials, OracleDiagnostic, OracleRepositoryError,
    OracleService, OracleSessionSnapshotError,
};
use application::oracle_info::{
    OracleDatafile, OracleInfoApplicationError, OracleInfoService, OracleInstanceInfo,
    OracleParameter, TablespaceSummary,
};
use application::saved_oracle_connections::{
    SaveOracleConnectionRequest, SavedOracleConnectionSummary, SavedOracleConnectionsError,
    SavedOracleConnectionsService,
};
use domain::backup_restore::BackupRestoreRequest;
use domain::diagnostics::{DatabaseHealth, DatabaseStatus, DiagnosticsReport};
use infrastructure::agenda_email::LettreAgendaMailer;
use infrastructure::{
    agenda::AgendaSqliteRepository,
    backup_restore::BackupRestoreManager,
    local_logs::{self, LocalLogsSnapshot},
    oracle::OracleProductRepository,
    saved_oracle_connections::SavedOracleConnectionRepository,
    secret_protection::WindowsDpapiProtector,
    sqlite::SqliteDiagnosticsRepository,
    system_info::SysinfoStationCollector,
};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};
use tracing_subscriber::EnvFilter;

struct AppState {
    diagnostics: DiagnosticsService<SqliteDiagnosticsRepository>,
    oracle: OracleService<OracleProductRepository>,
    oracle_repository: OracleProductRepository,
    dba: DbaService<OracleProductRepository>,
    oracle_info: OracleInfoService<OracleProductRepository>,
    saved_connections: SavedOracleConnectionsService<
        SavedOracleConnectionRepository,
        WindowsDpapiProtector,
        OracleService<OracleProductRepository>,
    >,
    backup_restore: BackupRestoreManager,
    company_operations: CompanyOperationsService<OracleProductRepository>,
    agenda: AgendaService<AgendaSqliteRepository, LettreAgendaMailer>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendReadyEvent {
    database_status: DatabaseStatus,
    schema_version: u32,
}

impl From<DatabaseHealth> for BackendReadyEvent {
    fn from(database: DatabaseHealth) -> Self {
        Self {
            database_status: database.status,
            schema_version: database.schema_version,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IpcError {
    code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    oracle_error: Option<Box<OracleDiagnostic>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    operation_progress: Option<Box<OracleUserCreationProgress>>,
}

impl IpcError {
    fn new(code: &'static str) -> Self {
        Self {
            code,
            detail: None,
            message: None,
            oracle_error: None,
            operation_progress: None,
        }
    }

    fn with_detail(code: &'static str, detail: String) -> Self {
        Self {
            code,
            detail: Some(detail),
            message: None,
            oracle_error: None,
            operation_progress: None,
        }
    }

    fn with_message(code: &'static str, message: String) -> Self {
        Self {
            code,
            detail: None,
            message: Some(message),
            oracle_error: None,
            operation_progress: None,
        }
    }

    fn with_oracle_error(code: &'static str, oracle_error: OracleDiagnostic) -> Self {
        Self {
            code,
            detail: None,
            message: None,
            oracle_error: Some(Box::new(oracle_error)),
            operation_progress: None,
        }
    }

    fn with_operation_progress(
        code: &'static str,
        operation_progress: OracleUserCreationProgress,
    ) -> Self {
        Self {
            code,
            detail: None,
            message: None,
            oracle_error: None,
            operation_progress: Some(Box::new(operation_progress)),
        }
    }
}

impl From<ApplicationError> for IpcError {
    fn from(_: ApplicationError) -> Self {
        Self::new("DATABASE_UNAVAILABLE")
    }
}

impl From<AgendaApplicationError> for IpcError {
    fn from(error: AgendaApplicationError) -> Self {
        match error {
            AgendaApplicationError::Unavailable => Self::new("AGENDA_DATABASE_UNAVAILABLE"),
            AgendaApplicationError::Failed(detail) => {
                Self::with_message("AGENDA_QUERY_FAILED", detail)
            }
            AgendaApplicationError::Validation(message) => {
                Self::with_message("AGENDA_VALIDATION_FAILED", message)
            }
            AgendaApplicationError::NotFound => Self::new("AGENDA_NOT_FOUND"),
            AgendaApplicationError::Conflict(message) => {
                Self::with_message("AGENDA_CONFLICT", message)
            }
            AgendaApplicationError::Locked => Self::new("AGENDA_LOCKED"),
            AgendaApplicationError::InvalidPassword => Self::new("AGENDA_INVALID_PASSWORD"),
            AgendaApplicationError::PasswordAlreadyDefined => {
                Self::new("AGENDA_PASSWORD_ALREADY_DEFINED")
            }
            AgendaApplicationError::PasswordNotDefined => Self::new("AGENDA_PASSWORD_NOT_DEFINED"),
            AgendaApplicationError::AuditFailed => Self::new("AGENDA_AUDIT_FAILED"),
            AgendaApplicationError::EmailNotConfigured(detail) => {
                Self::with_message("AGENDA_EMAIL_NOT_CONFIGURED", detail)
            }
            AgendaApplicationError::EmailFailed(detail) => {
                Self::with_message("AGENDA_EMAIL_FAILED", detail)
            }
            AgendaApplicationError::RecoveryEmailMissing => {
                Self::new("AGENDA_RECOVERY_EMAIL_MISSING")
            }
        }
    }
}

impl From<OracleApplicationError> for IpcError {
    fn from(error: OracleApplicationError) -> Self {
        match error {
            OracleApplicationError::InvalidConnectionDetails => {
                Self::new("ORACLE_INVALID_CONNECTION")
            }
            OracleApplicationError::InvalidCompanyId => Self::new("ORACLE_INVALID_COMPANY_ID"),
            OracleApplicationError::InvalidFilter => Self::new("ORACLE_INVALID_FILTER"),
            OracleApplicationError::InvalidPeriod => Self::new("ORACLE_INVALID_PERIOD"),
            OracleApplicationError::FinancialWriteFailed => {
                Self::new("ORACLE_FINANCIAL_WRITE_FAILED")
            }
            OracleApplicationError::FinancialWriteFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_FINANCIAL_WRITE_FAILED", diagnostic)
            }
            OracleApplicationError::FinancialCreditDeleteFailed => {
                Self::new("ORACLE_FINANCIAL_CREDIT_DELETE_FAILED")
            }
            OracleApplicationError::FinancialCreditDeleteFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_FINANCIAL_CREDIT_DELETE_FAILED", diagnostic)
            }
            OracleApplicationError::MovementCleanupFailed => {
                Self::new("ORACLE_MOVEMENT_CLEANUP_FAILED")
            }
            OracleApplicationError::MovementCleanupFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_MOVEMENT_CLEANUP_FAILED", diagnostic)
            }
            OracleApplicationError::MovementCleanupBusy => {
                Self::new("ORACLE_MOVEMENT_CLEANUP_BUSY")
            }
            OracleApplicationError::Unavailable => Self::new("ORACLE_UNAVAILABLE"),
            OracleApplicationError::UnavailableWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_UNAVAILABLE", diagnostic)
            }
            OracleApplicationError::NotConnected => Self::new("ORACLE_NOT_CONNECTED"),
            OracleApplicationError::QueryFailed => Self::new("ORACLE_QUERY_FAILED"),
            OracleApplicationError::QueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_QUERY_FAILED", diagnostic)
            }
        }
    }
}

impl From<DbaApplicationError> for IpcError {
    fn from(error: DbaApplicationError) -> Self {
        match error {
            DbaApplicationError::NotConnected => Self::new("DBA_NOT_CONNECTED"),
            DbaApplicationError::InvalidUsername => Self::new("DBA_INVALID_USERNAME"),
            DbaApplicationError::ActiveSessions => Self::new("DBA_ACTIVE_SESSIONS"),
            DbaApplicationError::CannotKillCurrentSession => {
                Self::new("DBA_CANNOT_KILL_CURRENT_SESSION")
            }
            DbaApplicationError::SessionNotFound => Self::new("DBA_SESSION_NOT_FOUND"),
            DbaApplicationError::QueryFailed => Self::new("DBA_QUERY_FAILED"),
            DbaApplicationError::QueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("DBA_QUERY_FAILED", diagnostic)
            }
            DbaApplicationError::DropFailed => Self::new("DBA_DROP_FAILED"),
            DbaApplicationError::DropFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("DBA_DROP_FAILED", diagnostic)
            }
            DbaApplicationError::CreateUserFailed {
                diagnostic,
                progress,
            } => {
                let mut ipc_error =
                    Self::with_operation_progress("DBA_CREATE_USER_FAILED", progress);
                ipc_error.oracle_error = diagnostic.map(Box::new);
                ipc_error
            }
            DbaApplicationError::UserAlreadyExists => Self::new("DBA_USER_ALREADY_EXISTS"),
            DbaApplicationError::CreateUserTemplateInvalid => {
                Self::new("DBA_CREATE_USER_TEMPLATE_INVALID")
            }
            DbaApplicationError::KillFailed => Self::new("DBA_KILL_SESSION_FAILED"),
            DbaApplicationError::KillFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("DBA_KILL_SESSION_FAILED", diagnostic)
            }
        }
    }
}

struct DbaCommandFailureLog<'a> {
    command: &'static str,
    username: &'a str,
    code: &'static str,
    oracle_code: Option<&'a str>,
    oracle_message: Option<&'a str>,
}

impl<'a> DbaCommandFailureLog<'a> {
    fn from_error(command: &'static str, username: &'a str, error: &'a IpcError) -> Self {
        let oracle = error.oracle_error.as_deref();
        Self {
            command,
            username,
            code: error.code,
            oracle_code: oracle.and_then(|diagnostic| diagnostic.code.as_deref()),
            oracle_message: oracle.map(|diagnostic| diagnostic.message.as_str()),
        }
    }

    fn emit(&self) {
        tracing::error!(
            command = self.command,
            username = self.username,
            code = self.code,
            oracle_code = self.oracle_code.unwrap_or(""),
            oracle_message = self.oracle_message.unwrap_or(""),
            "DBA Oracle command failed"
        );
    }
}

fn loggable_target_username(username: &str) -> String {
    application::dba::normalize_username(username).unwrap_or_else(|| "<invalid>".to_owned())
}

impl From<CompanyOperationsApplicationError> for IpcError {
    fn from(error: CompanyOperationsApplicationError) -> Self {
        match error {
            CompanyOperationsApplicationError::InvalidCompanyId => {
                Self::new("COMPANY_OPS_INVALID_COMPANY")
            }
            CompanyOperationsApplicationError::InvalidCnpj => Self::new("COMPANY_OPS_INVALID_CNPJ"),
            CompanyOperationsApplicationError::SameCompany => Self::new("COMPANY_OPS_SAME_COMPANY"),
            CompanyOperationsApplicationError::InvalidTransfer => {
                Self::new("COMPANY_OPS_INVALID_TRANSFER")
            }
            CompanyOperationsApplicationError::NotConnected => {
                Self::new("COMPANY_OPS_NOT_CONNECTED")
            }
            CompanyOperationsApplicationError::OriginNotFound => {
                Self::new("COMPANY_OPS_ORIGIN_NOT_FOUND")
            }
            CompanyOperationsApplicationError::DestinationNotFound => {
                Self::new("COMPANY_OPS_DESTINATION_NOT_FOUND")
            }
            CompanyOperationsApplicationError::DestinationAlreadyExists => {
                Self::new("COMPANY_OPS_DESTINATION_EXISTS")
            }
            CompanyOperationsApplicationError::DefaultCompanyWithoutReplacement => {
                Self::new("COMPANY_OPS_DEFAULT_REPLACEMENT_UNAVAILABLE")
            }
            CompanyOperationsApplicationError::CompanyHasDependents => {
                Self::new("COMPANY_OPS_COMPANY_HAS_DEPENDENTS")
            }
            CompanyOperationsApplicationError::NoTargets => Self::new("COMPANY_OPS_NO_TARGETS"),
            CompanyOperationsApplicationError::QueryFailed => Self::new("COMPANY_OPS_QUERY_FAILED"),
            CompanyOperationsApplicationError::QueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("COMPANY_OPS_QUERY_FAILED", diagnostic)
            }
            CompanyOperationsApplicationError::WriteFailed => Self::new("COMPANY_OPS_WRITE_FAILED"),
            CompanyOperationsApplicationError::WriteFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("COMPANY_OPS_WRITE_FAILED", diagnostic)
            }
        }
    }
}

impl From<OracleInfoApplicationError> for IpcError {
    fn from(error: OracleInfoApplicationError) -> Self {
        match error {
            OracleInfoApplicationError::NotConnected => Self::new("ORACLE_INFO_NOT_CONNECTED"),
            OracleInfoApplicationError::InstanceQueryFailed => {
                Self::new("ORACLE_INSTANCE_QUERY_FAILED")
            }
            OracleInfoApplicationError::InstanceQueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_INSTANCE_QUERY_FAILED", diagnostic)
            }
            OracleInfoApplicationError::TablespaceQueryFailed => {
                Self::new("ORACLE_TABLESPACE_QUERY_FAILED")
            }
            OracleInfoApplicationError::TablespaceQueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_TABLESPACE_QUERY_FAILED", diagnostic)
            }
            OracleInfoApplicationError::DatafilesQueryFailed => {
                Self::new("ORACLE_DATAFILES_QUERY_FAILED")
            }
            OracleInfoApplicationError::DatafilesQueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_DATAFILES_QUERY_FAILED", diagnostic)
            }
            OracleInfoApplicationError::ParametersQueryFailed => {
                Self::new("ORACLE_PARAMETERS_QUERY_FAILED")
            }
            OracleInfoApplicationError::ParametersQueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_PARAMETERS_QUERY_FAILED", diagnostic)
            }
        }
    }
}

impl From<SavedOracleConnectionsError> for IpcError {
    fn from(error: SavedOracleConnectionsError) -> Self {
        match error {
            SavedOracleConnectionsError::StorageUnavailable => {
                Self::new("SAVED_CONNECTION_STORAGE_UNAVAILABLE")
            }
            SavedOracleConnectionsError::NotFound => Self::new("SAVED_CONNECTION_NOT_FOUND"),
            SavedOracleConnectionsError::StorageFailed => {
                Self::new("SAVED_CONNECTION_STORAGE_FAILED")
            }
            SavedOracleConnectionsError::InvalidConnectionDetails => {
                Self::new("SAVED_CONNECTION_INVALID_DETAILS")
            }
            SavedOracleConnectionsError::CredentialProtectionUnavailable => {
                Self::new("SAVED_CONNECTION_PROTECTION_UNAVAILABLE")
            }
            SavedOracleConnectionsError::CredentialCannotBeDecrypted => {
                Self::new("SAVED_CONNECTION_UNREADABLE")
            }
            SavedOracleConnectionsError::UnsupportedProtectionVersion => {
                Self::new("SAVED_CONNECTION_UNSUPPORTED_VERSION")
            }
            SavedOracleConnectionsError::OracleConnectionFailed => {
                Self::new("SAVED_ORACLE_UNAVAILABLE")
            }
            SavedOracleConnectionsError::OracleConnectionFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("SAVED_ORACLE_UNAVAILABLE", diagnostic)
            }
        }
    }
}

impl From<OracleSessionSnapshotError> for IpcError {
    fn from(error: OracleSessionSnapshotError) -> Self {
        match error {
            OracleSessionSnapshotError::NotConnected => Self::new("ORACLE_NOT_CONNECTED"),
            OracleSessionSnapshotError::StaleGeneration { .. } => {
                Self::new("ORACLE_SESSION_CHANGED")
            }
        }
    }
}

impl From<OracleRepositoryError> for IpcError {
    fn from(error: OracleRepositoryError) -> Self {
        match error {
            OracleRepositoryError::Unavailable => Self::new("ORACLE_UNAVAILABLE"),
            OracleRepositoryError::UnavailableWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_UNAVAILABLE", diagnostic)
            }
            OracleRepositoryError::NotConnected => Self::new("ORACLE_NOT_CONNECTED"),
            OracleRepositoryError::QueryFailed => Self::new("ORACLE_QUERY_FAILED"),
            OracleRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
                Self::with_oracle_error("ORACLE_QUERY_FAILED", diagnostic)
            }
            OracleRepositoryError::MovementCleanupBusy => Self::new("ORACLE_MOVEMENT_CLEANUP_BUSY"),
        }
    }
}

// No `Debug`: this payload carries the operation password.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartBackupRestoreJobRequest {
    request: BackupRestoreRequest,
    password: String,
    expected_generation: u64,
    #[serde(default)]
    force_overlap: bool,
}

fn backup_restore_start_ipc_error(error: String) -> IpcError {
    if let Some(conflicting_job_id) =
        error.strip_prefix(infrastructure::backup_restore::IMPORT_CONFLICT_ERROR_PREFIX)
    {
        return IpcError::with_detail(
            "BACKUP_RESTORE_IMPORT_CONFLICT",
            conflicting_job_id.to_owned(),
        );
    }
    if error.contains("maximum number of active jobs") {
        return IpcError::new("BACKUP_RESTORE_JOB_LIMIT");
    }
    if error.contains("Oracle utility") {
        return IpcError::new("BACKUP_RESTORE_TOOL_UNAVAILABLE");
    }
    if error.contains("local dump file already exists") {
        return IpcError::new("BACKUP_RESTORE_DUMP_ALREADY_EXISTS");
    }
    if error.contains("local dump file does not exist") {
        return IpcError::new("BACKUP_RESTORE_DUMP_NOT_FOUND");
    }
    if error.contains("local directory does not exist") {
        return IpcError::new("BACKUP_RESTORE_LOCAL_DIRECTORY_NOT_FOUND");
    }
    if error.contains("job identifier was not found") {
        return IpcError::new("BACKUP_RESTORE_JOB_NOT_FOUND");
    }
    // Domain/builder validation messages are safe, fixed English strings that
    // never contain credentials, SQL values, or user-supplied secrets.
    IpcError::with_message("BACKUP_RESTORE_INVALID_REQUEST", error)
}

fn backup_restore_cancel_ipc_error(error: String) -> IpcError {
    if error.contains("was not found") {
        return IpcError::new("BACKUP_RESTORE_JOB_NOT_FOUND");
    }
    if error.contains("transition is invalid") {
        return IpcError::new("BACKUP_RESTORE_INVALID_TRANSITION");
    }
    IpcError::new("BACKUP_RESTORE_CANCEL_FAILED")
}

fn backup_restore_dismiss_ipc_error(error: String) -> IpcError {
    if error.contains("was not found") {
        return IpcError::new("BACKUP_RESTORE_JOB_NOT_FOUND");
    }
    if error.contains("still active") {
        return IpcError::new("BACKUP_RESTORE_JOB_ACTIVE");
    }
    IpcError::new("BACKUP_RESTORE_DISMISS_FAILED")
}

#[tauri::command]
async fn get_backup_restore_capabilities(
    state: State<'_, AppState>,
) -> Result<infrastructure::backup_restore::BackupRestoreCapabilities, IpcError> {
    Ok(state.backup_restore.capabilities())
}

#[tauri::command]
async fn list_backup_restore_schemas(state: State<'_, AppState>) -> Result<Vec<String>, IpcError> {
    state
        .oracle_repository
        .list_backup_restore_schemas()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn list_backup_restore_tables(
    schema: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, IpcError> {
    let schema = domain::backup_restore::OracleIdentifier::new(schema).map_err(|_| {
        IpcError::with_message(
            "BACKUP_RESTORE_INVALID_REQUEST",
            "schema identifier is invalid".to_owned(),
        )
    })?;
    state
        .oracle_repository
        .list_backup_restore_tables(schema.as_str())
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn list_backup_restore_directories(
    state: State<'_, AppState>,
) -> Result<Vec<application::backup_restore::OracleDirectoryOption>, IpcError> {
    state
        .oracle_repository
        .list_backup_restore_directories()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn start_backup_restore_job(
    app: tauri::AppHandle,
    payload: StartBackupRestoreJobRequest,
    state: State<'_, AppState>,
) -> Result<infrastructure::backup_restore::BackupRestoreJobStartResponse, IpcError> {
    if payload.password.is_empty() {
        return Err(IpcError::new("BACKUP_RESTORE_PASSWORD_REQUIRED"));
    }
    let audit_schema = match &payload.request {
        BackupRestoreRequest::Export(request) => request.schema.as_str().to_owned(),
        BackupRestoreRequest::Import(request) => request.destination_schema.as_str().to_owned(),
    };
    let session = state
        .oracle
        .session_snapshot(Some(payload.expected_generation))
        .await
        .map_err(IpcError::from)?;
    let connection = application::backup_restore::ConnectionSnapshot {
        generation: session.generation,
        username: session.username.clone(),
        server_ip: session.server_ip.clone(),
        service: session.service.clone(),
        port: session.port,
    };
    state
        .backup_restore
        .start_job(
            app,
            payload.request,
            payload.password,
            connection,
            session.username,
            audit_schema,
            payload.force_overlap,
        )
        .map_err(backup_restore_start_ipc_error)
}

#[tauri::command]
async fn preview_backup_restore_command(
    request: BackupRestoreRequest,
    expected_generation: u64,
    state: State<'_, AppState>,
) -> Result<String, IpcError> {
    let session = state
        .oracle
        .session_snapshot(Some(expected_generation))
        .await
        .map_err(IpcError::from)?;
    let connection = application::backup_restore::ConnectionSnapshot {
        generation: session.generation,
        username: session.username.clone(),
        server_ip: session.server_ip.clone(),
        service: session.service.clone(),
        port: session.port,
    };
    state
        .backup_restore
        .preview_command(&request, connection)
        .map_err(backup_restore_start_ipc_error)
}

#[tauri::command]
async fn get_backup_restore_job(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<Option<application::backup_restore::BackupRestoreJobSnapshot>, IpcError> {
    Ok(state.backup_restore.get_job(&job_id))
}

#[tauri::command]
async fn list_backup_restore_jobs(
    state: State<'_, AppState>,
) -> Result<Vec<application::backup_restore::BackupRestoreJobSnapshot>, IpcError> {
    Ok(state.backup_restore.list_jobs())
}

#[tauri::command]
async fn cancel_backup_restore_job(
    app: tauri::AppHandle,
    job_id: String,
    state: State<'_, AppState>,
) -> Result<application::backup_restore::BackupRestoreJobSnapshot, IpcError> {
    state
        .backup_restore
        .cancel_job(&app, &job_id)
        .map_err(backup_restore_cancel_ipc_error)
}

#[tauri::command]
async fn dismiss_backup_restore_job(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<(), IpcError> {
    state
        .backup_restore
        .dismiss_job(&job_id)
        .map_err(backup_restore_dismiss_ipc_error)
}
#[tauri::command]
async fn cancel_all_backup_restore_jobs(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, IpcError> {
    state.backup_restore.cancel_all_active(&app);
    Ok(state.backup_restore.has_active_jobs())
}

#[tauri::command]
async fn has_active_backup_restore_jobs(state: State<'_, AppState>) -> Result<bool, IpcError> {
    Ok(state.backup_restore.has_active_jobs())
}

#[tauri::command]
async fn get_diagnostics(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<DiagnosticsReport, IpcError> {
    let report = state.diagnostics.execute().await.map_err(IpcError::from)?;

    if let Err(error) = window.emit(
        "system:backend-ready",
        BackendReadyEvent::from(report.database.clone()),
    ) {
        tracing::warn!(%error, "Could not emit backend readiness event");
    }

    Ok(report)
}

#[tauri::command]
async fn connect_oracle(
    username: String,
    password: String,
    server_ip: String,
    state: State<'_, AppState>,
) -> Result<OracleConnectionInfo, IpcError> {
    state
        .oracle
        .connect(OracleCredentials::new(username, password, server_ip))
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_dba_users(state: State<'_, AppState>) -> Result<Vec<DbaUser>, IpcError> {
    state.dba.list_users().await.map_err(IpcError::from)
}

#[tauri::command]
async fn create_oracle_user(
    username: String,
    state: State<'_, AppState>,
) -> Result<CreateOracleUserResult, IpcError> {
    state
        .dba
        .create_user(CreateOracleUserRequest { username })
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn drop_oracle_user(
    username: String,
    kill_sessions: bool,
    state: State<'_, AppState>,
) -> Result<(), IpcError> {
    let log_username = loggable_target_username(&username);
    match state
        .dba
        .drop_user(application::dba::DropOracleUserRequest {
            username,
            kill_sessions,
        })
        .await
    {
        Ok(()) => Ok(()),
        Err(error) => {
            let ipc_error = IpcError::from(error);
            DbaCommandFailureLog::from_error("drop_oracle_user", &log_username, &ipc_error).emit();
            Err(ipc_error)
        }
    }
}

#[tauri::command]
async fn kill_oracle_session(
    username: String,
    sid: u32,
    serial: u32,
    state: State<'_, AppState>,
) -> Result<(), IpcError> {
    let log_username = loggable_target_username(&username);
    match state
        .dba
        .kill_session(KillOracleSessionRequest {
            username,
            sid,
            serial,
        })
        .await
    {
        Ok(()) => Ok(()),
        Err(error) => {
            let ipc_error = IpcError::from(error);
            DbaCommandFailureLog::from_error("kill_oracle_session", &log_username, &ipc_error)
                .emit();
            Err(ipc_error)
        }
    }
}

#[tauri::command]
async fn read_local_logs(app: tauri::AppHandle) -> Result<LocalLogsSnapshot, IpcError> {
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|_| IpcError::new("LOCAL_LOGS_READ_FAILED"))?;
    tokio::task::spawn_blocking(move || local_logs::read_local_logs(&log_dir))
        .await
        .map_err(|_| IpcError::new("LOCAL_LOGS_READ_FAILED"))?
        .map_err(|_| IpcError::new("LOCAL_LOGS_READ_FAILED"))
}

#[tauri::command]
async fn get_oracle_instance_info(
    state: State<'_, AppState>,
) -> Result<OracleInstanceInfo, IpcError> {
    state
        .oracle_info
        .get_instance_info()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_oracle_tablespace_summary(
    state: State<'_, AppState>,
) -> Result<Vec<TablespaceSummary>, IpcError> {
    state
        .oracle_info
        .get_tablespace_summary()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_oracle_datafiles(state: State<'_, AppState>) -> Result<Vec<OracleDatafile>, IpcError> {
    state
        .oracle_info
        .get_datafiles()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_oracle_parameters(
    state: State<'_, AppState>,
) -> Result<Vec<OracleParameter>, IpcError> {
    state
        .oracle_info
        .get_parameters()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn list_saved_oracle_connections(
    state: State<'_, AppState>,
) -> Result<Vec<SavedOracleConnectionSummary>, IpcError> {
    state.saved_connections.list().await.map_err(IpcError::from)
}

#[tauri::command]
async fn save_oracle_connection(
    username: String,
    password: String,
    server_ip: String,
    state: State<'_, AppState>,
) -> Result<SavedOracleConnectionSummary, IpcError> {
    state
        .saved_connections
        .save(SaveOracleConnectionRequest {
            username,
            password,
            server_ip,
        })
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn connect_saved_oracle_connection(
    id: i64,
    state: State<'_, AppState>,
) -> Result<OracleConnectionInfo, IpcError> {
    state
        .saved_connections
        .connect_saved(id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_saved_oracle_connection(
    id: i64,
    state: State<'_, AppState>,
) -> Result<(), IpcError> {
    state
        .saved_connections
        .delete(id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn disconnect_oracle(state: State<'_, AppState>) -> Result<(), IpcError> {
    state.oracle.disconnect().await.map_err(IpcError::from)
}

#[tauri::command]
async fn get_active_products(state: State<'_, AppState>) -> Result<Vec<ActiveProduct>, IpcError> {
    state
        .oracle
        .list_active_products()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_companies(state: State<'_, AppState>) -> Result<Vec<CompanySummary>, IpcError> {
    state.oracle.list_companies().await.map_err(IpcError::from)
}

/// Typed legacy financial filters (FUNC 000014) from the frontend. Unknown
/// enum spellings are rejected here (`ORACLE_INVALID_FILTER`) before any
/// Oracle access; predicates are derived from the enums in the adapter.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompanyFinancialMovementsFilterInput {
    #[serde(default, deserialize_with = "de_account_type_filter")]
    account_type: FinancialAccountTypeFilter,
    #[serde(default, deserialize_with = "de_status_filter")]
    status: FinancialStatusFilter,
    #[serde(default)]
    period: Option<FinancialPeriodFilterInput>,
    #[serde(default)]
    page: Option<i32>,
    #[serde(default)]
    page_size: Option<i32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinancialPeriodFilterInput {
    date_type: String,
    start_date: String,
    end_date: String,
}

fn de_account_type_filter<'de, D>(deserializer: D) -> Result<FinancialAccountTypeFilter, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<String>::deserialize(deserializer)?;
    Ok(match value.as_deref() {
        None | Some("ALL") => FinancialAccountTypeFilter::All,
        Some("RECEIVABLE") => FinancialAccountTypeFilter::Receivable,
        Some("PAYABLE") => FinancialAccountTypeFilter::Payable,
        Some(_) => FinancialAccountTypeFilter::All,
    })
}

fn de_status_filter<'de, D>(deserializer: D) -> Result<FinancialStatusFilter, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<String>::deserialize(deserializer)?;
    Ok(match value.as_deref() {
        None | Some("ALL") => FinancialStatusFilter::All,
        Some("OPEN") => FinancialStatusFilter::Open,
        Some("SETTLED_OR_CANCELLED") => FinancialStatusFilter::SettledOrCancelled,
        Some("DISCOUNTED") => FinancialStatusFilter::Discounted,
        Some("EXTENDED") => FinancialStatusFilter::Extended,
        Some(_) => FinancialStatusFilter::All,
    })
}

impl TryFrom<CompanyFinancialMovementsFilterInput> for CompanyFinancialMovementsFilter {
    type Error = OracleApplicationError;

    fn try_from(input: CompanyFinancialMovementsFilterInput) -> Result<Self, Self::Error> {
        let period = match input.period {
            None => None,
            Some(period) => {
                let date_type = match period.date_type.as_str() {
                    "REGISTRATION" => FinancialPeriodDateType::Registration,
                    "ISSUE" => FinancialPeriodDateType::Issue,
                    "DUE" => FinancialPeriodDateType::Due,
                    "SETTLEMENT" => FinancialPeriodDateType::Settlement,
                    _ => return Err(OracleApplicationError::InvalidFilter),
                };
                Some(FinancialPeriodFilter {
                    date_type,
                    start_date: period.start_date,
                    end_date: period.end_date,
                })
            }
        };
        Ok(Self {
            account_type: input.account_type,
            status: input.status,
            period,
            page: input.page,
            page_size: input.page_size,
        })
    }
}

#[tauri::command]
async fn get_company_financial_movements(
    company_id: String,
    filters: Option<CompanyFinancialMovementsFilterInput>,
    state: State<'_, AppState>,
) -> Result<CompanyFinancialMovementsPage, IpcError> {
    let filter = match filters {
        Some(input) => CompanyFinancialMovementsFilter::try_from(input).map_err(IpcError::from)?,
        None => CompanyFinancialMovementsFilter::default(),
    };
    state
        .oracle
        .list_company_financial_movements(company_id, filter)
        .await
        .map_err(IpcError::from)
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinancialMovementAlterationInput {
    #[serde(default)]
    clear_order_id: bool,
    #[serde(default)]
    clear_our_number: bool,
    #[serde(default)]
    document_id_text: Option<String>,
    #[serde(default, deserialize_with = "de_document_id_mode")]
    document_id_mode: FinancialDocumentIdMode,
}

fn de_document_id_mode<'de, D>(deserializer: D) -> Result<FinancialDocumentIdMode, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<String>::deserialize(deserializer)?;
    Ok(match value.as_deref() {
        Some("PREFIX") => FinancialDocumentIdMode::Prefix,
        _ => FinancialDocumentIdMode::Suffix,
    })
}

#[tauri::command]
async fn delete_company_financial_movements(
    company_id: String,
    row_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<FinancialMovementWriteResult, IpcError> {
    state
        .oracle
        .delete_company_financial_movements(company_id, row_ids)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn alter_company_financial_movements(
    company_id: String,
    row_ids: Vec<String>,
    alteration: FinancialMovementAlterationInput,
    state: State<'_, AppState>,
) -> Result<FinancialMovementWriteResult, IpcError> {
    state
        .oracle
        .alter_company_financial_movements(
            company_id,
            row_ids,
            FinancialMovementAlteration {
                clear_order_id: alteration.clear_order_id,
                clear_our_number: alteration.clear_our_number,
                document_id_text: alteration.document_id_text,
                document_id_mode: alteration.document_id_mode,
            },
        )
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_company_financial_credits(
    company_id: String,
    period: Option<FinancialPeriodFilterInput>,
    state: State<'_, AppState>,
) -> Result<FinancialCreditDeletionResult, IpcError> {
    let period = match period {
        None => None,
        Some(period) => {
            let filter =
                CompanyFinancialMovementsFilter::try_from(CompanyFinancialMovementsFilterInput {
                    account_type: FinancialAccountTypeFilter::All,
                    status: FinancialStatusFilter::All,
                    period: Some(period),
                    page: None,
                    page_size: None,
                })
                .map_err(IpcError::from)?;
            filter.period
        }
    };
    state
        .oracle
        .delete_company_financial_credits(company_id, period)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn analyze_movement_cleanup(
    state: State<'_, AppState>,
) -> Result<MovementCleanupAnalysis, IpcError> {
    state
        .oracle
        .analyze_movement_cleanup()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn clean_movement_tables(
    table_names: Vec<String>,
    state: State<'_, AppState>,
) -> Result<MovementCleanupResult, IpcError> {
    state
        .oracle
        .clean_movement_tables(table_names)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn analyze_movement_selection(
    state: State<'_, AppState>,
) -> Result<MovementSelectionAnalysis, IpcError> {
    state
        .oracle
        .analyze_movement_selection()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn clean_movement_selection(
    preserved_tables: Vec<String>,
    state: State<'_, AppState>,
) -> Result<MovementCleanupResult, IpcError> {
    state
        .oracle
        .clean_movement_selection(preserved_tables)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn add_movement_protected_tables(
    table_names: Vec<String>,
    state: State<'_, AppState>,
) -> Result<MovementProtectedTablesResult, IpcError> {
    state
        .oracle
        .add_movement_protected_tables(table_names)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn remove_movement_protected_tables(
    table_names: Vec<String>,
    state: State<'_, AppState>,
) -> Result<MovementProtectedTablesResult, IpcError> {
    state
        .oracle
        .remove_movement_protected_tables(table_names)
        .await
        .map_err(IpcError::from)
}

// ---------------------------------------------------------------------------
// Operações legadas de empresa (FUNC 000004–000007, Issue #11)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn preview_company_cnpj_change(
    company_id: String,
    new_company_id: String,
    state: State<'_, AppState>,
) -> Result<CompanyCnpjChangePreview, IpcError> {
    state
        .company_operations
        .preview_company_cnpj_change(company_id, new_company_id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn change_company_cnpj(
    app: tauri::AppHandle,
    company_id: String,
    new_company_id: String,
    state: State<'_, AppState>,
) -> Result<CompanyCnpjChangeResult, IpcError> {
    let on_progress = std::sync::Arc::new(move |progress: CompanyOperationProgress| {
        let _ = app.emit(COMPANY_OPERATION_PROGRESS_EVENT_NAME, &progress);
    });
    state
        .company_operations
        .change_company_cnpj(company_id, new_company_id, on_progress)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn validate_company_deletion(
    company_id: String,
    state: State<'_, AppState>,
) -> Result<CompanyDeletionValidation, IpcError> {
    state
        .company_operations
        .validate_company_deletion(company_id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_company(
    app: tauri::AppHandle,
    company_id: String,
    state: State<'_, AppState>,
) -> Result<CompanyDeletionResult, IpcError> {
    let on_progress = std::sync::Arc::new(move |progress: CompanyOperationProgress| {
        let _ = app.emit(COMPANY_OPERATION_PROGRESS_EVENT_NAME, &progress);
    });
    state
        .company_operations
        .delete_company(company_id, on_progress)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn preview_company_transfer(
    origin_company_id: String,
    destination_company_id: String,
    state: State<'_, AppState>,
) -> Result<CompanyTransferPreview, IpcError> {
    state
        .company_operations
        .preview_company_transfer(CompanyTransferRequest {
            origin_company_id,
            destination_company_id,
            transfer_registrations: true,
            deactivate_registrations: false,
            transfer_employees: true,
            deactivate_employees: false,
        })
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn transfer_company_registrations(
    origin_company_id: String,
    destination_company_id: String,
    transfer_registrations: bool,
    deactivate_registrations: bool,
    transfer_employees: bool,
    deactivate_employees: bool,
    state: State<'_, AppState>,
) -> Result<CompanyTransferResult, IpcError> {
    state
        .company_operations
        .transfer_company_registrations(CompanyTransferRequest {
            origin_company_id,
            destination_company_id,
            transfer_registrations,
            deactivate_registrations,
            transfer_employees,
            deactivate_employees,
        })
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn preview_database_objects(
    state: State<'_, AppState>,
) -> Result<DatabaseObjectsPreview, IpcError> {
    state
        .company_operations
        .preview_database_objects()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn set_database_objects_enabled(
    app: tauri::AppHandle,
    enabled: bool,
    state: State<'_, AppState>,
) -> Result<DatabaseObjectsSetResult, IpcError> {
    let on_progress = std::sync::Arc::new(move |progress: DatabaseObjectsProgress| {
        let _ = app.emit(DATABASE_OBJECTS_PROGRESS_EVENT_NAME, &progress);
    });
    state
        .company_operations
        .set_database_objects_enabled(enabled, on_progress)
        .await
        .map_err(IpcError::from)
}

// ---------------------------------------------------------------------------
// Módulo Agenda (SQLite local — NewAgenda/decisions.md D1/D2/D4)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn list_agenda_clients(
    search: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<ClientRecord>, IpcError> {
    state
        .agenda
        .list_clients(search)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn save_agenda_client(
    input: ClientInput,
    state: State<'_, AppState>,
) -> Result<ClientRecord, IpcError> {
    state
        .agenda
        .save_client(input)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_agenda_client(id: i64, state: State<'_, AppState>) -> Result<(), IpcError> {
    state.agenda.delete_client(id).await.map_err(IpcError::from)
}

#[tauri::command]
async fn list_agenda_professionals(
    state: State<'_, AppState>,
) -> Result<Vec<ProfessionalRecord>, IpcError> {
    state
        .agenda
        .list_professionals()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn save_agenda_professional(
    input: ProfessionalInput,
    state: State<'_, AppState>,
) -> Result<ProfessionalRecord, IpcError> {
    state
        .agenda
        .save_professional(input)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_agenda_professional(id: i64, state: State<'_, AppState>) -> Result<(), IpcError> {
    state
        .agenda
        .delete_professional(id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn list_agenda_appointments(
    filter: AppointmentFilter,
    state: State<'_, AppState>,
) -> Result<Vec<AppointmentRecord>, IpcError> {
    state
        .agenda
        .list_appointments(filter)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn create_agenda_appointment(
    input: AppointmentInput,
    state: State<'_, AppState>,
) -> Result<AppointmentRecord, IpcError> {
    state
        .agenda
        .create_appointment(input)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn update_agenda_appointment(
    id: i64,
    input: AppointmentInput,
    state: State<'_, AppState>,
) -> Result<AppointmentRecord, IpcError> {
    state
        .agenda
        .update_appointment(id, input)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn delete_agenda_appointment(id: i64, state: State<'_, AppState>) -> Result<(), IpcError> {
    state
        .agenda
        .delete_appointment(id)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_agenda_password_status(
    state: State<'_, AppState>,
) -> Result<AgendaPasswordStatus, IpcError> {
    state.agenda.password_status().await.map_err(IpcError::from)
}

#[tauri::command]
async fn set_agenda_password(
    password: String,
    recovery_email: String,
    state: State<'_, AppState>,
) -> Result<AgendaPasswordStatus, IpcError> {
    state
        .agenda
        .set_password(password, recovery_email)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn verify_agenda_password(
    password: String,
    state: State<'_, AppState>,
) -> Result<AgendaPasswordStatus, IpcError> {
    state
        .agenda
        .verify_password(password)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn change_agenda_password(
    current_password: String,
    new_password: String,
    recovery_email: String,
    state: State<'_, AppState>,
) -> Result<AgendaPasswordStatus, IpcError> {
    state
        .agenda
        .change_password(current_password, new_password, recovery_email)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn send_agenda_password_confirmation(state: State<'_, AppState>) -> Result<String, IpcError> {
    state
        .agenda
        .send_password_confirmation()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn send_agenda_password_recovery(state: State<'_, AppState>) -> Result<String, IpcError> {
    state
        .agenda
        .send_password_recovery()
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn get_agenda_smtp_config(state: State<'_, AppState>) -> Result<SmtpConfigView, IpcError> {
    state.agenda.smtp_config().await.map_err(IpcError::from)
}

#[tauri::command]
async fn save_agenda_smtp_config(
    input: SmtpConfigInput,
    state: State<'_, AppState>,
) -> Result<SmtpConfigView, IpcError> {
    state
        .agenda
        .save_smtp_config(input)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn remove_agenda_password(
    current_password: String,
    state: State<'_, AppState>,
) -> Result<AgendaPasswordStatus, IpcError> {
    state
        .agenda
        .remove_password(current_password)
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn lock_agenda(state: State<'_, AppState>) -> Result<(), IpcError> {
    state.agenda.lock();
    Ok(())
}

static LOG_GUARD: OnceLock<tracing_appender::non_blocking::WorkerGuard> = OnceLock::new();

fn initialize_tracing(log_dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    std::fs::create_dir_all(log_dir)?;
    let appender = tracing_appender::rolling::daily(log_dir, "new-siac-db-manager.log");
    let (writer, guard) = tracing_appender::non_blocking(appender);

    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .with_writer(writer)
        .try_init()
        .map_err(|error| std::io::Error::other(error.to_string()))?;

    let _ = LOG_GUARD.set(guard);
    Ok(())
}

fn runtime_metadata(app: &tauri::AppHandle) -> RuntimeMetadata {
    RuntimeMetadata {
        app_name: app
            .config()
            .product_name
            .clone()
            .unwrap_or_else(|| "NewSiacDbManager".to_owned()),
        app_version: app.package_info().version.to_string(),
        operating_system: match std::env::consts::OS {
            "windows" => "Windows",
            "macos" => "macOS",
            "linux" => "Linux",
            other => other,
        }
        .to_owned(),
        architecture: std::env::consts::ARCH.to_owned(),
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let log_dir = app.path().app_log_dir()?;
            initialize_tracing(&log_dir)?;

            // TASK-015/E2E: diretório de dados isolado opcional via variável de
            // ambiente. Nunca definido em produção (o runner E2E define
            // `NEW_SIAC_DATA_DIR` para um perfil temporário); sem a variável,
            // o comportamento é o padrão do Tauri (`app_local_data_dir`).
            let local_data_dir = match std::env::var_os("NEW_SIAC_DATA_DIR") {
                Some(value) if !value.is_empty() => std::path::PathBuf::from(value),
                _ => app.path().app_local_data_dir()?,
            };
            std::fs::create_dir_all(&local_data_dir)?;
            let database_path = local_data_dir.join("new-siac-db-manager.sqlite3");

            let repository = match tauri::async_runtime::block_on(
                SqliteDiagnosticsRepository::connect(&database_path),
            ) {
                Ok(repository) => repository,
                Err(error) => {
                    tracing::error!(?error, "Could not initialize the local SQLite database");
                    SqliteDiagnosticsRepository::unavailable()
                }
            };

            let database_health =
                tauri::async_runtime::block_on(repository.inspect()).unwrap_or(DatabaseHealth {
                    status: DatabaseStatus::Unavailable,
                    schema_version: 0,
                });

            let saved_connection_repository =
                SavedOracleConnectionRepository::new(repository.shared_pool());
            let oracle_repository = OracleProductRepository::new().with_audit_dir(log_dir.clone());
            let oracle_service = OracleService::new(oracle_repository.clone());
            let oracle_info_service = OracleInfoService::new(oracle_repository.clone());
            let saved_connection_service = SavedOracleConnectionsService::new(
                saved_connection_repository,
                WindowsDpapiProtector,
                oracle_service.clone(),
            );
            let backup_restore = BackupRestoreManager::new(log_dir.clone());
            let company_operations_service =
                CompanyOperationsService::new(oracle_repository.clone());
            let agenda_service = AgendaService::new(
                AgendaSqliteRepository::new(repository.shared_pool()),
                LettreAgendaMailer,
            )
            .with_audit_dir(log_dir.clone());
            app.manage(AppState {
                diagnostics: DiagnosticsService::new(repository, runtime_metadata(app.handle()))
                    .with_system_info_collector(SysinfoStationCollector),
                oracle: oracle_service,
                oracle_repository: oracle_repository.clone(),
                dba: DbaService::new(oracle_repository),
                oracle_info: oracle_info_service,
                saved_connections: saved_connection_service,
                backup_restore,
                company_operations: company_operations_service,
                agenda: agenda_service,
            });
            app.emit(
                "system:backend-ready",
                BackendReadyEvent::from(database_health),
            )?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            connect_oracle,
            disconnect_oracle,
            get_active_products,
            get_dba_users,
            create_oracle_user,
            drop_oracle_user,
            kill_oracle_session,
            get_oracle_instance_info,
            get_oracle_tablespace_summary,
            get_oracle_datafiles,
            get_oracle_parameters,
            list_saved_oracle_connections,
            save_oracle_connection,
            connect_saved_oracle_connection,
            delete_saved_oracle_connection,
            get_diagnostics,
            read_local_logs,
            get_companies,
            get_company_financial_movements,
            delete_company_financial_movements,
            alter_company_financial_movements,
            delete_company_financial_credits,
            analyze_movement_cleanup,
            clean_movement_tables,
            analyze_movement_selection,
            clean_movement_selection,
            add_movement_protected_tables,
            remove_movement_protected_tables,
            preview_company_cnpj_change,
            change_company_cnpj,
            validate_company_deletion,
            delete_company,
            preview_company_transfer,
            transfer_company_registrations,
            preview_database_objects,
            set_database_objects_enabled,
            get_backup_restore_capabilities,
            list_backup_restore_schemas,
            list_backup_restore_tables,
            list_backup_restore_directories,
            start_backup_restore_job,
            preview_backup_restore_command,
            get_backup_restore_job,
            list_backup_restore_jobs,
            cancel_backup_restore_job,
            dismiss_backup_restore_job,
            cancel_all_backup_restore_jobs,
            has_active_backup_restore_jobs,
            list_agenda_clients,
            save_agenda_client,
            delete_agenda_client,
            list_agenda_professionals,
            save_agenda_professional,
            delete_agenda_professional,
            list_agenda_appointments,
            create_agenda_appointment,
            update_agenda_appointment,
            delete_agenda_appointment,
            get_agenda_password_status,
            set_agenda_password,
            verify_agenda_password,
            change_agenda_password,
            remove_agenda_password,
            lock_agenda,
            send_agenda_password_recovery,
            send_agenda_password_confirmation,
            get_agenda_smtp_config,
            save_agenda_smtp_config
        ])
        // Detached job-log windows (issue #14) must not outlive the main
        // window: when the (confirmed) exit destroys `main`, close any
        // orphaned `job-log-*` windows instead of leaving them floating.
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) && window.label() == "main" {
                for (label, log_window) in window.app_handle().webview_windows() {
                    if label.starts_with("job-log-") {
                        let _ = log_window.close();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running NewSiacDbManager");
}

#[cfg(test)]
mod tests {
    use super::{
        DbaCommandFailureLog, IpcError, backup_restore_cancel_ipc_error,
        backup_restore_dismiss_ipc_error, backup_restore_start_ipc_error,
    };
    use crate::application::{
        dba::{DbaApplicationError, OracleUserCreationProgress},
        oracle::{OracleApplicationError, OracleDiagnostic},
        oracle_info::OracleInfoApplicationError,
        saved_oracle_connections::SavedOracleConnectionsError,
    };

    fn assert_oracle_diagnostic(error: IpcError, expected_code: &str) {
        let value = serde_json::to_value(error).unwrap();
        assert_eq!(value["code"], expected_code);
        assert_eq!(value["oracleError"]["code"], "ORA-00942");
        assert_eq!(
            value["oracleError"]["message"],
            "ORA-00942: table or view does not exist"
        );
    }

    fn diagnostic() -> OracleDiagnostic {
        OracleDiagnostic::new(
            Some("ORA-00942".to_owned()),
            "ORA-00942: table or view does not exist",
        )
    }

    #[test]
    fn movement_cleanup_busy_maps_to_clear_ipc_code() {
        let error = IpcError::from(OracleApplicationError::MovementCleanupBusy);
        let value = serde_json::to_value(error).unwrap();
        assert_eq!(value["code"], "ORACLE_MOVEMENT_CLEANUP_BUSY");
    }

    #[test]
    fn oracle_query_error_keeps_driver_diagnostic_in_ipc() {
        assert_oracle_diagnostic(
            IpcError::from(
                OracleInfoApplicationError::TablespaceQueryFailedWithDiagnostic(diagnostic()),
            ),
            "ORACLE_TABLESPACE_QUERY_FAILED",
        );
    }

    #[test]
    fn dba_mutation_error_keeps_driver_diagnostic_in_ipc() {
        assert_oracle_diagnostic(
            IpcError::from(DbaApplicationError::KillFailedWithDiagnostic(diagnostic())),
            "DBA_KILL_SESSION_FAILED",
        );
    }

    #[test]
    fn dba_command_failure_log_preserves_target_code_and_oracle_diagnostic() {
        let error = IpcError::from(DbaApplicationError::DropFailedWithDiagnostic(diagnostic()));
        let log = DbaCommandFailureLog::from_error("drop_oracle_user", "SIAC_DBMANAGER", &error);

        assert_eq!(log.command, "drop_oracle_user");
        assert_eq!(log.username, "SIAC_DBMANAGER");
        assert_eq!(log.code, "DBA_DROP_FAILED");
        assert_eq!(log.oracle_code, Some("ORA-00942"));
        assert_eq!(
            log.oracle_message,
            Some("ORA-00942: table or view does not exist")
        );
    }

    #[test]
    fn dba_command_failure_log_emits_the_oracle_diagnostic_as_json() {
        #[derive(Clone, Default)]
        struct CapturingWriter(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);

        impl std::io::Write for CapturingWriter {
            fn write(&mut self, buffer: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(buffer);
                Ok(buffer.len())
            }

            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for CapturingWriter {
            type Writer = CapturingWriter;

            fn make_writer(&'a self) -> Self::Writer {
                self.clone()
            }
        }

        let writer = CapturingWriter::default();
        let subscriber = tracing_subscriber::fmt()
            .json()
            .with_ansi(false)
            .with_writer(writer.clone())
            .finish();
        let error = IpcError::from(DbaApplicationError::KillFailedWithDiagnostic(diagnostic()));
        let log = DbaCommandFailureLog::from_error("kill_oracle_session", "EMILIOR", &error);

        tracing::subscriber::with_default(subscriber, || log.emit());

        let output = String::from_utf8(writer.0.lock().unwrap().clone()).unwrap();
        assert!(output.contains("\"command\":\"kill_oracle_session\""));
        assert!(output.contains("\"username\":\"EMILIOR\""));
        assert!(output.contains("\"code\":\"DBA_KILL_SESSION_FAILED\""));
        assert!(output.contains("\"oracle_code\":\"ORA-00942\""));
        assert!(output.contains("\"oracle_message\":\"ORA-00942: table or view does not exist\""));
    }

    #[test]
    fn create_user_ipc_error_preserves_oracle_diagnostic_and_partial_progress() {
        let progress = OracleUserCreationProgress {
            completed_steps: 2,
            total_steps: 4,
            current_step: Some(3),
            outcome_unknown: true,
            audit_failed: false,
        };
        let error = IpcError::from(DbaApplicationError::CreateUserFailed {
            diagnostic: Some(diagnostic()),
            progress,
        });

        let value = serde_json::to_value(error).unwrap();
        assert_eq!(value["code"], "DBA_CREATE_USER_FAILED");
        assert_eq!(value["oracleError"]["code"], "ORA-00942");
        assert_eq!(
            value["oracleError"]["message"],
            "ORA-00942: table or view does not exist"
        );
        assert_eq!(value["operationProgress"]["completedSteps"], 2);
        assert_eq!(value["operationProgress"]["totalSteps"], 4);
        assert_eq!(value["operationProgress"]["currentStep"], 3);
        assert_eq!(value["operationProgress"]["outcomeUnknown"], true);
    }

    #[test]
    fn saved_oracle_connection_error_keeps_driver_diagnostic_in_ipc() {
        assert_oracle_diagnostic(
            IpcError::from(
                SavedOracleConnectionsError::OracleConnectionFailedWithDiagnostic(diagnostic()),
            ),
            "SAVED_ORACLE_UNAVAILABLE",
        );
    }

    #[test]
    fn oracle_connect_error_keeps_driver_diagnostic_in_ipc() {
        assert_oracle_diagnostic(
            IpcError::from(OracleApplicationError::UnavailableWithDiagnostic(
                diagnostic(),
            )),
            "ORACLE_UNAVAILABLE",
        );
    }

    #[test]
    fn backup_restore_start_errors_map_to_specific_safe_codes() {
        assert_eq!(
            backup_restore_start_ipc_error(
                "the maximum number of active jobs has been reached".to_owned()
            )
            .code,
            "BACKUP_RESTORE_JOB_LIMIT"
        );
        assert_eq!(
            backup_restore_start_ipc_error(
                "Oracle utility is not available on this machine".to_owned()
            )
            .code,
            "BACKUP_RESTORE_TOOL_UNAVAILABLE"
        );
        assert_eq!(
            backup_restore_start_ipc_error("EXCLUDE is not supported in classic mode".to_owned())
                .code,
            "BACKUP_RESTORE_INVALID_REQUEST"
        );
        assert_eq!(
            backup_restore_start_ipc_error("local dump file already exists: backup.dmp".to_owned())
                .code,
            "BACKUP_RESTORE_DUMP_ALREADY_EXISTS"
        );
        assert_eq!(
            backup_restore_start_ipc_error("local dump file does not exist: backup.dmp".to_owned())
                .code,
            "BACKUP_RESTORE_DUMP_NOT_FOUND"
        );

        let conflict = backup_restore_start_ipc_error(format!(
            "{}backup-restore-3",
            crate::infrastructure::backup_restore::IMPORT_CONFLICT_ERROR_PREFIX
        ));
        assert_eq!(conflict.code, "BACKUP_RESTORE_IMPORT_CONFLICT");
        assert_eq!(conflict.detail.as_deref(), Some("backup-restore-3"));
    }

    #[test]
    fn backup_restore_cancel_errors_map_to_specific_safe_codes() {
        assert_eq!(
            backup_restore_cancel_ipc_error("job identifier was not found".to_owned()).code,
            "BACKUP_RESTORE_JOB_NOT_FOUND"
        );
        assert_eq!(
            backup_restore_cancel_ipc_error("job state transition is invalid".to_owned()).code,
            "BACKUP_RESTORE_INVALID_TRANSITION"
        );
        assert_eq!(
            backup_restore_cancel_ipc_error("something else".to_owned()).code,
            "BACKUP_RESTORE_CANCEL_FAILED"
        );
    }

    #[test]
    fn backup_restore_dismiss_errors_map_to_specific_safe_codes() {
        assert_eq!(
            backup_restore_dismiss_ipc_error("job identifier was not found".to_owned()).code,
            "BACKUP_RESTORE_JOB_NOT_FOUND"
        );
        assert_eq!(
            backup_restore_dismiss_ipc_error(
                "job is still active and cannot be dismissed".to_owned()
            )
            .code,
            "BACKUP_RESTORE_JOB_ACTIVE"
        );
        assert_eq!(
            backup_restore_dismiss_ipc_error("something else".to_owned()).code,
            "BACKUP_RESTORE_DISMISS_FAILED"
        );
    }
}
