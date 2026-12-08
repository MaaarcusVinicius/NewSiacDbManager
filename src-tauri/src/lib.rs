pub mod application;
pub mod domain;
pub mod infrastructure;

use std::path::Path;
use std::sync::OnceLock;

use application::dba::{
    CreateOracleUserRequest, CreateOracleUserResult, DbaApplicationError, DbaService, DbaUser,
    KillOracleSessionRequest, OracleUserCreationProgress,
};
use application::diagnostics::{
    ApplicationError, DiagnosticsRepository, DiagnosticsService, RuntimeMetadata,
};
use application::oracle::{
    ActiveProduct, CompanySummary, OracleApplicationError, OracleConnectionInfo, OracleCredentials,
    OracleDiagnostic, OracleService,
};
use application::oracle_info::{
    OracleDatafile, OracleInfoApplicationError, OracleInfoService, OracleInstanceInfo,
    OracleParameter, TablespaceSummary,
};
use application::saved_oracle_connections::{
    SaveOracleConnectionRequest, SavedOracleConnectionSummary, SavedOracleConnectionsError,
    SavedOracleConnectionsService,
};
use domain::diagnostics::{DatabaseHealth, DatabaseStatus, DiagnosticsReport};
use infrastructure::{
    oracle::OracleProductRepository, saved_oracle_connections::SavedOracleConnectionRepository,
    secret_protection::WindowsDpapiProtector, sqlite::SqliteDiagnosticsRepository,
};
use serde::Serialize;
use tauri::{Emitter, Manager, State};
use tracing_subscriber::EnvFilter;

struct AppState {
    diagnostics: DiagnosticsService<SqliteDiagnosticsRepository>,
    oracle: OracleService<OracleProductRepository>,
    dba: DbaService<OracleProductRepository>,
    oracle_info: OracleInfoService<OracleProductRepository>,
    saved_connections: SavedOracleConnectionsService<
        SavedOracleConnectionRepository,
        WindowsDpapiProtector,
        OracleService<OracleProductRepository>,
    >,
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
    oracle_error: Option<OracleDiagnostic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    operation_progress: Option<OracleUserCreationProgress>,
}

impl IpcError {
    fn new(code: &'static str) -> Self {
        Self {
            code,
            oracle_error: None,
            operation_progress: None,
        }
    }

    fn with_oracle_error(code: &'static str, oracle_error: OracleDiagnostic) -> Self {
        Self {
            code,
            oracle_error: Some(oracle_error),
            operation_progress: None,
        }
    }

    fn with_operation_progress(
        code: &'static str,
        operation_progress: OracleUserCreationProgress,
    ) -> Self {
        Self {
            code,
            oracle_error: None,
            operation_progress: Some(operation_progress),
        }
    }
}

impl From<ApplicationError> for IpcError {
    fn from(_: ApplicationError) -> Self {
        Self::new("DATABASE_UNAVAILABLE")
    }
}

impl From<OracleApplicationError> for IpcError {
    fn from(error: OracleApplicationError) -> Self {
        match error {
            OracleApplicationError::InvalidConnectionDetails => {
                Self::new("ORACLE_INVALID_CONNECTION")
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
                ipc_error.oracle_error = diagnostic;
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
    state
        .dba
        .drop_user(application::dba::DropOracleUserRequest {
            username,
            kill_sessions,
        })
        .await
        .map_err(IpcError::from)
}

#[tauri::command]
async fn kill_oracle_session(
    username: String,
    sid: u32,
    serial: u32,
    state: State<'_, AppState>,
) -> Result<(), IpcError> {
    state
        .dba
        .kill_session(KillOracleSessionRequest {
            username,
            sid,
            serial,
        })
        .await
        .map_err(IpcError::from)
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
        .setup(|app| {
            let log_dir = app.path().app_log_dir()?;
            initialize_tracing(&log_dir)?;

            let local_data_dir = app.path().app_local_data_dir()?;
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
            app.manage(AppState {
                diagnostics: DiagnosticsService::new(repository, runtime_metadata(app.handle())),
                oracle: oracle_service,
                dba: DbaService::new(oracle_repository),
                oracle_info: oracle_info_service,
                saved_connections: saved_connection_service,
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
            get_companies
        ])
        .run(tauri::generate_context!())
        .expect("error while running NewSiacDbManager");
}

#[cfg(test)]
mod tests {
    use super::IpcError;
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
}
