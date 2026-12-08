use std::future::Future;

use serde::Serialize;
use thiserror::Error;

use crate::application::oracle::OracleDiagnostic;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbaSession {
    pub sid: u32,
    pub serial: u32,
    pub username: Option<String>,
    pub status: Option<String>,
    pub os_user: Option<String>,
    pub machine: Option<String>,
    pub terminal: Option<String>,
    pub program: Option<String>,
    pub module: Option<String>,
    pub logon_time: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbaUser {
    pub username: String,
    pub creation_date: Option<String>,
    pub last_login: Option<String>,
    pub days_without_login: Option<String>,
    pub size_gb: Option<String>,
    pub active_sessions: Vec<DbaSession>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CreateOracleUserRequest {
    pub username: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOracleUserResult {
    pub username: String,
    pub completed_steps: u32,
    pub total_steps: u32,
    pub audit_warning: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleUserCreationProgress {
    pub completed_steps: u32,
    pub total_steps: u32,
    pub current_step: Option<u32>,
    pub outcome_unknown: bool,
    pub audit_failed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DropOracleUserRequest {
    pub username: String,
    pub kill_sessions: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KillOracleSessionRequest {
    pub username: String,
    pub sid: u32,
    pub serial: u32,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum DbaRepositoryError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle DBA query failed")]
    QueryFailed,
    #[error("Oracle DBA query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle user is invalid")]
    InvalidUsername,
    #[error("Oracle user has active sessions")]
    ActiveSessions,
    #[error("the current Oracle session cannot be terminated")]
    CannotKillCurrentSession,
    #[error("the selected Oracle session is no longer active")]
    SessionNotFound,
    #[error("Oracle user drop failed")]
    DropFailed,
    #[error("Oracle user drop failed")]
    DropFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle user creation failed")]
    CreateUserFailed {
        diagnostic: Option<OracleDiagnostic>,
        progress: OracleUserCreationProgress,
    },
    #[error("Oracle user already exists")]
    UserAlreadyExists,
    #[error("Oracle user creation template is invalid")]
    CreateUserTemplateInvalid,
    #[error("Oracle session termination failed")]
    KillFailed,
    #[error("Oracle session termination failed")]
    KillFailedWithDiagnostic(OracleDiagnostic),
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum DbaApplicationError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle DBA query failed")]
    QueryFailed,
    #[error("Oracle DBA query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle user is invalid")]
    InvalidUsername,
    #[error("Oracle user has active sessions")]
    ActiveSessions,
    #[error("the current Oracle session cannot be terminated")]
    CannotKillCurrentSession,
    #[error("the selected Oracle session is no longer active")]
    SessionNotFound,
    #[error("Oracle user drop failed")]
    DropFailed,
    #[error("Oracle user drop failed")]
    DropFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle user creation failed")]
    CreateUserFailed {
        diagnostic: Option<OracleDiagnostic>,
        progress: OracleUserCreationProgress,
    },
    #[error("Oracle user already exists")]
    UserAlreadyExists,
    #[error("Oracle user creation template is invalid")]
    CreateUserTemplateInvalid,
    #[error("Oracle session termination failed")]
    KillFailed,
    #[error("Oracle session termination failed")]
    KillFailedWithDiagnostic(OracleDiagnostic),
}

pub trait DbaRepository: Send + Sync {
    fn list_users(
        &self,
    ) -> impl Future<Output = Result<Vec<DbaUser>, DbaRepositoryError>> + Send + '_;

    fn drop_user(
        &self,
        request: DropOracleUserRequest,
    ) -> impl Future<Output = Result<(), DbaRepositoryError>> + Send + '_;

    fn create_user(
        &self,
        request: CreateOracleUserRequest,
    ) -> impl Future<Output = Result<CreateOracleUserResult, DbaRepositoryError>> + Send + '_;

    fn kill_session(
        &self,
        request: KillOracleSessionRequest,
    ) -> impl Future<Output = Result<(), DbaRepositoryError>> + Send + '_;
}

pub struct DbaService<R> {
    repository: R,
}

impl<R> DbaService<R>
where
    R: DbaRepository,
{
    pub fn new(repository: R) -> Self {
        Self { repository }
    }

    pub async fn list_users(&self) -> Result<Vec<DbaUser>, DbaApplicationError> {
        self.repository
            .list_users()
            .await
            .map_err(map_repository_error)
    }

    pub async fn drop_user(
        &self,
        request: DropOracleUserRequest,
    ) -> Result<(), DbaApplicationError> {
        let username =
            normalize_username(&request.username).ok_or(DbaApplicationError::InvalidUsername)?;
        let users = self
            .repository
            .list_users()
            .await
            .map_err(map_repository_error)?;
        let target = users
            .iter()
            .find(|user| user.username.eq_ignore_ascii_case(&username))
            .ok_or(DbaApplicationError::InvalidUsername)?;

        if !target.active_sessions.is_empty() && !request.kill_sessions {
            return Err(DbaApplicationError::ActiveSessions);
        }

        self.repository
            .drop_user(DropOracleUserRequest {
                username,
                kill_sessions: request.kill_sessions,
            })
            .await
            .map_err(map_repository_error)
    }

    pub async fn create_user(
        &self,
        request: CreateOracleUserRequest,
    ) -> Result<CreateOracleUserResult, DbaApplicationError> {
        let username =
            normalize_username(&request.username).ok_or(DbaApplicationError::InvalidUsername)?;

        self.repository
            .create_user(CreateOracleUserRequest { username })
            .await
            .map_err(map_repository_error)
    }

    pub async fn kill_session(
        &self,
        request: KillOracleSessionRequest,
    ) -> Result<(), DbaApplicationError> {
        let username =
            normalize_username(&request.username).ok_or(DbaApplicationError::InvalidUsername)?;

        self.repository
            .kill_session(KillOracleSessionRequest {
                username,
                sid: request.sid,
                serial: request.serial,
            })
            .await
            .map_err(map_repository_error)
    }
}

pub fn normalize_username(username: &str) -> Option<String> {
    let trimmed = username.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return None;
    }

    let mut characters = trimmed.chars();
    if !characters.next()?.is_ascii_alphabetic() {
        return None;
    }
    if !characters
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '$' | '#'))
    {
        return None;
    }

    Some(trimmed.to_ascii_uppercase())
}

fn map_repository_error(error: DbaRepositoryError) -> DbaApplicationError {
    match error {
        DbaRepositoryError::NotConnected => DbaApplicationError::NotConnected,
        DbaRepositoryError::QueryFailed => DbaApplicationError::QueryFailed,
        DbaRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            DbaApplicationError::QueryFailedWithDiagnostic(diagnostic)
        }
        DbaRepositoryError::InvalidUsername => DbaApplicationError::InvalidUsername,
        DbaRepositoryError::ActiveSessions => DbaApplicationError::ActiveSessions,
        DbaRepositoryError::CannotKillCurrentSession => {
            DbaApplicationError::CannotKillCurrentSession
        }
        DbaRepositoryError::SessionNotFound => DbaApplicationError::SessionNotFound,
        DbaRepositoryError::DropFailed => DbaApplicationError::DropFailed,
        DbaRepositoryError::DropFailedWithDiagnostic(diagnostic) => {
            DbaApplicationError::DropFailedWithDiagnostic(diagnostic)
        }
        DbaRepositoryError::CreateUserFailed {
            diagnostic,
            progress,
        } => DbaApplicationError::CreateUserFailed {
            diagnostic,
            progress,
        },
        DbaRepositoryError::UserAlreadyExists => DbaApplicationError::UserAlreadyExists,
        DbaRepositoryError::CreateUserTemplateInvalid => {
            DbaApplicationError::CreateUserTemplateInvalid
        }
        DbaRepositoryError::KillFailed => DbaApplicationError::KillFailed,
        DbaRepositoryError::KillFailedWithDiagnostic(diagnostic) => {
            DbaApplicationError::KillFailedWithDiagnostic(diagnostic)
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        future::{Future, ready},
        sync::{Arc, Mutex},
    };

    use super::{
        CreateOracleUserRequest, CreateOracleUserResult, DbaApplicationError, DbaRepository,
        DbaRepositoryError, DbaService, DbaUser, DropOracleUserRequest, KillOracleSessionRequest,
        map_repository_error,
    };
    use crate::application::oracle::OracleDiagnostic;

    #[derive(Clone, Default)]
    struct RecordingDbaRepository {
        created_username: Arc<Mutex<Option<String>>>,
    }

    impl DbaRepository for RecordingDbaRepository {
        fn list_users(
            &self,
        ) -> impl Future<Output = Result<Vec<DbaUser>, DbaRepositoryError>> + Send + '_ {
            ready(Ok(Vec::new()))
        }

        fn drop_user(
            &self,
            _request: DropOracleUserRequest,
        ) -> impl Future<Output = Result<(), DbaRepositoryError>> + Send + '_ {
            ready(Ok(()))
        }

        fn kill_session(
            &self,
            _request: KillOracleSessionRequest,
        ) -> impl Future<Output = Result<(), DbaRepositoryError>> + Send + '_ {
            ready(Ok(()))
        }

        fn create_user(
            &self,
            request: CreateOracleUserRequest,
        ) -> impl Future<Output = Result<CreateOracleUserResult, DbaRepositoryError>> + Send + '_
        {
            *self.created_username.lock().unwrap() = Some(request.username.clone());
            ready(Ok(CreateOracleUserResult {
                username: request.username,
                completed_steps: 5,
                total_steps: 5,
                audit_warning: false,
            }))
        }
    }

    #[tokio::test]
    async fn create_user_normalizes_the_username_before_calling_the_repository() {
        let repository = RecordingDbaRepository::default();
        let service = DbaService::new(repository.clone());

        let result = service
            .create_user(CreateOracleUserRequest {
                username: " new_user ".to_owned(),
            })
            .await
            .unwrap();

        assert_eq!(result.username, "NEW_USER");
        assert_eq!(
            repository.created_username.lock().unwrap().as_deref(),
            Some("NEW_USER")
        );
    }

    #[tokio::test]
    async fn create_user_rejects_sql_fragments_before_calling_the_repository() {
        let repository = RecordingDbaRepository::default();
        let service = DbaService::new(repository.clone());

        let result = service
            .create_user(CreateOracleUserRequest {
                username: "NEW_USER; DROP USER ADMIN".to_owned(),
            })
            .await;

        assert_eq!(result, Err(DbaApplicationError::InvalidUsername));
        assert_eq!(repository.created_username.lock().unwrap().as_ref(), None);
    }

    #[test]
    fn dba_mutation_error_mapping_preserves_the_oracle_diagnostic() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-01031".to_owned()),
            "ORA-01031: insufficient privileges",
        );

        assert_eq!(
            map_repository_error(DbaRepositoryError::KillFailedWithDiagnostic(
                diagnostic.clone(),
            )),
            DbaApplicationError::KillFailedWithDiagnostic(diagnostic)
        );
    }

    #[test]
    fn create_user_error_mapping_preserves_oracle_diagnostic_and_progress() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-01031".to_owned()),
            "ORA-01031: insufficient privileges",
        );
        let progress = super::OracleUserCreationProgress {
            completed_steps: 2,
            total_steps: 5,
            current_step: Some(3),
            outcome_unknown: true,
            audit_failed: false,
        };

        assert_eq!(
            map_repository_error(DbaRepositoryError::CreateUserFailed {
                diagnostic: Some(diagnostic.clone()),
                progress: progress.clone(),
            }),
            DbaApplicationError::CreateUserFailed {
                diagnostic: Some(diagnostic),
                progress,
            }
        );
    }
}
