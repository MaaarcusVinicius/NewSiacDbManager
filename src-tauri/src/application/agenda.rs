//! Casos de uso do módulo Agenda (decisões em `NewAgenda/decisions.md`):
//! clientes, profissionais, compromissos livres (profissionais e pessoais)
//! e a senha única do módulo. Sem login de usuário (D2).

use std::future::Future;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use argon2::password_hash::SaltString;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::domain::agenda::{AppointmentKind, normalize_datetime};

pub const MIN_PASSWORD_LENGTH: usize = 4;

#[derive(Clone, Debug, Error)]
pub enum AgendaRepositoryError {
    #[error("database unavailable")]
    Unavailable,
    #[error("database query failed: {0}")]
    Failed(String),
}

#[derive(Clone, Debug, Error)]
pub enum AgendaApplicationError {
    #[error("database unavailable")]
    Unavailable,
    #[error("database query failed")]
    Failed(String),
    #[error("validation failed: {0}")]
    Validation(String),
    #[error("record not found")]
    NotFound,
    #[error("appointment conflict: {0}")]
    Conflict(String),
    #[error("agenda module is locked")]
    Locked,
    #[error("invalid agenda password")]
    InvalidPassword,
    #[error("agenda password is already defined")]
    PasswordAlreadyDefined,
    #[error("agenda password is not defined")]
    PasswordNotDefined,
    #[error("could not write agenda audit log")]
    AuditFailed,
}

type Result<T> = std::result::Result<T, AgendaApplicationError>;

trait RepoResult<T> {
    fn into_app(self) -> Result<T>;
}

impl<T> RepoResult<T> for std::result::Result<T, AgendaRepositoryError> {
    fn into_app(self) -> Result<T> {
        self.map_err(|error| match error {
            AgendaRepositoryError::Unavailable => AgendaApplicationError::Unavailable,
            AgendaRepositoryError::Failed(detail) => AgendaApplicationError::Failed(detail),
        })
    }
}

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientRecord {
    pub id: i64,
    pub name: String,
    pub birth_date: Option<String>,
    pub cpf: Option<String>,
    pub rg: Option<String>,
    pub cep: Option<String>,
    pub address: Option<String>,
    pub number: Option<String>,
    pub complement: Option<String>,
    pub district: Option<String>,
    pub city: Option<String>,
    pub uf: Option<String>,
    pub phone: Option<String>,
    pub phone2: Option<String>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInput {
    pub id: Option<i64>,
    pub name: String,
    pub birth_date: Option<String>,
    pub cpf: Option<String>,
    pub rg: Option<String>,
    pub cep: Option<String>,
    pub address: Option<String>,
    pub number: Option<String>,
    pub complement: Option<String>,
    pub district: Option<String>,
    pub city: Option<String>,
    pub uf: Option<String>,
    pub phone: Option<String>,
    pub phone2: Option<String>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalRecord {
    pub id: i64,
    pub name: String,
    pub specialty: Option<String>,
    pub contact: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalInput {
    pub id: Option<i64>,
    pub name: String,
    pub specialty: Option<String>,
    pub contact: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentRecord {
    pub id: i64,
    pub kind: String,
    pub title: Option<String>,
    pub client_id: Option<i64>,
    pub client_name: Option<String>,
    pub professional_id: Option<i64>,
    pub professional_name: Option<String>,
    pub starts_at: String,
    pub ends_at: String,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentInput {
    pub kind: String,
    pub title: Option<String>,
    pub client_id: Option<i64>,
    pub professional_id: Option<i64>,
    pub starts_at: String,
    pub ends_at: String,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentFilter {
    pub from: Option<String>,
    pub to: Option<String>,
    pub kind: Option<String>,
    pub professional_id: Option<i64>,
    pub client_id: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgendaPasswordStatus {
    pub defined: bool,
    pub unlocked: bool,
}

// ---------------------------------------------------------------------------
// Port (repository)
// ---------------------------------------------------------------------------

pub trait AgendaRepository: Send + Sync {
    fn list_clients(
        &self,
        search: String,
    ) -> impl Future<Output = std::result::Result<Vec<ClientRecord>, AgendaRepositoryError>> + Send + '_;
    fn insert_client(
        &self,
        input: ClientInput,
    ) -> impl Future<Output = std::result::Result<ClientRecord, AgendaRepositoryError>> + Send + '_;
    fn update_client(
        &self,
        input: ClientInput,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn delete_client(
        &self,
        id: i64,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn list_professionals(
        &self,
    ) -> impl Future<Output = std::result::Result<Vec<ProfessionalRecord>, AgendaRepositoryError>>
    + Send
    + '_;
    fn insert_professional(
        &self,
        input: ProfessionalInput,
    ) -> impl Future<Output = std::result::Result<ProfessionalRecord, AgendaRepositoryError>> + Send + '_;
    fn update_professional(
        &self,
        input: ProfessionalInput,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn delete_professional(
        &self,
        id: i64,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn list_appointments(
        &self,
        filter: AppointmentFilter,
    ) -> impl Future<Output = std::result::Result<Vec<AppointmentRecord>, AgendaRepositoryError>>
    + Send
    + '_;
    fn insert_appointment(
        &self,
        input: AppointmentInput,
    ) -> impl Future<Output = std::result::Result<AppointmentRecord, AgendaRepositoryError>> + Send + '_;
    fn delete_appointment(
        &self,
        id: i64,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn count_overlapping_appointments(
        &self,
        professional_id: i64,
        starts_at: String,
        ends_at: String,
    ) -> impl Future<Output = std::result::Result<i64, AgendaRepositoryError>> + Send + '_;
    fn password_hash(
        &self,
    ) -> impl Future<Output = std::result::Result<Option<String>, AgendaRepositoryError>> + Send + '_;
    fn set_password_hash(
        &self,
        hash: String,
    ) -> impl Future<Output = std::result::Result<(), AgendaRepositoryError>> + Send + '_;
    fn clear_password_hash(
        &self,
    ) -> impl Future<Output = std::result::Result<(), AgendaRepositoryError>> + Send + '_;
}

// ---------------------------------------------------------------------------
// Senha do módulo (hash argon2 — nunca texto claro, nunca volta ao React)
// ---------------------------------------------------------------------------

fn hash_agenda_password(password: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|_| AgendaApplicationError::Failed("password hashing failed".to_owned()))
}

fn verify_agenda_password(password: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

fn only_digits(value: &str) -> String {
    value.chars().filter(|ch| ch.is_ascii_digit()).collect()
}

fn optional_trimmed(value: &Option<String>) -> Option<String> {
    value
        .as_ref()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

pub struct AgendaService<R> {
    repository: R,
    unlocked: Arc<AtomicBool>,
    audit_dir: Option<PathBuf>,
}

impl<R> AgendaService<R>
where
    R: AgendaRepository,
{
    pub fn new(repository: R) -> Self {
        Self {
            repository,
            unlocked: Arc::new(AtomicBool::new(false)),
            audit_dir: None,
        }
    }

    pub fn with_audit_dir(mut self, audit_dir: PathBuf) -> Self {
        self.audit_dir = Some(audit_dir);
        self
    }

    async fn require_unlocked(&self) -> Result<()> {
        let defined = self.repository.password_hash().await.into_app()?.is_some();
        if defined && !self.unlocked.load(Ordering::SeqCst) {
            return Err(AgendaApplicationError::Locked);
        }
        Ok(())
    }

    fn append_audit(&self, action: &str, target_id: i64) -> Result<()> {
        let Some(dir) = &self.audit_dir else {
            return Ok(());
        };
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let line = format!(
            "{{\"timestampUnix\":{timestamp},\"action\":\"{action}\",\"targetId\":{target_id}}}\n"
        );
        let path = dir.join("agenda-audit.jsonl");
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|_| AgendaApplicationError::AuditFailed)?;
        file.write_all(line.as_bytes())
            .map_err(|_| AgendaApplicationError::AuditFailed)
    }

    fn audit_delete(&self, action: &str, id: i64) -> Result<()> {
        self.append_audit(action, id)
    }

    // -- Clientes -----------------------------------------------------------

    pub async fn list_clients(&self, search: Option<String>) -> Result<Vec<ClientRecord>> {
        self.require_unlocked().await?;
        self.repository
            .list_clients(search.unwrap_or_default())
            .await
            .into_app()
    }

    pub async fn save_client(&self, mut input: ClientInput) -> Result<ClientRecord> {
        self.require_unlocked().await?;
        let name = input.name.trim().to_owned();
        if name.is_empty() {
            return Err(AgendaApplicationError::Validation(
                "Informe o nome do cliente.".to_owned(),
            ));
        }
        input.name = name;
        match input.id {
            Some(id) if id > 0 => {
                if self
                    .repository
                    .update_client(input.clone())
                    .await
                    .into_app()?
                {
                    let saved = self
                        .repository
                        .list_clients(String::new())
                        .await
                        .into_app()?
                        .into_iter()
                        .find(|c| c.id == id);
                    saved.ok_or(AgendaApplicationError::NotFound)
                } else {
                    Err(AgendaApplicationError::NotFound)
                }
            }
            _ => self.repository.insert_client(input).await.into_app(),
        }
    }

    pub async fn delete_client(&self, id: i64) -> Result<()> {
        self.require_unlocked().await?;
        self.audit_delete("delete_client", id)?;
        if self.repository.delete_client(id).await.into_app()? {
            Ok(())
        } else {
            Err(AgendaApplicationError::NotFound)
        }
    }

    // -- Profissionais ------------------------------------------------------

    pub async fn list_professionals(&self) -> Result<Vec<ProfessionalRecord>> {
        self.require_unlocked().await?;
        self.repository.list_professionals().await.into_app()
    }

    pub async fn save_professional(
        &self,
        mut input: ProfessionalInput,
    ) -> Result<ProfessionalRecord> {
        self.require_unlocked().await?;
        let name = input.name.trim().to_uppercase();
        if name.is_empty() {
            return Err(AgendaApplicationError::Validation(
                "Informe o nome do profissional.".to_owned(),
            ));
        }
        input.name = name;
        input.specialty = optional_trimmed(&input.specialty).map(|v| v.to_uppercase());
        input.contact = optional_trimmed(&input.contact).map(|v| {
            let digits = only_digits(&v);
            if digits.is_empty() { v } else { digits }
        });
        match input.id {
            Some(id) if id > 0 => {
                if self
                    .repository
                    .update_professional(input.clone())
                    .await
                    .into_app()?
                {
                    let saved = self
                        .repository
                        .list_professionals()
                        .await
                        .into_app()?
                        .into_iter()
                        .find(|p| p.id == id);
                    saved.ok_or(AgendaApplicationError::NotFound)
                } else {
                    Err(AgendaApplicationError::NotFound)
                }
            }
            _ => self.repository.insert_professional(input).await.into_app(),
        }
    }

    pub async fn delete_professional(&self, id: i64) -> Result<()> {
        self.require_unlocked().await?;
        self.audit_delete("delete_professional", id)?;
        if self.repository.delete_professional(id).await.into_app()? {
            Ok(())
        } else {
            Err(AgendaApplicationError::NotFound)
        }
    }

    // -- Compromissos -------------------------------------------------------

    pub async fn list_appointments(
        &self,
        filter: AppointmentFilter,
    ) -> Result<Vec<AppointmentRecord>> {
        self.require_unlocked().await?;
        let mut normalized = filter;
        if let Some(from) = &normalized.from {
            normalized.from = Some(normalized_datetime(from)?);
        }
        if let Some(to) = &normalized.to {
            normalized.to = Some(normalized_datetime(to)?);
        }
        if let Some(kind) = &normalized.kind
            && AppointmentKind::parse(kind).is_none()
        {
            return Err(AgendaApplicationError::Validation(
                "Tipo de compromisso inválido.".to_owned(),
            ));
        }
        self.repository
            .list_appointments(normalized)
            .await
            .into_app()
    }

    pub async fn create_appointment(
        &self,
        mut input: AppointmentInput,
    ) -> Result<AppointmentRecord> {
        self.require_unlocked().await?;
        let kind = AppointmentKind::parse(&input.kind).ok_or_else(|| {
            AgendaApplicationError::Validation("Tipo de compromisso inválido.".to_owned())
        })?;
        input.starts_at = normalized_datetime(&input.starts_at)?;
        input.ends_at = normalized_datetime(&input.ends_at)?;
        if input.ends_at < input.starts_at {
            return Err(AgendaApplicationError::Validation(
                "O fim deve ser igual ou posterior ao início.".to_owned(),
            ));
        }
        match kind {
            AppointmentKind::Professional => {
                let professional_id =
                    input.professional_id.filter(|id| *id > 0).ok_or_else(|| {
                        AgendaApplicationError::Validation("Selecione o profissional.".to_owned())
                    })?;
                input.professional_id = Some(professional_id);
                input.client_id = input.client_id.filter(|id| *id > 0);
                input.title = optional_trimmed(&input.title);
                let overlapping = self
                    .repository
                    .count_overlapping_appointments(
                        professional_id,
                        input.starts_at.clone(),
                        input.ends_at.clone(),
                    )
                    .await
                    .into_app()?;
                if overlapping > 0 {
                    return Err(AgendaApplicationError::Conflict(
                        "O profissional já possui um compromisso nesse horário.".to_owned(),
                    ));
                }
            }
            AppointmentKind::Personal => {
                input.professional_id = None;
                input.client_id = None;
                let title = optional_trimmed(&input.title).ok_or_else(|| {
                    AgendaApplicationError::Validation(
                        "Informe o título do compromisso pessoal.".to_owned(),
                    )
                })?;
                input.title = Some(title);
            }
        }
        input.note = optional_trimmed(&input.note);
        self.repository.insert_appointment(input).await.into_app()
    }

    pub async fn delete_appointment(&self, id: i64) -> Result<()> {
        self.require_unlocked().await?;
        self.audit_delete("delete_appointment", id)?;
        if self.repository.delete_appointment(id).await.into_app()? {
            Ok(())
        } else {
            Err(AgendaApplicationError::NotFound)
        }
    }

    // -- Senha do módulo (D2.1) ---------------------------------------------

    pub async fn password_status(&self) -> Result<AgendaPasswordStatus> {
        let defined = self.repository.password_hash().await.into_app()?.is_some();
        Ok(AgendaPasswordStatus {
            defined,
            unlocked: !defined || self.unlocked.load(Ordering::SeqCst),
        })
    }

    pub async fn set_password(&self, password: String) -> Result<AgendaPasswordStatus> {
        validate_new_password(&password)?;
        if self.repository.password_hash().await.into_app()?.is_some() {
            return Err(AgendaApplicationError::PasswordAlreadyDefined);
        }
        let hash = hash_agenda_password(&password)?;
        self.repository
            .set_password_hash(hash.clone())
            .await
            .into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        self.password_status().await
    }

    pub async fn verify_password(&self, password: String) -> Result<AgendaPasswordStatus> {
        let Some(stored) = self.repository.password_hash().await.into_app()? else {
            self.unlocked.store(true, Ordering::SeqCst);
            return self.password_status().await;
        };
        if !verify_agenda_password(&password, &stored) {
            return Err(AgendaApplicationError::InvalidPassword);
        }
        self.unlocked.store(true, Ordering::SeqCst);
        self.password_status().await
    }

    pub async fn change_password(
        &self,
        current: String,
        new_password: String,
    ) -> Result<AgendaPasswordStatus> {
        let stored = self
            .repository
            .password_hash()
            .await
            .into_app()?
            .ok_or(AgendaApplicationError::PasswordNotDefined)?;
        if !verify_agenda_password(&current, &stored) {
            return Err(AgendaApplicationError::InvalidPassword);
        }
        validate_new_password(&new_password)?;
        let hash = hash_agenda_password(&new_password)?;
        self.repository
            .set_password_hash(hash.clone())
            .await
            .into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        self.password_status().await
    }

    pub async fn remove_password(&self, current: String) -> Result<AgendaPasswordStatus> {
        let stored = self
            .repository
            .password_hash()
            .await
            .into_app()?
            .ok_or(AgendaApplicationError::PasswordNotDefined)?;
        if !verify_agenda_password(&current, &stored) {
            return Err(AgendaApplicationError::InvalidPassword);
        }
        self.repository.clear_password_hash().await.into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        self.password_status().await
    }

    pub fn lock(&self) {
        self.unlocked.store(false, Ordering::SeqCst);
    }
}

fn normalized_datetime(value: &str) -> Result<String> {
    normalize_datetime(value.trim())
        .ok_or_else(|| AgendaApplicationError::Validation(format!("Data/hora inválida: {value}")))
}

fn validate_new_password(password: &str) -> Result<()> {
    if password.chars().count() < MIN_PASSWORD_LENGTH {
        return Err(AgendaApplicationError::Validation(format!(
            "A senha deve ter pelo menos {MIN_PASSWORD_LENGTH} caracteres."
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FakeRepository {
        password_hash: std::sync::Mutex<Option<String>>,
        overlapping: i64,
    }

    impl FakeRepository {
        fn new(overlapping: i64) -> Self {
            Self {
                password_hash: std::sync::Mutex::new(None),
                overlapping,
            }
        }
    }

    impl AgendaRepository for FakeRepository {
        async fn list_clients(
            &self,
            _search: String,
        ) -> std::result::Result<Vec<ClientRecord>, AgendaRepositoryError> {
            Ok(vec![])
        }
        async fn insert_client(
            &self,
            _input: ClientInput,
        ) -> std::result::Result<ClientRecord, AgendaRepositoryError> {
            Err(AgendaRepositoryError::Unavailable)
        }
        async fn update_client(
            &self,
            _input: ClientInput,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            Ok(false)
        }
        async fn delete_client(
            &self,
            _id: i64,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            Ok(true)
        }
        async fn list_professionals(
            &self,
        ) -> std::result::Result<Vec<ProfessionalRecord>, AgendaRepositoryError> {
            Ok(vec![])
        }
        async fn insert_professional(
            &self,
            _input: ProfessionalInput,
        ) -> std::result::Result<ProfessionalRecord, AgendaRepositoryError> {
            Err(AgendaRepositoryError::Unavailable)
        }
        async fn update_professional(
            &self,
            _input: ProfessionalInput,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            Ok(false)
        }
        async fn delete_professional(
            &self,
            _id: i64,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            Ok(true)
        }
        async fn list_appointments(
            &self,
            _filter: AppointmentFilter,
        ) -> std::result::Result<Vec<AppointmentRecord>, AgendaRepositoryError> {
            Ok(vec![])
        }
        async fn insert_appointment(
            &self,
            input: AppointmentInput,
        ) -> std::result::Result<AppointmentRecord, AgendaRepositoryError> {
            Ok(AppointmentRecord {
                id: 1,
                kind: input.kind.clone(),
                title: input.title.clone(),
                client_id: input.client_id,
                client_name: None,
                professional_id: input.professional_id,
                professional_name: None,
                starts_at: input.starts_at.clone(),
                ends_at: input.ends_at.clone(),
                note: input.note.clone(),
            })
        }
        async fn delete_appointment(
            &self,
            _id: i64,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            Ok(true)
        }
        async fn count_overlapping_appointments(
            &self,
            _professional_id: i64,
            _starts_at: String,
            _ends_at: String,
        ) -> std::result::Result<i64, AgendaRepositoryError> {
            Ok(self.overlapping)
        }
        async fn password_hash(
            &self,
        ) -> std::result::Result<Option<String>, AgendaRepositoryError> {
            Ok(self.password_hash.lock().expect("lock").clone())
        }
        async fn set_password_hash(
            &self,
            hash: String,
        ) -> std::result::Result<(), AgendaRepositoryError> {
            *self.password_hash.lock().expect("lock") = Some(hash.to_owned());
            Ok(())
        }
        async fn clear_password_hash(&self) -> std::result::Result<(), AgendaRepositoryError> {
            *self.password_hash.lock().expect("lock") = None;
            Ok(())
        }
    }

    fn appointment_input(kind: &str) -> AppointmentInput {
        AppointmentInput {
            kind: kind.to_owned(),
            title: None,
            client_id: None,
            professional_id: Some(7),
            starts_at: "2026-12-10T09:00".to_owned(),
            ends_at: "2026-12-10T10:00".to_owned(),
            note: None,
        }
    }

    #[tokio::test]
    async fn professional_conflict_is_rejected() {
        let service = AgendaService::new(FakeRepository::new(1));
        let error = service
            .create_appointment(appointment_input("professional"))
            .await
            .expect_err("overlapping professional appointment must be rejected");
        assert!(matches!(error, AgendaApplicationError::Conflict(_)));
    }

    #[tokio::test]
    async fn personal_appointment_drops_foreign_keys() {
        let service = AgendaService::new(FakeRepository::new(9));
        let mut input = appointment_input("personal");
        input.title = Some("  Dentista  ".to_owned());
        let record = service
            .create_appointment(input)
            .await
            .expect("personal appointment ignores professional overlap");
        assert_eq!(record.professional_id, None);
        assert_eq!(record.client_id, None);
        assert_eq!(record.title.as_deref(), Some("Dentista"));
    }

    #[tokio::test]
    async fn end_before_start_is_rejected() {
        let service = AgendaService::new(FakeRepository::new(0));
        let mut input = appointment_input("professional");
        input.ends_at = "2026-12-10T08:00".to_owned();
        let error = service
            .create_appointment(input)
            .await
            .expect_err("end before start must be rejected");
        assert!(matches!(error, AgendaApplicationError::Validation(_)));
    }

    #[tokio::test]
    async fn password_lifecycle() {
        let service = AgendaService::new(FakeRepository::new(0));
        assert!(!service.password_status().await.expect("status").defined);

        service
            .set_password("segredo".to_owned())
            .await
            .expect("set");
        service.lock();
        assert!(matches!(
            service.list_clients(None).await,
            Err(AgendaApplicationError::Locked)
        ));
        assert!(matches!(
            service.verify_password("errada".to_owned()).await,
            Err(AgendaApplicationError::InvalidPassword)
        ));
        service
            .verify_password("segredo".to_owned())
            .await
            .expect("verify");
        service
            .change_password("segredo".to_owned(), "nova-senha".to_owned())
            .await
            .expect("change");
        service
            .remove_password("nova-senha".to_owned())
            .await
            .expect("remove");
        assert!(!service.password_status().await.expect("status").defined);
    }
}
