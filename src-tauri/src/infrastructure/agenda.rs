//! Adapter SQLite do módulo Agenda (D1): SQL fixo bindado sobre o pool
//! local compartilhado. Nenhum SQL vem do frontend.

use sqlx::{FromRow, SqlitePool};

use crate::application::agenda::{
    AgendaRepository, AgendaRepositoryError, AppointmentFilter, AppointmentInput,
    AppointmentRecord, ClientInput, ClientRecord, PasswordRecoveryRecord, ProfessionalInput,
    ProfessionalRecord, ResolvedSmtpConfig, SmtpConfigInput, SmtpConfigView,
};
use crate::infrastructure::secret_protection::{protect_secret, unprotect_secret};
use zeroize::Zeroizing;

type RepoResult<T> = std::result::Result<T, AgendaRepositoryError>;

fn failed(error: sqlx::Error) -> AgendaRepositoryError {
    AgendaRepositoryError::Failed(error.to_string())
}

#[derive(FromRow)]
struct ClientRow {
    id: i64,
    name: String,
    birth_date: Option<String>,
    cpf: Option<String>,
    rg: Option<String>,
    cep: Option<String>,
    address: Option<String>,
    number: Option<String>,
    complement: Option<String>,
    district: Option<String>,
    city: Option<String>,
    uf: Option<String>,
    phone: Option<String>,
    phone2: Option<String>,
    note: Option<String>,
}

impl From<ClientRow> for ClientRecord {
    fn from(row: ClientRow) -> Self {
        Self {
            id: row.id,
            name: row.name,
            birth_date: row.birth_date,
            cpf: row.cpf,
            rg: row.rg,
            cep: row.cep,
            address: row.address,
            number: row.number,
            complement: row.complement,
            district: row.district,
            city: row.city,
            uf: row.uf,
            phone: row.phone,
            phone2: row.phone2,
            note: row.note,
        }
    }
}

#[derive(FromRow)]
struct ProfessionalRow {
    id: i64,
    name: String,
    specialty: Option<String>,
    contact: Option<String>,
}

impl From<ProfessionalRow> for ProfessionalRecord {
    fn from(row: ProfessionalRow) -> Self {
        Self {
            id: row.id,
            name: row.name,
            specialty: row.specialty,
            contact: row.contact,
        }
    }
}

#[derive(FromRow)]
struct AppointmentRow {
    id: i64,
    kind: String,
    title: Option<String>,
    client_id: Option<i64>,
    client_name: Option<String>,
    professional_id: Option<i64>,
    professional_name: Option<String>,
    starts_at: String,
    ends_at: String,
    note: Option<String>,
}

impl From<AppointmentRow> for AppointmentRecord {
    fn from(row: AppointmentRow) -> Self {
        Self {
            id: row.id,
            kind: row.kind,
            title: row.title,
            client_id: row.client_id,
            client_name: row.client_name,
            professional_id: row.professional_id,
            professional_name: row.professional_name,
            starts_at: row.starts_at,
            ends_at: row.ends_at,
            note: row.note,
        }
    }
}

#[derive(Clone)]
pub struct AgendaSqliteRepository {
    pool: Option<SqlitePool>,
}

impl AgendaSqliteRepository {
    pub fn new(pool: Option<SqlitePool>) -> Self {
        Self { pool }
    }

    fn pool(&self) -> RepoResult<&SqlitePool> {
        self.pool.as_ref().ok_or(AgendaRepositoryError::Unavailable)
    }
}

impl AgendaRepository for AgendaSqliteRepository {
    async fn list_clients(&self, search: String) -> RepoResult<Vec<ClientRecord>> {
        let pattern = format!("%{search}%");
        sqlx::query_as::<_, ClientRow>(
            "SELECT id, name, birth_date, cpf, rg, cep, address, number, \
                complement, district, city, uf, phone, phone2, note \
             FROM agenda_clients \
             WHERE name LIKE ? OR COALESCE(address, '') LIKE ? \
             ORDER BY name COLLATE NOCASE",
        )
        .bind(&pattern)
        .bind(&pattern)
        .fetch_all(self.pool()?)
        .await
        .map(|rows| rows.into_iter().map(ClientRecord::from).collect())
        .map_err(failed)
    }

    async fn insert_client(&self, input: ClientInput) -> RepoResult<ClientRecord> {
        sqlx::query_as::<_, ClientRow>(
            "INSERT INTO agenda_clients \
               (name, birth_date, cpf, rg, cep, address, number, complement, \
                district, city, uf, phone, phone2, note) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             RETURNING id, name, birth_date, cpf, rg, cep, address, number, \
                complement, district, city, uf, phone, phone2, note",
        )
        .bind(&input.name)
        .bind(&input.birth_date)
        .bind(&input.cpf)
        .bind(&input.rg)
        .bind(&input.cep)
        .bind(&input.address)
        .bind(&input.number)
        .bind(&input.complement)
        .bind(&input.district)
        .bind(&input.city)
        .bind(&input.uf)
        .bind(&input.phone)
        .bind(&input.phone2)
        .bind(&input.note)
        .fetch_one(self.pool()?)
        .await
        .map(ClientRecord::from)
        .map_err(failed)
    }

    async fn update_client(&self, input: ClientInput) -> RepoResult<bool> {
        let result = sqlx::query(
            "UPDATE agenda_clients SET name = ?, birth_date = ?, cpf = ?, rg = ?, \
                cep = ?, address = ?, number = ?, complement = ?, district = ?, \
                city = ?, uf = ?, phone = ?, phone2 = ?, note = ?, \
                updated_at = CURRENT_TIMESTAMP \
             WHERE id = ?",
        )
        .bind(&input.name)
        .bind(&input.birth_date)
        .bind(&input.cpf)
        .bind(&input.rg)
        .bind(&input.cep)
        .bind(&input.address)
        .bind(&input.number)
        .bind(&input.complement)
        .bind(&input.district)
        .bind(&input.city)
        .bind(&input.uf)
        .bind(&input.phone)
        .bind(&input.phone2)
        .bind(&input.note)
        .bind(input.id.unwrap_or(0))
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn delete_client(&self, id: i64) -> RepoResult<bool> {
        let result = sqlx::query("DELETE FROM agenda_clients WHERE id = ?")
            .bind(id)
            .execute(self.pool()?)
            .await
            .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn list_professionals(&self) -> RepoResult<Vec<ProfessionalRecord>> {
        sqlx::query_as::<_, ProfessionalRow>(
            "SELECT id, name, specialty, contact FROM agenda_professionals \
             ORDER BY name COLLATE NOCASE",
        )
        .fetch_all(self.pool()?)
        .await
        .map(|rows| rows.into_iter().map(ProfessionalRecord::from).collect())
        .map_err(failed)
    }

    async fn insert_professional(
        &self,
        input: ProfessionalInput,
    ) -> RepoResult<ProfessionalRecord> {
        sqlx::query_as::<_, ProfessionalRow>(
            "INSERT INTO agenda_professionals (name, specialty, contact) \
             VALUES (?, ?, ?) RETURNING id, name, specialty, contact",
        )
        .bind(&input.name)
        .bind(&input.specialty)
        .bind(&input.contact)
        .fetch_one(self.pool()?)
        .await
        .map(ProfessionalRecord::from)
        .map_err(failed)
    }

    async fn update_professional(&self, input: ProfessionalInput) -> RepoResult<bool> {
        let result = sqlx::query(
            "UPDATE agenda_professionals SET name = ?, specialty = ?, contact = ?, \
                updated_at = CURRENT_TIMESTAMP \
             WHERE id = ?",
        )
        .bind(&input.name)
        .bind(&input.specialty)
        .bind(&input.contact)
        .bind(input.id.unwrap_or(0))
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn delete_professional(&self, id: i64) -> RepoResult<bool> {
        let result = sqlx::query("DELETE FROM agenda_professionals WHERE id = ?")
            .bind(id)
            .execute(self.pool()?)
            .await
            .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn list_appointments(
        &self,
        filter: AppointmentFilter,
    ) -> RepoResult<Vec<AppointmentRecord>> {
        sqlx::query_as::<_, AppointmentRow>(
            "SELECT a.id, a.kind, a.title, a.client_id, \
                c.name AS client_name, a.professional_id, \
                p.name AS professional_name, a.starts_at, a.ends_at, a.note \
             FROM agenda_appointments a \
             LEFT JOIN agenda_clients c ON c.id = a.client_id \
             LEFT JOIN agenda_professionals p ON p.id = a.professional_id \
             WHERE (? IS NULL OR a.starts_at >= ?) \
               AND (? IS NULL OR a.ends_at <= ?) \
               AND (? IS NULL OR a.kind = ?) \
               AND (? IS NULL OR a.professional_id = ?) \
               AND (? IS NULL OR a.client_id = ?) \
             ORDER BY a.starts_at, a.id",
        )
        .bind(&filter.from)
        .bind(&filter.from)
        .bind(&filter.to)
        .bind(&filter.to)
        .bind(&filter.kind)
        .bind(&filter.kind)
        .bind(filter.professional_id)
        .bind(filter.professional_id)
        .bind(filter.client_id)
        .bind(filter.client_id)
        .fetch_all(self.pool()?)
        .await
        .map(|rows| rows.into_iter().map(AppointmentRecord::from).collect())
        .map_err(failed)
    }

    async fn insert_appointment(&self, input: AppointmentInput) -> RepoResult<AppointmentRecord> {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO agenda_appointments \
               (kind, title, client_id, professional_id, starts_at, ends_at, note) \
             VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(&input.kind)
        .bind(&input.title)
        .bind(input.client_id)
        .bind(input.professional_id)
        .bind(&input.starts_at)
        .bind(&input.ends_at)
        .bind(&input.note)
        .fetch_one(self.pool()?)
        .await
        .map_err(failed)?;

        sqlx::query_as::<_, AppointmentRow>(
            "SELECT a.id, a.kind, a.title, a.client_id, \
                c.name AS client_name, a.professional_id, \
                p.name AS professional_name, a.starts_at, a.ends_at, a.note \
             FROM agenda_appointments a \
             LEFT JOIN agenda_clients c ON c.id = a.client_id \
             LEFT JOIN agenda_professionals p ON p.id = a.professional_id \
             WHERE a.id = ?",
        )
        .bind(id)
        .fetch_one(self.pool()?)
        .await
        .map(AppointmentRecord::from)
        .map_err(failed)
    }

    async fn appointment_by_id(&self, id: i64) -> RepoResult<Option<AppointmentRecord>> {
        sqlx::query_as::<_, AppointmentRow>(
            "SELECT a.id, a.kind, a.title, a.client_id, \
                c.name AS client_name, a.professional_id, \
                p.name AS professional_name, a.starts_at, a.ends_at, a.note \
             FROM agenda_appointments a \
             LEFT JOIN agenda_clients c ON c.id = a.client_id \
             LEFT JOIN agenda_professionals p ON p.id = a.professional_id \
             WHERE a.id = ?",
        )
        .bind(id)
        .fetch_optional(self.pool()?)
        .await
        .map(|row| row.map(AppointmentRecord::from))
        .map_err(failed)
    }

    async fn update_appointment(&self, input: AppointmentInput) -> RepoResult<bool> {
        let id = input.id.filter(|value| *value > 0).ok_or_else(|| {
            AgendaRepositoryError::Failed("appointment id is required for update".to_owned())
        })?;
        let result = sqlx::query(
            "UPDATE agenda_appointments \
             SET kind = ?, title = ?, client_id = ?, professional_id = ?, \
                 starts_at = ?, ends_at = ?, note = ? \
             WHERE id = ?",
        )
        .bind(&input.kind)
        .bind(&input.title)
        .bind(input.client_id)
        .bind(input.professional_id)
        .bind(&input.starts_at)
        .bind(&input.ends_at)
        .bind(&input.note)
        .bind(id)
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn delete_appointment(&self, id: i64) -> RepoResult<bool> {
        let result = sqlx::query("DELETE FROM agenda_appointments WHERE id = ?")
            .bind(id)
            .execute(self.pool()?)
            .await
            .map_err(failed)?;
        Ok(result.rows_affected() > 0)
    }

    async fn count_overlapping_appointments(
        &self,
        professional_id: i64,
        starts_at: String,
        ends_at: String,
        exclude_id: Option<i64>,
    ) -> RepoResult<i64> {
        // Sobreposição [start, end): existente.start < novo.end AND novo.start < existente.end.
        // Na edição, o próprio registro é excluído da contagem.
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM agenda_appointments \
             WHERE professional_id = ? AND starts_at < ? AND ? < ends_at \
               AND (? IS NULL OR id != ?)",
        )
        .bind(professional_id)
        .bind(ends_at)
        .bind(starts_at)
        .bind(exclude_id)
        .bind(exclude_id)
        .fetch_one(self.pool()?)
        .await
        .map_err(failed)
    }

    async fn password_hash(&self) -> RepoResult<Option<String>> {
        sqlx::query_scalar("SELECT password_hash FROM agenda_access WHERE id = 1")
            .fetch_optional(self.pool()?)
            .await
            .map_err(failed)
            .map(|row| row.flatten())
    }

    async fn set_password_hash(&self, hash: String) -> RepoResult<()> {
        sqlx::query(
            "UPDATE agenda_access SET password_hash = ?, \
                updated_at = CURRENT_TIMESTAMP WHERE id = 1",
        )
        .bind(hash)
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(())
    }

    async fn clear_password_hash(&self) -> RepoResult<()> {
        sqlx::query(
            "UPDATE agenda_access SET password_hash = NULL, \
                updated_at = CURRENT_TIMESTAMP WHERE id = 1",
        )
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(())
    }

    async fn set_password_storage(
        &self,
        hash: String,
        recovery_email: String,
        plaintext_password: String,
    ) -> RepoResult<()> {
        let encrypted = protect_secret(plaintext_password.as_bytes())
            .map_err(|_| AgendaRepositoryError::Failed("password protection failed".to_owned()))?;
        sqlx::query(
            "UPDATE agenda_access SET password_hash = ?, recovery_email = ?, \
                recovery_password_enc = ?, updated_at = CURRENT_TIMESTAMP \
             WHERE id = 1",
        )
        .bind(hash)
        .bind(recovery_email)
        .bind(encrypted)
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(())
    }

    async fn clear_password_storage(&self) -> RepoResult<()> {
        sqlx::query(
            "UPDATE agenda_access SET password_hash = NULL, recovery_email = NULL, \
                recovery_password_enc = NULL, updated_at = CURRENT_TIMESTAMP \
             WHERE id = 1",
        )
        .execute(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(())
    }

    async fn recovery_email(&self) -> RepoResult<Option<String>> {
        sqlx::query_scalar("SELECT recovery_email FROM agenda_access WHERE id = 1")
            .fetch_optional(self.pool()?)
            .await
            .map_err(failed)
            .map(|row| row.flatten())
    }

    async fn password_recovery(&self) -> RepoResult<Option<PasswordRecoveryRecord>> {
        #[derive(FromRow)]
        struct RecoveryRow {
            recovery_email: Option<String>,
            recovery_password_enc: Option<Vec<u8>>,
        }
        let row = sqlx::query_as::<_, RecoveryRow>(
            "SELECT recovery_email, recovery_password_enc \
             FROM agenda_access WHERE id = 1",
        )
        .fetch_optional(self.pool()?)
        .await
        .map_err(failed)?;
        let Some(row) = row else {
            return Ok(None);
        };
        let (Some(email), Some(encrypted)) = (row.recovery_email, row.recovery_password_enc) else {
            return Ok(None);
        };
        let plaintext = unprotect_secret(&encrypted).map_err(|_| {
            AgendaRepositoryError::Failed("recovery password unreadable".to_owned())
        })?;
        let password = String::from_utf8(plaintext.to_vec()).map_err(|_| {
            AgendaRepositoryError::Failed("recovery password unreadable".to_owned())
        })?;
        Ok(Some(PasswordRecoveryRecord {
            email,
            password: Zeroizing::new(password),
        }))
    }

    async fn smtp_config_view(&self) -> RepoResult<SmtpConfigView> {
        #[derive(FromRow)]
        struct SmtpRow {
            host: String,
            port: i64,
            username: String,
            from_address: String,
            password_enc: Option<Vec<u8>>,
        }
        let row = sqlx::query_as::<_, SmtpRow>(
            "SELECT host, port, username, from_address, password_enc \
             FROM agenda_smtp_config WHERE id = 1",
        )
        .fetch_optional(self.pool()?)
        .await
        .map_err(failed)?;
        Ok(match row {
            Some(row) => SmtpConfigView {
                host: row.host,
                port: row.port,
                username: row.username,
                from_address: row.from_address,
                has_password: row.password_enc.is_some(),
            },
            None => SmtpConfigView {
                host: "smtp.kinghost.net".to_owned(),
                port: 587,
                username: "cliente@siacsistemas.com.br".to_owned(),
                from_address: "cliente@siacsistemas.com.br".to_owned(),
                has_password: false,
            },
        })
    }

    async fn save_smtp_config(&self, input: SmtpConfigInput) -> RepoResult<SmtpConfigView> {
        let password_enc = match input.password.filter(|p| !p.is_empty()) {
            Some(password) => Some(protect_secret(password.as_bytes()).map_err(|_| {
                AgendaRepositoryError::Failed("SMTP password protection failed".to_owned())
            })?),
            None => None,
        };
        if password_enc.is_some() {
            sqlx::query(
                "UPDATE agenda_smtp_config SET host = ?, port = ?, username = ?, \
                    from_address = ?, password_enc = ?, \
                    updated_at = CURRENT_TIMESTAMP WHERE id = 1",
            )
            .bind(&input.host)
            .bind(input.port)
            .bind(&input.username)
            .bind(&input.from_address)
            .bind(password_enc)
            .execute(self.pool()?)
            .await
            .map_err(failed)?;
        } else {
            sqlx::query(
                "UPDATE agenda_smtp_config SET host = ?, port = ?, username = ?, \
                    from_address = ?, updated_at = CURRENT_TIMESTAMP \
                 WHERE id = 1",
            )
            .bind(&input.host)
            .bind(input.port)
            .bind(&input.username)
            .bind(&input.from_address)
            .execute(self.pool()?)
            .await
            .map_err(failed)?;
        }
        self.smtp_config_view().await
    }

    async fn resolved_smtp_config(&self) -> RepoResult<Option<ResolvedSmtpConfig>> {
        #[derive(FromRow)]
        struct SmtpRow {
            host: String,
            port: i64,
            username: String,
            from_address: String,
            password_enc: Option<Vec<u8>>,
        }
        let row = sqlx::query_as::<_, SmtpRow>(
            "SELECT host, port, username, from_address, password_enc \
             FROM agenda_smtp_config WHERE id = 1",
        )
        .fetch_optional(self.pool()?)
        .await
        .map_err(failed)?;
        let Some(row) = row else {
            return Ok(Some(ResolvedSmtpConfig {
                host: "smtp.kinghost.net".to_owned(),
                port: 587,
                username: "cliente@siacsistemas.com.br".to_owned(),
                from_address: "cliente@siacsistemas.com.br".to_owned(),
                password: Zeroizing::new(
                    crate::infrastructure::agenda_email::SMTP_PASSWORD.to_owned(),
                ),
            }));
        };
        // Senha fixa do legado (decisão do usuário): usa a gravada via DPAPI
        // se houver; senão, a credencial fixa do módulo de envio.
        let password = match row.password_enc {
            Some(encrypted) => {
                let plaintext = unprotect_secret(&encrypted).map_err(|_| {
                    AgendaRepositoryError::Failed("SMTP password unreadable".to_owned())
                })?;
                String::from_utf8(plaintext.to_vec()).map_err(|_| {
                    AgendaRepositoryError::Failed("SMTP password unreadable".to_owned())
                })?
            }
            None => crate::infrastructure::agenda_email::SMTP_PASSWORD.to_owned(),
        };
        Ok(Some(ResolvedSmtpConfig {
            host: row.host,
            port: row.port,
            username: row.username,
            from_address: row.from_address,
            password: Zeroizing::new(password),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::agenda::AgendaService;
    use crate::application::diagnostics::DiagnosticsRepository;
    use crate::infrastructure::sqlite::SqliteDiagnosticsRepository;
    use sqlx::sqlite::SqliteConnectOptions;

    #[tokio::test]
    async fn agenda_tables_exist_after_migrations() {
        let repository = SqliteDiagnosticsRepository::connect_with_options(
            SqliteConnectOptions::new().in_memory(true),
        )
        .await
        .expect("in-memory SQLite initializes");
        let pool = repository.shared_pool().expect("pool");

        for table in [
            "agenda_clients",
            "agenda_professionals",
            "agenda_appointments",
            "agenda_access",
        ] {
            let count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = ?",
            )
            .bind(table)
            .fetch_one(&pool)
            .await
            .expect("schema inspect");
            assert_eq!(count, 1, "table {table} should exist");
        }

        let health = repository.inspect().await.expect("health");
        assert_eq!(health.schema_version, 4);
    }

    #[tokio::test]
    async fn overlap_and_personal_flow() {
        let diagnostics = SqliteDiagnosticsRepository::connect_with_options(
            SqliteConnectOptions::new().in_memory(true),
        )
        .await
        .expect("in-memory SQLite initializes");
        let service = AgendaService::new(
            AgendaSqliteRepository::new(diagnostics.shared_pool()),
            crate::infrastructure::agenda_email::LettreAgendaMailer,
        );

        let professional = service
            .save_professional(ProfessionalInput {
                id: None,
                name: "ana".to_owned(),
                specialty: Some("medica".to_owned()),
                contact: Some("(11) 99999-0000".to_owned()),
            })
            .await
            .expect("save professional");
        assert_eq!(professional.name, "ANA");
        assert_eq!(professional.contact.as_deref(), Some("11999990000"));

        let base = AppointmentInput {
            id: None,
            kind: "professional".to_owned(),
            title: None,
            client_id: None,
            professional_id: Some(professional.id),
            starts_at: "2026-12-10T09:00".to_owned(),
            ends_at: "2026-12-10T10:00".to_owned(),
            note: None,
        };
        service
            .create_appointment(base.clone())
            .await
            .expect("first");

        let overlapping = AppointmentInput {
            starts_at: "2026-12-10T09:30".to_owned(),
            ..base.clone()
        };
        assert!(service.create_appointment(overlapping).await.is_err());

        let touching = AppointmentInput {
            starts_at: "2026-12-10T10:00".to_owned(),
            ends_at: "2026-12-10T11:00".to_owned(),
            ..base
        };
        service
            .create_appointment(touching)
            .await
            .expect("touching is free");

        let personal = service
            .create_appointment(AppointmentInput {
                id: None,
                kind: "personal".to_owned(),
                title: Some("Almoço".to_owned()),
                client_id: None,
                professional_id: None,
                starts_at: "2026-12-10T09:30".to_owned(),
                ends_at: "2026-12-10T10:30".to_owned(),
                note: None,
            })
            .await
            .expect("personal overlaps freely");
        assert_eq!(personal.kind, "personal");

        let all = service
            .list_appointments(AppointmentFilter::default())
            .await
            .expect("list");
        assert_eq!(all.len(), 3);
    }
}
