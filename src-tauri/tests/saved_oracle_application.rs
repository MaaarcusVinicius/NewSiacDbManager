use std::{
    collections::HashMap,
    future::Future,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

use new_siac_db_manager_lib::{
    application::oracle::{OracleApplicationError, OracleConnectionInfo, OracleCredentials},
    application::saved_oracle_connections::{
        CredentialProtectionError, NewSavedOracleConnection, SaveOracleConnectionRequest,
        SavedCredentialProtector, SavedOracleConnectionRepositoryError, SavedOracleConnectionStore,
        SavedOracleConnectionSummary, SavedOracleConnectionsError, SavedOracleConnectionsService,
        SavedOracleConnector, SavedOracleCredentialRecord,
    },
};
use zeroize::Zeroizing;

#[derive(Clone, Default)]
struct MemoryStore {
    records: Arc<Mutex<HashMap<i64, SavedOracleCredentialRecord>>>,
    next_id: Arc<AtomicUsize>,
}

impl SavedOracleConnectionStore for MemoryStore {
    fn list(
        &self,
    ) -> impl Future<
        Output = Result<Vec<SavedOracleConnectionSummary>, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_ {
        let records = Arc::clone(&self.records);
        async move {
            let records = records.lock().expect("memory store lock");
            Ok(records
                .values()
                .map(|record| SavedOracleConnectionSummary {
                    id: record.id,
                    username: record.username.clone(),
                    server_ip: record.server_ip.clone(),
                    updated_at: "2026-12-04 10:00:00".to_owned(),
                })
                .collect())
        }
    }

    fn save(
        &self,
        record: NewSavedOracleConnection,
    ) -> impl Future<
        Output = Result<SavedOracleConnectionSummary, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_ {
        let records = Arc::clone(&self.records);
        let next_id = Arc::clone(&self.next_id);
        async move {
            let mut records = records.lock().expect("memory store lock");
            let existing_id = records
                .values()
                .find(|current| {
                    current.username == record.username && current.server_ip == record.server_ip
                })
                .map(|current| current.id);
            let id =
                existing_id.unwrap_or_else(|| next_id.fetch_add(1, Ordering::SeqCst) as i64 + 1);
            let summary = SavedOracleConnectionSummary {
                id,
                username: record.username.clone(),
                server_ip: record.server_ip.clone(),
                updated_at: "2026-12-04 10:00:00".to_owned(),
            };
            records.insert(
                id,
                SavedOracleCredentialRecord {
                    id,
                    username: record.username,
                    server_ip: record.server_ip,
                    protected_password: record.protected_password,
                    protection_version: record.protection_version,
                },
            );
            Ok(summary)
        }
    }

    fn get(
        &self,
        id: i64,
    ) -> impl Future<
        Output = Result<SavedOracleCredentialRecord, SavedOracleConnectionRepositoryError>,
    > + Send
    + '_ {
        let records = Arc::clone(&self.records);
        async move {
            records
                .lock()
                .expect("memory store lock")
                .get(&id)
                .cloned()
                .ok_or(SavedOracleConnectionRepositoryError::NotFound)
        }
    }

    fn delete(
        &self,
        id: i64,
    ) -> impl Future<Output = Result<bool, SavedOracleConnectionRepositoryError>> + Send + '_ {
        let records = Arc::clone(&self.records);
        async move {
            Ok(records
                .lock()
                .expect("memory store lock")
                .remove(&id)
                .is_some())
        }
    }
}

#[derive(Clone, Default)]
struct PrefixProtector {
    protect_calls: Arc<AtomicUsize>,
    unprotect_calls: Arc<AtomicUsize>,
    fail_unprotect: bool,
}

impl SavedCredentialProtector for PrefixProtector {
    fn protect(&self, plaintext: &[u8]) -> Result<Vec<u8>, CredentialProtectionError> {
        self.protect_calls.fetch_add(1, Ordering::SeqCst);
        let mut protected = vec![0xA5];
        protected.extend_from_slice(plaintext);
        Ok(protected)
    }

    fn unprotect(
        &self,
        ciphertext: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, CredentialProtectionError> {
        self.unprotect_calls.fetch_add(1, Ordering::SeqCst);
        if self.fail_unprotect || ciphertext.first() != Some(&0xA5) {
            return Err(CredentialProtectionError::CannotUnprotect);
        }
        Ok(Zeroizing::new(ciphertext[1..].to_vec()))
    }
}

#[derive(Clone, Default)]
struct CaptureConnector {
    credentials: Arc<Mutex<Option<(String, String, String)>>>,
    connect_calls: Arc<AtomicUsize>,
}

impl SavedOracleConnector for CaptureConnector {
    async fn connect_saved(
        &self,
        credentials: OracleCredentials,
    ) -> Result<OracleConnectionInfo, OracleApplicationError> {
        let (username, password, server_ip) = credentials.into_parts();
        let session_username = username.clone();
        let session_server_ip = server_ip.clone();
        *self.credentials.lock().expect("connector lock") =
            Some((username, password.to_string(), server_ip));
        self.connect_calls.fetch_add(1, Ordering::SeqCst);
        Ok(OracleConnectionInfo {
            username: session_username,
            schema: "ADMIN".to_owned(),
            server_ip: session_server_ip,
            port: 1521,
            service: "ORCL".to_owned(),
            generation: 1,
            server_version: "19.3.0.0.0".to_owned(),
        })
    }
}

#[tokio::test]
async fn saving_encrypts_the_password_and_returns_only_a_summary() {
    let store = MemoryStore::default();
    let protector = PrefixProtector::default();
    let connector = CaptureConnector::default();
    let service =
        SavedOracleConnectionsService::new(store.clone(), protector.clone(), connector.clone());

    let summary = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "temporary-secret".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
        })
        .await
        .expect("valid connection is saved");

    let json = serde_json::to_value(summary).expect("summary is serializable");
    assert!(json.get("protectedPassword").is_none());
    assert!(json.get("password").is_none());
    assert_eq!(protector.protect_calls.load(Ordering::SeqCst), 1);
    assert_eq!(connector.connect_calls.load(Ordering::SeqCst), 0);

    let record = store.get(1).await.expect("credential is stored");
    assert_ne!(record.protected_password, b"temporary-secret");
}

#[tokio::test]
async fn rejects_an_invalid_server_ip_before_encrypting_or_persisting() {
    let store = MemoryStore::default();
    let protector = PrefixProtector::default();
    let service = SavedOracleConnectionsService::new(
        store.clone(),
        protector.clone(),
        CaptureConnector::default(),
    );

    let result = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "temporary-secret".to_owned(),
            server_ip: "999.999.999.999".to_owned(),
        })
        .await;

    assert!(matches!(
        result,
        Err(SavedOracleConnectionsError::InvalidConnectionDetails)
    ));
    assert_eq!(protector.protect_calls.load(Ordering::SeqCst), 0);
    assert!(
        store
            .list()
            .await
            .expect("saved entries can be listed")
            .is_empty()
    );
}

#[tokio::test]
async fn saving_same_username_and_ip_updates_the_existing_entry() {
    let store = MemoryStore::default();
    let protector = PrefixProtector::default();
    let service =
        SavedOracleConnectionsService::new(store.clone(), protector, CaptureConnector::default());

    let first = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "first-secret".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
        })
        .await
        .expect("first credential is saved");
    let updated = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "second-secret".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
        })
        .await
        .expect("same key updates the credential");

    assert_eq!(first.id, updated.id);
    assert_eq!(service.list().await.expect("list works").len(), 1);
    assert_eq!(
        store.get(updated.id).await.unwrap().protected_password,
        [
            0xA5, b's', b'e', b'c', b'o', b'n', b'd', b'-', b's', b'e', b'c', b'r', b'e', b't'
        ]
    );
}

#[tokio::test]
async fn connecting_a_saved_entry_decrypts_only_inside_the_backend() {
    let store = MemoryStore::default();
    let protector = PrefixProtector::default();
    let connector = CaptureConnector::default();
    let service =
        SavedOracleConnectionsService::new(store.clone(), protector.clone(), connector.clone());
    let saved = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "temporary-secret".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
        })
        .await
        .expect("valid connection is saved");

    let response = service
        .connect_saved(saved.id)
        .await
        .expect("saved credentials connect");
    let (username, password, server_ip) = connector
        .credentials
        .lock()
        .expect("connector lock")
        .clone()
        .expect("backend connector received credentials");

    assert_eq!(response.schema, "ADMIN");
    assert_eq!(response.server_version, "19.3.0.0.0");
    assert_eq!(response.username, "ADMIN");
    assert_eq!(response.server_ip, "192.0.2.10");
    assert_eq!(response.port, 1521);
    assert_eq!(response.service, "ORCL");
    assert_eq!(response.generation, 1);
    assert_eq!(username, "ADMIN");
    assert_eq!(password, "temporary-secret");
    assert_eq!(server_ip, "192.0.2.10");
    assert_eq!(protector.unprotect_calls.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn dpapi_failure_does_not_call_oracle_and_saved_entry_remains_removable() {
    let store = MemoryStore::default();
    let protector = PrefixProtector {
        fail_unprotect: true,
        ..PrefixProtector::default()
    };
    let connector = CaptureConnector::default();
    let service = SavedOracleConnectionsService::new(store.clone(), protector, connector.clone());
    let saved = service
        .save(SaveOracleConnectionRequest {
            username: "ADMIN".to_owned(),
            password: "temporary-secret".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
        })
        .await
        .expect("encrypted entry is saved");

    let result = service.connect_saved(saved.id).await;

    assert!(matches!(
        result,
        Err(SavedOracleConnectionsError::CredentialCannotBeDecrypted)
    ));
    assert_eq!(connector.connect_calls.load(Ordering::SeqCst), 0);
    assert_eq!(service.list().await.expect("entry remains listed").len(), 1);
    assert!(
        service.delete(saved.id).await.is_ok(),
        "unreadable entry can still be removed"
    );
}
