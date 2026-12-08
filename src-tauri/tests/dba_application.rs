use std::sync::{
    Arc, Mutex,
    atomic::{AtomicUsize, Ordering},
};

use new_siac_db_manager_lib::application::dba::{
    CreateOracleUserRequest, CreateOracleUserResult, DbaApplicationError, DbaRepository,
    DbaRepositoryError, DbaService, DbaSession, DbaUser, DropOracleUserRequest,
    KillOracleSessionRequest,
};

#[derive(Clone)]
struct FakeDbaRepository {
    users: Vec<DbaUser>,
    drop_result: Result<(), DbaRepositoryError>,
    drop_calls: Arc<AtomicUsize>,
    kill_session_result: Result<(), DbaRepositoryError>,
    kill_session_calls: Arc<AtomicUsize>,
    kill_session_requests: Arc<Mutex<Vec<KillOracleSessionRequest>>>,
}

impl DbaRepository for FakeDbaRepository {
    async fn list_users(&self) -> Result<Vec<DbaUser>, DbaRepositoryError> {
        Ok(self.users.clone())
    }

    async fn drop_user(&self, _request: DropOracleUserRequest) -> Result<(), DbaRepositoryError> {
        self.drop_calls.fetch_add(1, Ordering::SeqCst);
        self.drop_result.clone()
    }

    async fn create_user(
        &self,
        request: CreateOracleUserRequest,
    ) -> Result<CreateOracleUserResult, DbaRepositoryError> {
        Ok(CreateOracleUserResult {
            username: request.username,
            completed_steps: 5,
            total_steps: 5,
            audit_warning: false,
        })
    }

    async fn kill_session(
        &self,
        request: KillOracleSessionRequest,
    ) -> Result<(), DbaRepositoryError> {
        self.kill_session_calls.fetch_add(1, Ordering::SeqCst);
        self.kill_session_requests.lock().unwrap().push(request);
        self.kill_session_result.clone()
    }
}

type KillSessionRequestLog = Arc<Mutex<Vec<KillOracleSessionRequest>>>;
type DbaServiceFixture = (
    DbaService<FakeDbaRepository>,
    Arc<AtomicUsize>,
    Arc<AtomicUsize>,
    KillSessionRequestLog,
);

fn session(sid: u32) -> DbaSession {
    DbaSession {
        sid,
        serial: 1,
        username: Some("ADMIN".to_owned()),
        status: Some("ACTIVE".to_owned()),
        os_user: None,
        machine: None,
        terminal: None,
        program: None,
        module: None,
        logon_time: None,
    }
}

fn service(active_sessions: Vec<DbaSession>) -> DbaServiceFixture {
    let drop_calls = Arc::new(AtomicUsize::new(0));
    let kill_session_calls = Arc::new(AtomicUsize::new(0));
    let kill_session_requests = Arc::new(Mutex::new(Vec::new()));
    let repository = FakeDbaRepository {
        users: vec![DbaUser {
            username: "ADMIN".to_owned(),
            creation_date: Some("01/01/2026".to_owned()),
            last_login: Some("03/12/2026".to_owned()),
            days_without_login: Some("0".to_owned()),
            size_gb: Some("0.32".to_owned()),
            active_sessions,
        }],
        drop_result: Ok(()),
        drop_calls: Arc::clone(&drop_calls),
        kill_session_result: Ok(()),
        kill_session_calls: Arc::clone(&kill_session_calls),
        kill_session_requests: Arc::clone(&kill_session_requests),
    };

    (
        DbaService::new(repository),
        drop_calls,
        kill_session_calls,
        kill_session_requests,
    )
}

#[tokio::test]
async fn rejects_a_username_containing_sql_syntax_before_any_repository_call() {
    let (service, drop_calls, _, _) = service(Vec::new());

    let result = service
        .drop_user(DropOracleUserRequest {
            username: "ADMIN' OR 1=1 --".to_owned(),
            kill_sessions: false,
        })
        .await;

    assert!(matches!(result, Err(DbaApplicationError::InvalidUsername)));
    assert_eq!(drop_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn rejects_a_username_that_is_not_in_the_current_allowlist() {
    let (service, drop_calls, _, _) = service(Vec::new());

    let result = service
        .drop_user(DropOracleUserRequest {
            username: "SYSTEM".to_owned(),
            kill_sessions: false,
        })
        .await;

    assert!(matches!(result, Err(DbaApplicationError::InvalidUsername)));
    assert_eq!(drop_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn refuses_drop_when_the_target_has_active_sessions_and_kill_was_not_requested() {
    let (service, drop_calls, _, _) = service(vec![session(13)]);

    let result = service
        .drop_user(DropOracleUserRequest {
            username: "admin".to_owned(),
            kill_sessions: false,
        })
        .await;

    assert!(matches!(result, Err(DbaApplicationError::ActiveSessions)));
    assert_eq!(drop_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn delegates_kill_and_drop_for_a_validated_user_with_active_sessions() {
    let (service, drop_calls, _, _) = service(vec![session(13)]);

    let result = service
        .drop_user(DropOracleUserRequest {
            username: "admin".to_owned(),
            kill_sessions: true,
        })
        .await;

    assert!(result.is_ok());
    assert_eq!(drop_calls.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn validates_and_delegates_the_selected_session_for_kill() {
    let (service, _, kill_calls, kill_requests) = service(Vec::new());

    let result = service
        .kill_session(KillOracleSessionRequest {
            username: " emilior ".to_owned(),
            sid: 13,
            serial: 5039,
        })
        .await;

    assert!(result.is_ok());
    assert_eq!(kill_calls.load(Ordering::SeqCst), 1);
    assert_eq!(
        kill_requests.lock().unwrap().as_slice(),
        &[KillOracleSessionRequest {
            username: "EMILIOR".to_owned(),
            sid: 13,
            serial: 5039,
        }]
    );
}

#[tokio::test]
async fn rejects_sql_syntax_in_session_username_before_kill_repository_call() {
    let (service, _, kill_calls, _) = service(Vec::new());

    let result = service
        .kill_session(KillOracleSessionRequest {
            username: "ADMIN' OR 1=1 --".to_owned(),
            sid: 13,
            serial: 5039,
        })
        .await;

    assert!(matches!(result, Err(DbaApplicationError::InvalidUsername)));
    assert_eq!(kill_calls.load(Ordering::SeqCst), 0);
}
