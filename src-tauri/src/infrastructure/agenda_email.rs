//! Envio SMTP dos e-mails do módulo Agenda via `lettre` (STARTTLS).
//! O transporte síncrono roda em `spawn_blocking`; as credenciais chegam
//! já descriptografadas pelo adapter e nunca são logadas.

use lettre::{
    Message, SmtpTransport, Transport,
    message::{Mailbox, header::ContentType},
    transport::smtp::authentication::Credentials,
};

use crate::application::agenda::{AgendaMailer, ResolvedSmtpConfig};
use crate::application::agenda_email::AgendaEmail;

/// Credencial SMTP fixa (KingHost), como em
/// `TClasseEmailLogs.ConfigurarParametrosPadrao` no legado — decisão
/// explícita do usuário (2026-12-09): o operador não edita o servidor de
/// e-mail. Fica só neste módulo do backend; nunca vai ao frontend/logs.
/// Risco conhecido: quem obtém o binário/fonte pode extraí-la — rotacionar
/// a senha no provedor invalida este valor até nova atualização do app.
pub(crate) const SMTP_PASSWORD: &str = "Siac@123";

#[derive(Clone, Copy, Debug, Default)]
pub struct LettreAgendaMailer;

fn build_message(
    smtp: &ResolvedSmtpConfig,
    email: &AgendaEmail,
) -> std::result::Result<Message, String> {
    let from: Mailbox = format!("SIAC Sistemas <{}>", smtp.from_address)
        .parse()
        .map_err(|_| "Endereço de remetente (SMTP) inválido.".to_owned())?;
    let to: Mailbox = email
        .to
        .parse()
        .map_err(|_| "E-mail de destino inválido.".to_owned())?;

    // HTML único (como no legado: `Msg.ContentType := 'text/html'`).
    // Multipart alternativo montado com header conflitante vazava a
    // estrutura MIME crua no corpo da mensagem no Gmail.
    Message::builder()
        .from(from)
        .to(to)
        .subject(email.subject.clone())
        .header(ContentType::TEXT_HTML)
        .body(email.html_body.clone())
        .map_err(|error| format!("Não foi possível montar o e-mail: {error}"))
}

fn send_sync(smtp: ResolvedSmtpConfig, email: AgendaEmail) -> std::result::Result<(), String> {
    let message = build_message(&smtp, &email)?;

    // Como no legado (Indy + STARTTLS :587), aqui STARTTLS explícito.
    let port = u16::try_from(smtp.port).unwrap_or(587);
    let transport = SmtpTransport::starttls_relay(&smtp.host)
        .map_err(|error| format!("Não foi possível contatar {}: {error}", smtp.host))?
        .port(port)
        .credentials(Credentials::new(
            smtp.username.clone(),
            smtp.password.to_string(),
        ))
        .build();

    transport
        .send(&message)
        .map(|_| ())
        .map_err(|error| format!("Falha no envio SMTP: {error}"))
}

impl AgendaMailer for LettreAgendaMailer {
    async fn send(
        &self,
        smtp: ResolvedSmtpConfig,
        email: AgendaEmail,
    ) -> std::result::Result<(), String> {
        tokio::task::spawn_blocking(move || send_sync(smtp, email))
            .await
            .map_err(|_| "Falha interna ao enviar o e-mail.".to_owned())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::agenda_email::password_recovery_email;
    use zeroize::Zeroizing;

    #[test]
    fn built_message_is_single_html_part_without_mime_leak() {
        let smtp = ResolvedSmtpConfig {
            host: "smtp.kinghost.net".to_owned(),
            port: 587,
            username: "cliente@siacsistemas.com.br".to_owned(),
            from_address: "cliente@siacsistemas.com.br".to_owned(),
            password: Zeroizing::new("test".to_owned()),
        };
        let email = password_recovery_email("user@example.com", "segredo");
        let message = build_message(&smtp, &email).expect("message builds");
        let formatted = String::from_utf8_lossy(&message.formatted()).into_owned();
        assert!(formatted.contains("text/html"), "headers: {formatted}");
        assert!(formatted.contains("segredo"));
        assert!(formatted.contains("SIAC"));
        // O defeito anterior vazava fronteiras MIME como corpo da mensagem.
        assert!(!formatted.contains("multipart/alternative"));
        assert!(!formatted.contains("Content-Transfer-Encoding: quoted-printable\r\n\r\n--"));
    }
}
