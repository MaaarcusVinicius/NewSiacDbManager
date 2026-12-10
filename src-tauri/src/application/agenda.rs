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
use zeroize::Zeroizing;

use super::agenda_email::{AgendaEmail, password_configured_email, password_recovery_email};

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
    #[error("email not configured: {0}")]
    EmailNotConfigured(String),
    #[error("could not send email: {0}")]
    EmailFailed(String),
    #[error("no recovery email defined")]
    RecoveryEmailMissing,
}

/// Configuração SMTP resolvida (com a senha já descriptografada, só em
/// memória do backend). Nunca serializar/logar a senha.
pub struct ResolvedSmtpConfig {
    pub host: String,
    pub port: i64,
    pub username: String,
    pub from_address: String,
    pub password: Zeroizing<String>,
}

/// Port de envio de e-mail (implementação SMTP fica na infraestrutura).
pub trait AgendaMailer: Send + Sync {
    fn send(
        &self,
        smtp: ResolvedSmtpConfig,
        email: AgendaEmail,
    ) -> impl Future<Output = std::result::Result<(), String>> + Send + '_;
}

/// Senha recuperável (e-mail + senha descriptografada só no backend).
pub struct PasswordRecoveryRecord {
    pub email: String,
    pub password: Zeroizing<String>,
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
    pub id: Option<i64>,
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
    pub recovery_email: Option<String>,
}

/// Visão da configuração SMTP para a UI (nunca inclui a senha).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpConfigView {
    pub host: String,
    pub port: i64,
    pub username: String,
    pub from_address: String,
    pub has_password: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpConfigInput {
    pub host: String,
    pub port: i64,
    pub username: String,
    pub from_address: String,
    /// `Some` não-vazio substitui a senha salva; `None`/vazio mantém a atual.
    pub password: Option<String>,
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
    fn appointment_by_id(
        &self,
        id: i64,
    ) -> impl Future<Output = std::result::Result<Option<AppointmentRecord>, AgendaRepositoryError>>
    + Send
    + '_;
    fn update_appointment(
        &self,
        input: AppointmentInput,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn delete_appointment(
        &self,
        id: i64,
    ) -> impl Future<Output = std::result::Result<bool, AgendaRepositoryError>> + Send + '_;
    fn count_overlapping_appointments(
        &self,
        professional_id: i64,
        starts_at: String,
        ends_at: String,
        exclude_id: Option<i64>,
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
    /// Grava hash + e-mail de recuperação + senha cifrada com DPAPI
    /// (a cifragem é responsabilidade do adapter).
    fn set_password_storage(
        &self,
        hash: String,
        recovery_email: String,
        plaintext_password: String,
    ) -> impl Future<Output = std::result::Result<(), AgendaRepositoryError>> + Send + '_;
    fn clear_password_storage(
        &self,
    ) -> impl Future<Output = std::result::Result<(), AgendaRepositoryError>> + Send + '_;
    fn recovery_email(
        &self,
    ) -> impl Future<Output = std::result::Result<Option<String>, AgendaRepositoryError>> + Send + '_;
    /// E-mail + senha descriptografada (só no backend, p/ montar o envio).
    fn password_recovery(
        &self,
    ) -> impl Future<
        Output = std::result::Result<Option<PasswordRecoveryRecord>, AgendaRepositoryError>,
    > + Send
    + '_;
    fn smtp_config_view(
        &self,
    ) -> impl Future<Output = std::result::Result<SmtpConfigView, AgendaRepositoryError>> + Send + '_;
    fn save_smtp_config(
        &self,
        input: SmtpConfigInput,
    ) -> impl Future<Output = std::result::Result<SmtpConfigView, AgendaRepositoryError>> + Send + '_;
    /// Configuração resolvida com a senha SMTP descriptografada (só backend).
    fn resolved_smtp_config(
        &self,
    ) -> impl Future<Output = std::result::Result<Option<ResolvedSmtpConfig>, AgendaRepositoryError>>
    + Send
    + '_;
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

pub struct AgendaService<R, M> {
    repository: R,
    mailer: M,
    unlocked: Arc<AtomicBool>,
    audit_dir: Option<PathBuf>,
}

impl<R, M> AgendaService<R, M>
where
    R: AgendaRepository,
    M: AgendaMailer,
{
    pub fn new(repository: R, mailer: M) -> Self {
        Self {
            repository,
            mailer,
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

    /// Normaliza e valida um compromisso (criação e edição compartilham as
    /// mesmas regras): tipo, datetimes livres, fim >= início e, para
    /// profissional, bloqueio duro de sobreposição do mesmo profissional.
    /// `exclude_id` ignora o próprio registro na contagem (edição).
    async fn normalize_appointment(
        &self,
        mut input: AppointmentInput,
        exclude_id: Option<i64>,
    ) -> Result<AppointmentInput> {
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
                        exclude_id,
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
        Ok(input)
    }

    pub async fn create_appointment(&self, input: AppointmentInput) -> Result<AppointmentRecord> {
        self.require_unlocked().await?;
        let input = self.normalize_appointment(input, None).await?;
        self.repository.insert_appointment(input).await.into_app()
    }

    /// Edição de compromisso (D5 decidido no piloto automático de
    /// 2026-12-09): mesmas validações da criação, com o próprio registro
    /// excluído da contagem de sobreposição. Auditoria prévia obrigatória,
    /// como nas exclusões; registro inexistente retorna `NotFound`.
    pub async fn update_appointment(
        &self,
        id: i64,
        input: AppointmentInput,
    ) -> Result<AppointmentRecord> {
        self.require_unlocked().await?;
        if id <= 0 {
            return Err(AgendaApplicationError::NotFound);
        }
        if self
            .repository
            .appointment_by_id(id)
            .await
            .into_app()?
            .is_none()
        {
            return Err(AgendaApplicationError::NotFound);
        }
        let input = self.normalize_appointment(input, Some(id)).await?;
        self.append_audit("update_appointment", id)?;
        if !self.repository.update_appointment(input).await.into_app()? {
            return Err(AgendaApplicationError::NotFound);
        }
        self.repository
            .appointment_by_id(id)
            .await
            .into_app()?
            .ok_or(AgendaApplicationError::NotFound)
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
        let recovery_email = if defined {
            self.repository.recovery_email().await.into_app()?
        } else {
            None
        };
        Ok(AgendaPasswordStatus {
            defined,
            unlocked: !defined || self.unlocked.load(Ordering::SeqCst),
            recovery_email,
        })
    }

    async fn send_email(&self, email: AgendaEmail) -> Result<()> {
        let Some(smtp) = self.repository.resolved_smtp_config().await.into_app()? else {
            return Err(AgendaApplicationError::EmailNotConfigured(
                "Configure o servidor de e-mail (SMTP) no painel Senha da Agenda.".to_owned(),
            ));
        };
        self.mailer
            .send(smtp, email)
            .await
            .map_err(AgendaApplicationError::EmailFailed)
    }

    async fn send_configured_email(&self, recovery_email: &str, password: &str) -> Result<()> {
        let email = password_configured_email(recovery_email, password);
        self.send_email(email).await.map_err(|error| {
            // A senha já foi gravada; o erro precisa dizer isso com clareza.
            let detail = match error {
                AgendaApplicationError::EmailNotConfigured(detail) => detail,
                AgendaApplicationError::EmailFailed(detail) => detail,
                other => return other,
            };
            AgendaApplicationError::EmailFailed(format!(
                "Senha definida, mas o e-mail de confirmação não foi enviado: {detail}"
            ))
        })
    }

    pub async fn set_password(
        &self,
        password: String,
        recovery_email: String,
    ) -> Result<AgendaPasswordStatus> {
        validate_new_password(&password)?;
        let recovery_email = validate_recovery_email(&recovery_email)?;
        if self.repository.password_hash().await.into_app()?.is_some() {
            return Err(AgendaApplicationError::PasswordAlreadyDefined);
        }
        let hash = hash_agenda_password(&password)?;
        self.repository
            .set_password_storage(hash, recovery_email.clone(), password.clone())
            .await
            .into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        let status = self.password_status().await?;
        self.send_configured_email(&recovery_email, &password)
            .await?;
        Ok(status)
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
        recovery_email: String,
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
        let recovery_email = validate_recovery_email(&recovery_email)?;
        let hash = hash_agenda_password(&new_password)?;
        self.repository
            .set_password_storage(hash, recovery_email.clone(), new_password.clone())
            .await
            .into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        let status = self.password_status().await?;
        self.send_configured_email(&recovery_email, &new_password)
            .await?;
        Ok(status)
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
        self.repository.clear_password_storage().await.into_app()?;
        self.unlocked.store(true, Ordering::SeqCst);
        self.password_status().await
    }

    /// Reenvia o e-mail de confirmação (senha recém-definida) ao e-mail de
    /// recuperação — usado quando o SMTP foi configurado depois da definição.
    pub async fn send_password_confirmation(&self) -> Result<String> {
        let Some(recovery) = self.repository.password_recovery().await.into_app()? else {
            return Err(AgendaApplicationError::PasswordNotDefined);
        };
        let email = password_configured_email(&recovery.email, &recovery.password);
        self.send_email(email).await?;
        Ok(recovery.email)
    }

    /// Reenvia a senha cadastrada ao e-mail de recuperação. Retorna o destino.
    pub async fn send_password_recovery(&self) -> Result<String> {
        let Some(recovery) = self.repository.password_recovery().await.into_app()? else {
            return Err(AgendaApplicationError::RecoveryEmailMissing);
        };
        let email = password_recovery_email(&recovery.email, &recovery.password);
        self.send_email(email).await?;
        Ok(recovery.email)
    }

    pub async fn smtp_config(&self) -> Result<SmtpConfigView> {
        self.repository.smtp_config_view().await.into_app()
    }

    pub async fn save_smtp_config(&self, input: SmtpConfigInput) -> Result<SmtpConfigView> {
        let host = input.host.trim().to_owned();
        let username = input.username.trim().to_owned();
        let from_address = input.from_address.trim().to_owned();
        if host.is_empty() {
            return Err(AgendaApplicationError::Validation(
                "Informe o servidor SMTP.".to_owned(),
            ));
        }
        if !(1..=65535).contains(&input.port) {
            return Err(AgendaApplicationError::Validation(
                "Informe uma porta SMTP válida (1–65535).".to_owned(),
            ));
        }
        if username.is_empty() {
            return Err(AgendaApplicationError::Validation(
                "Informe o usuário SMTP.".to_owned(),
            ));
        }
        validate_recovery_email(&from_address)?;
        self.repository
            .save_smtp_config(SmtpConfigInput {
                host,
                port: input.port,
                username,
                from_address,
                password: input.password,
            })
            .await
            .into_app()
    }

    pub fn lock(&self) {
        self.unlocked.store(false, Ordering::SeqCst);
    }
}

fn normalized_datetime(value: &str) -> Result<String> {
    normalize_datetime(value.trim())
        .ok_or_else(|| AgendaApplicationError::Validation(format!("Data/hora inválida: {value}")))
}

fn validate_recovery_email(email: &str) -> Result<String> {
    let trimmed = email.trim();
    let valid = !trimmed.is_empty()
        && !trimmed.chars().any(char::is_whitespace)
        && trimmed.matches('@').count() == 1
        && trimmed
            .split('@')
            .next()
            .is_some_and(|local| !local.is_empty())
        && trimmed.rsplit('@').next().is_some_and(|domain| {
            domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.')
        });
    if !valid {
        return Err(AgendaApplicationError::Validation(
            "Informe um e-mail de recuperação válido.".to_owned(),
        ));
    }
    Ok(trimmed.to_owned())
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
        recovery: std::sync::Mutex<Option<(String, String)>>,
        smtp_password: std::sync::Mutex<Option<String>>,
        overlapping: i64,
        appointments: std::sync::Mutex<Vec<AppointmentRecord>>,
        updated_inputs: std::sync::Mutex<Vec<AppointmentInput>>,
    }

    impl FakeRepository {
        fn new(overlapping: i64) -> Self {
            Self {
                password_hash: std::sync::Mutex::new(None),
                recovery: std::sync::Mutex::new(None),
                // Fake com SMTP "pronto" p/ os testes de envio usarem o mailer.
                smtp_password: std::sync::Mutex::new(Some("smtp-pass".to_owned())),
                overlapping,
                appointments: std::sync::Mutex::new(vec![AppointmentRecord {
                    id: 1,
                    kind: "professional".to_owned(),
                    title: None,
                    client_id: None,
                    client_name: None,
                    professional_id: Some(7),
                    professional_name: None,
                    starts_at: "2026-12-10T09:00:00".to_owned(),
                    ends_at: "2026-12-10T10:00:00".to_owned(),
                    note: None,
                }]),
                updated_inputs: std::sync::Mutex::new(Vec::new()),
            }
        }
    }

    #[derive(Default)]
    struct FakeMailer {
        sent: std::sync::Mutex<Vec<AgendaEmail>>,
    }

    impl AgendaMailer for FakeMailer {
        async fn send(
            &self,
            _smtp: ResolvedSmtpConfig,
            email: AgendaEmail,
        ) -> std::result::Result<(), String> {
            self.sent.lock().expect("lock").push(email);
            Ok(())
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
        async fn appointment_by_id(
            &self,
            id: i64,
        ) -> std::result::Result<Option<AppointmentRecord>, AgendaRepositoryError> {
            Ok(self
                .appointments
                .lock()
                .expect("lock")
                .iter()
                .find(|record| record.id == id)
                .cloned())
        }
        async fn update_appointment(
            &self,
            input: AppointmentInput,
        ) -> std::result::Result<bool, AgendaRepositoryError> {
            let id = input.id.unwrap_or(0);
            let mut records = self.appointments.lock().expect("lock");
            let Some(record) = records.iter_mut().find(|record| record.id == id) else {
                return Ok(false);
            };
            record.kind = input.kind.clone();
            record.title = input.title.clone();
            record.client_id = input.client_id;
            record.professional_id = input.professional_id;
            record.starts_at = input.starts_at.clone();
            record.ends_at = input.ends_at.clone();
            record.note = input.note.clone();
            self.updated_inputs.lock().expect("lock").push(input);
            Ok(true)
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
            _exclude_id: Option<i64>,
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
        async fn set_password_storage(
            &self,
            hash: String,
            recovery_email: String,
            plaintext_password: String,
        ) -> std::result::Result<(), AgendaRepositoryError> {
            *self.password_hash.lock().expect("lock") = Some(hash);
            *self.recovery.lock().expect("lock") = Some((recovery_email, plaintext_password));
            Ok(())
        }
        async fn clear_password_storage(&self) -> std::result::Result<(), AgendaRepositoryError> {
            *self.password_hash.lock().expect("lock") = None;
            *self.recovery.lock().expect("lock") = None;
            Ok(())
        }
        async fn recovery_email(
            &self,
        ) -> std::result::Result<Option<String>, AgendaRepositoryError> {
            Ok(self
                .recovery
                .lock()
                .expect("lock")
                .as_ref()
                .map(|(email, _)| email.clone()))
        }
        async fn password_recovery(
            &self,
        ) -> std::result::Result<Option<PasswordRecoveryRecord>, AgendaRepositoryError> {
            Ok(self
                .recovery
                .lock()
                .expect("lock")
                .as_ref()
                .map(|(email, password)| PasswordRecoveryRecord {
                    email: email.clone(),
                    password: Zeroizing::new(password.clone()),
                }))
        }
        async fn smtp_config_view(
            &self,
        ) -> std::result::Result<SmtpConfigView, AgendaRepositoryError> {
            Ok(SmtpConfigView {
                host: "smtp.kinghost.net".to_owned(),
                port: 587,
                username: "cliente@siacsistemas.com.br".to_owned(),
                from_address: "cliente@siacsistemas.com.br".to_owned(),
                has_password: self.smtp_password.lock().expect("lock").is_some(),
            })
        }
        async fn save_smtp_config(
            &self,
            input: SmtpConfigInput,
        ) -> std::result::Result<SmtpConfigView, AgendaRepositoryError> {
            if let Some(password) = input.password.filter(|p| !p.is_empty()) {
                *self.smtp_password.lock().expect("lock") = Some(password);
            }
            self.smtp_config_view().await
        }
        async fn resolved_smtp_config(
            &self,
        ) -> std::result::Result<Option<ResolvedSmtpConfig>, AgendaRepositoryError> {
            Ok(self
                .smtp_password
                .lock()
                .expect("lock")
                .clone()
                .map(|password| ResolvedSmtpConfig {
                    host: "smtp.kinghost.net".to_owned(),
                    port: 587,
                    username: "cliente@siacsistemas.com.br".to_owned(),
                    from_address: "cliente@siacsistemas.com.br".to_owned(),
                    password: Zeroizing::new(password),
                }))
        }
    }

    fn appointment_input(kind: &str) -> AppointmentInput {
        AppointmentInput {
            id: None,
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
        let service = AgendaService::new(FakeRepository::new(1), FakeMailer::default());
        let error = service
            .create_appointment(appointment_input("professional"))
            .await
            .expect_err("overlapping professional appointment must be rejected");
        assert!(matches!(error, AgendaApplicationError::Conflict(_)));
    }

    #[tokio::test]
    async fn personal_appointment_drops_foreign_keys() {
        let service = AgendaService::new(FakeRepository::new(9), FakeMailer::default());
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
    async fn update_appointment_persists_and_returns_saved_record() {
        let service = AgendaService::new(FakeRepository::new(0), FakeMailer::default());
        let mut input = appointment_input("personal");
        input.id = Some(1);
        input.title = Some("  Dentista-editado  ".to_owned());
        input.starts_at = "2026-12-11T14:00".to_owned();
        input.ends_at = "2026-12-11T15:00".to_owned();

        let record = service
            .update_appointment(1, input)
            .await
            .expect("update succeeds with zero overlap for other records");

        assert_eq!(record.id, 1);
        assert_eq!(record.kind, "personal");
        assert_eq!(record.title.as_deref(), Some("Dentista-editado"));
        assert_eq!(record.starts_at, "2026-12-11T14:00:00");
        assert_eq!(record.professional_id, None);
    }

    #[tokio::test]
    async fn update_appointment_rejects_missing_record() {
        let service = AgendaService::new(FakeRepository::new(0), FakeMailer::default());
        let mut input = appointment_input("professional");
        input.id = Some(999);

        let error = service
            .update_appointment(999, input)
            .await
            .expect_err("missing appointment must be NotFound");
        assert!(matches!(error, AgendaApplicationError::NotFound));
    }

    #[tokio::test]
    async fn end_before_start_is_rejected() {
        let service = AgendaService::new(FakeRepository::new(0), FakeMailer::default());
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
        let (service, sent) = service_with_recording_mailer();
        assert!(!service.password_status().await.expect("status").defined);

        service
            .set_password("segredo".to_owned(), "user@example.com".to_owned())
            .await
            .expect("set");
        {
            let sent = sent.lock().expect("lock");
            assert_eq!(sent.len(), 1);
            assert_eq!(sent[0].to, "user@example.com");
            assert!(sent[0].text_body.contains("segredo"));
            assert!(sent[0].html_body.contains("SIAC"));
        }
        let status = service.password_status().await.expect("status");
        assert_eq!(status.recovery_email.as_deref(), Some("user@example.com"));

        service.lock();
        assert!(matches!(
            service.list_clients(None).await,
            Err(AgendaApplicationError::Locked)
        ));
        // Recuperação reenvia a senha cadastrada ao e-mail.
        let destination = service
            .send_password_recovery()
            .await
            .expect("recovery email");
        assert_eq!(destination, "user@example.com");
        assert_eq!(sent.lock().expect("lock").len(), 2);

        // Reenvio manual da confirmação (ex.: SMTP configurado depois).
        let destination = service
            .send_password_confirmation()
            .await
            .expect("confirmation resend");
        assert_eq!(destination, "user@example.com");
        assert_eq!(sent.lock().expect("lock").len(), 3);

        assert!(matches!(
            service.verify_password("errada".to_owned()).await,
            Err(AgendaApplicationError::InvalidPassword)
        ));
        service
            .verify_password("segredo".to_owned())
            .await
            .expect("verify");
        service
            .change_password(
                "segredo".to_owned(),
                "nova-senha".to_owned(),
                "user@example.com".to_owned(),
            )
            .await
            .expect("change");
        assert_eq!(sent.lock().expect("lock").len(), 4);
        service
            .remove_password("nova-senha".to_owned())
            .await
            .expect("remove");
        assert!(!service.password_status().await.expect("status").defined);
    }

    fn service_with_recording_mailer() -> (
        AgendaService<FakeRepository, RecordingMailer>,
        std::sync::Arc<std::sync::Mutex<Vec<AgendaEmail>>>,
    ) {
        let sent = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let mailer = RecordingMailer {
            sent: Arc::clone(&sent),
        };
        (AgendaService::new(FakeRepository::new(0), mailer), sent)
    }

    #[derive(Clone)]
    struct RecordingMailer {
        sent: Arc<std::sync::Mutex<Vec<AgendaEmail>>>,
    }

    impl AgendaMailer for RecordingMailer {
        async fn send(
            &self,
            _smtp: ResolvedSmtpConfig,
            email: AgendaEmail,
        ) -> std::result::Result<(), String> {
            self.sent.lock().expect("lock").push(email);
            Ok(())
        }
    }
}
