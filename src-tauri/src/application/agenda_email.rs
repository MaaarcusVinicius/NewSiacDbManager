//! Templates dos e-mails do módulo Agenda (confirmação de senha e
//! recuperação), seguindo o **Design System de E-mails**
//! (`docs/email-design-system.md`) — padrão adotado para todos os e-mails
//! transacionais do produto, evoluído do layout legado
//! (`Fontes/Classe.EmailLogs.pas`).
//!
//! Regras do padrão (ver o documento): HTML único enviado como
//! `text/html` (sem multipart alternativo), layout em tabelas com estilos
//! **inline**, tokens de cor derivados da paleta SIAC do app e dados do
//! usuário sempre escapados com [`escape_html`].

#[derive(Clone, Debug)]
pub struct AgendaEmail {
    pub to: String,
    pub subject: String,
    pub html_body: String,
    pub text_body: String,
}

// --- Tokens do Design System de E-mails ------------------------------------
// Derivados dos tokens do tema SIAC do app (`docs/design-system.md`):
// --background #f3f6f8, --foreground #24303d, --primary #006779,
// --secondary #dee9f3, --muted #f7f9fa, --muted-foreground #5f6a76,
// --accent #8be8cf, --border #cad2d9, sidebar #24303d (início do gradiente).
// E-mail é um artefato fixo da marca: não acompanha o tema escolhido no app.
const EMAIL_BG: &str = "#f3f6f8";
const EMAIL_CARD: &str = "#ffffff";
const EMAIL_FG: &str = "#24303d";
const EMAIL_MUTED_FG: &str = "#5f6a76";
const EMAIL_PRIMARY: &str = "#006779";
const EMAIL_HEADER_START: &str = "#24303d";
const EMAIL_SECONDARY: &str = "#dee9f3";
const EMAIL_MUTED: &str = "#f7f9fa";
const EMAIL_ACCENT: &str = "#8be8cf";
const EMAIL_BORDER: &str = "#cad2d9";
const EMAIL_BORDER_SOFT: &str = "#e3e9ee";
const EMAIL_WARNING: &str = "#b45309";
const EMAIL_WARNING_BG: &str = "#fdf3e3";
const EMAIL_WARNING_BORDER: &str = "#eed9b8";

fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn current_year() -> i64 {
    // Algoritmo civil_from_days (Howard Hinnant), dias desde 1970-01-01.
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| (d.as_secs() / 86_400) as i64)
        .unwrap_or(0);
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let day_of_era = z - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let mut year = year_of_era + era * 400;
    let month = (5 * (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096)
        + 2)
        / 153;
    if month <= 2 {
        year += 1;
    }
    year
}

// --- Componentes do Design System de E-mails --------------------------------

/// Parágrafo de abertura (texto corrido logo abaixo do cabeçalho).
fn intro_paragraph(html: &str) -> String {
    format!(
        r#"<p style="margin:0;font-size:15px;line-height:1.65;color:{fg};">{html}</p>"#,
        fg = EMAIL_FG,
    )
}

/// Título de seção: rótulo pequeno, maiúsculo, na cor primária.
fn section_title(text: &str) -> String {
    format!(
        r#"<h2 style="margin:30px 0 12px;font-size:13px;line-height:1.4;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:{primary};">{text}</h2>"#,
        primary = EMAIL_PRIMARY,
    )
}

/// Caixa da senha: fundo `--secondary`, borda de destaque à esquerda e
/// valor em fonte mono para leitura/cópia fáceis. Escapa a senha.
fn password_box(password: &str) -> String {
    format!(
        r#"<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;background:{secondary};border:1px solid {border};border-left:4px solid {primary};border-radius:12px;">
  <tr>
    <td style="padding:18px 24px;">
      <p style="margin:0 0 6px;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:{muted_fg};">Sua senha</p>
      <p class="password-value" style="margin:0;font-family:Consolas,'Courier New',monospace;font-size:24px;line-height:1.3;font-weight:700;letter-spacing:2px;color:{fg};word-break:break-all;">{value}</p>
    </td>
  </tr>
</table>"#,
        secondary = EMAIL_SECONDARY,
        border = EMAIL_BORDER,
        primary = EMAIL_PRIMARY,
        muted_fg = EMAIL_MUTED_FG,
        fg = EMAIL_FG,
        value = escape_html(password),
    )
}

/// Lista de passos numerados: círculo primário com o número + texto.
fn steps_block(steps: &[&str]) -> String {
    let rows: Vec<String> = steps
        .iter()
        .enumerate()
        .map(|(index, step)| {
            format!(
                r#"<tr>
    <td valign="top" width="28" style="width:28px;padding:0 0 14px;">
      <span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:50%;background:{primary};color:#ffffff;font-size:13px;font-weight:700;">{number}</span>
    </td>
    <td valign="top" style="padding:2px 0 14px 14px;font-size:14px;line-height:1.55;color:{fg};">{step}</td>
  </tr>"#,
                primary = EMAIL_PRIMARY,
                fg = EMAIL_FG,
                number = index + 1,
            )
        })
        .collect();
    format!(
        r#"<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
{rows}
</table>"#,
        rows = rows.join("\n"),
    )
}

/// Aviso de segurança: caixa âmbar discreta (`--warning` do design system).
fn notice_block(text: &str) -> String {
    format!(
        r#"<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;background:{bg};border:1px solid {border};border-left:4px solid {warning};border-radius:12px;margin-top:28px;">
  <tr>
    <td style="padding:16px 20px;">
      <p style="margin:0 0 4px;font-size:12px;line-height:1.4;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:{warning};">Importante</p>
      <p style="margin:0;font-size:13px;line-height:1.55;color:{fg};">{text}</p>
    </td>
  </tr>
</table>"#,
        bg = EMAIL_WARNING_BG,
        border = EMAIL_WARNING_BORDER,
        warning = EMAIL_WARNING,
        fg = EMAIL_FG,
    )
}

/// Casca do e-mail: fundo `--background`, cartão de 600 px, cabeçalho em
/// gradiente (fallback sólido), faixa de destaque, corpo e rodapé da marca.
/// `preheader` é o texto oculto que os clientes exibem ao lado do assunto.
fn html_shell(
    title: &str,
    preheader: &str,
    heading: &str,
    subtitle: &str,
    body_html: &str,
) -> String {
    format!(
        r#"<!DOCTYPE html>
<html lang="pt-br">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>{title}</title>
<style>
  html, body {{ margin:0 !important; padding:0 !important; height:100% !important; width:100% !important; }}
  * {{ -ms-text-size-adjust:100%; -webkit-text-size-adjust:100%; }}
  table, td {{ mso-table-lspace:0 !important; mso-table-rspace:0 !important; border-collapse:collapse !important; }}
  @media only screen and (max-width:620px) {{
    .email-card {{ width:100% !important; max-width:100% !important; }}
    .email-pad {{ padding-left:24px !important; padding-right:24px !important; }}
    .email-title {{ font-size:23px !important; }}
    .password-value {{ font-size:20px !important; }}
  }}
</style>
</head>
<body style="margin:0;padding:0;background-color:{c_bg};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{c_bg}" style="width:100%;border-collapse:collapse;background-color:{c_bg};">
  <tr>
    <td align="center" style="padding:28px 16px 36px;">
      <table role="presentation" class="email-card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;background-color:{c_card};border:1px solid {c_border_soft};border-radius:16px;">
        <tr>
          <td class="email-pad" bgcolor="{c_header}" style="padding:38px 40px 34px;border-radius:15px 15px 0 0;background-color:{c_header};background:linear-gradient(135deg,{c_header} 0%,{c_primary} 100%);">
            <span style="display:inline-block;padding:6px 12px;border-radius:999px;border:1px solid rgba(139,232,207,0.45);background-color:rgba(255,255,255,0.08);font-size:11px;font-weight:700;letter-spacing:3px;color:{c_accent};">SIAC SISTEMAS</span>
            <h1 class="email-title" style="margin:18px 0 8px;font-size:26px;line-height:1.25;font-weight:700;color:#ffffff;">{heading}</h1>
            <p style="margin:0;font-size:14px;line-height:1.5;color:#cfe3ea;">{subtitle}</p>
          </td>
        </tr>
        <tr>
          <td style="height:4px;line-height:4px;font-size:0;background-color:{c_accent};background:linear-gradient(90deg,{c_accent} 0%,{c_primary} 100%);">&nbsp;</td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:34px 40px 12px;background-color:{c_card};">
{body_html}
          </td>
        </tr>
        <tr>
          <td class="email-pad" align="center" bgcolor="{c_muted}" style="padding:24px 40px 30px;border-top:1px solid {c_border_soft};border-radius:0 0 15px 15px;background-color:{c_muted};">
            <p style="margin:0 0 6px;font-size:11px;line-height:1.5;font-weight:700;letter-spacing:2px;color:{c_muted_fg};">SIAC SISTEMAS</p>
            <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:{c_muted_fg};">Mensagem gerada automaticamente pelo sistema <b>NewSiacDbManager</b>. Nenhuma ação é necessária.</p>
            <p style="margin:0;font-size:12px;line-height:1.6;color:{c_muted_fg};">© {year} SIAC Sistemas — Todos os direitos reservados.<br>
            Desenvolvido por <a href="https://www.siacsistemas.com.br" target="_blank" style="color:{c_primary};text-decoration:none;font-weight:600;">SIAC Sistemas</a> · www.siacsistemas.com.br · (62) 4005-8550</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>"#,
        title = title,
        preheader = preheader,
        heading = heading,
        subtitle = subtitle,
        body_html = body_html,
        year = current_year(),
        c_bg = EMAIL_BG,
        c_card = EMAIL_CARD,
        c_header = EMAIL_HEADER_START,
        c_primary = EMAIL_PRIMARY,
        c_accent = EMAIL_ACCENT,
        c_muted = EMAIL_MUTED,
        c_muted_fg = EMAIL_MUTED_FG,
        c_border_soft = EMAIL_BORDER_SOFT,
    )
}

/// E-mail enviado logo após definir/alterar a senha, já com a senha atual.
pub fn password_configured_email(recipient: &str, password: &str) -> AgendaEmail {
    let subject = "Sua senha da Agenda foi configurada — SIAC Sistemas";
    let body_html = [
        intro_paragraph(
            "A senha de acesso à Agenda do aplicativo <b>NewSiacDbManager</b> foi configurada com sucesso para este e-mail.",
        ),
        section_title("Sua senha"),
        password_box(password),
        section_title("Como utilizar"),
        steps_block(&[
            "Abra o <b>NewSiacDbManager</b> e acesse o menu <b>Agenda</b>.",
            "Informe a senha acima para desbloquear o módulo.",
            "Se esquecer a senha, use a opção <b>&ldquo;Esqueci minha senha&rdquo;</b> na tela de bloqueio — enviaremos este mesmo e-mail de recuperação.",
        ]),
        notice_block(
            "Se não foi você quem configurou esta senha, ignore este e-mail e avise o responsável pelo sistema. Nunca compartilhe sua senha com terceiros.",
        ),
    ]
    .join("\n");
    let text_body = format!(
        "SIAC SISTEMAS\nSenha da Agenda configurada\n\nA senha de acesso à Agenda do aplicativo NewSiacDbManager foi configurada com sucesso para este e-mail.\n\nSenha da Agenda: {password}\n\nComo utilizar:\n1. Abra o NewSiacDbManager e acesse o menu Agenda.\n2. Informe a senha acima para desbloquear o módulo.\n3. Se esquecer a senha, use \"Esqueci minha senha\" na tela de bloqueio.\n\nImportante: se não foi você quem configurou esta senha, ignore este e-mail e avise o responsável pelo sistema. Nunca compartilhe sua senha.\n\n© {year} SIAC Sistemas — Todos os direitos reservados.\nwww.siacsistemas.com.br · (62) 4005-8550",
        password = password,
        year = current_year(),
    );
    AgendaEmail {
        to: recipient.to_owned(),
        subject: subject.to_owned(),
        html_body: html_shell(
            "Senha da Agenda configurada — SIAC Sistemas",
            "Sua nova senha da Agenda já está disponível neste e-mail.",
            "Senha da Agenda configurada",
            "NewSiacDbManager · módulo Agenda",
            &body_html,
        ),
        text_body,
    }
}

/// E-mail de recuperação: reenvia a senha cadastrada ao e-mail de recuperação.
pub fn password_recovery_email(recipient: &str, password: &str) -> AgendaEmail {
    let subject = "Recuperação da sua senha da Agenda — SIAC Sistemas";
    let body_html = [
        intro_paragraph(
            "Você solicitou a recuperação da <b>senha de acesso à Agenda</b> do aplicativo <b>NewSiacDbManager</b>. Conforme solicitado, segue a senha cadastrada para este e-mail:",
        ),
        section_title("Sua senha"),
        password_box(password),
        section_title("Como utilizar"),
        steps_block(&[
            "Abra o <b>NewSiacDbManager</b> e acesse o menu <b>Agenda</b>.",
            "Informe a senha acima para desbloquear o módulo.",
            "Se quiser, altere a senha em <b>Agenda → Senha da Agenda</b> usando a senha atual.",
        ]),
        notice_block(
            "Se não foi você quem solicitou esta recuperação, ignore este e-mail e altere sua senha assim que possível. Nunca compartilhe sua senha com terceiros.",
        ),
    ]
    .join("\n");
    let text_body = format!(
        "SIAC SISTEMAS\nRecuperação de senha da Agenda\n\nVocê solicitou a recuperação da senha de acesso à Agenda do aplicativo NewSiacDbManager. Conforme solicitado, segue a senha cadastrada para este e-mail:\n\nSua senha da Agenda: {password}\n\nComo utilizar:\n1. Abra o NewSiacDbManager e acesse o menu Agenda.\n2. Informe a senha acima para desbloquear o módulo.\n3. Se quiser, altere a senha em Agenda → Senha da Agenda usando a senha atual.\n\nImportante: se não foi você quem solicitou esta recuperação, ignore este e-mail e altere sua senha assim que possível. Nunca compartilhe sua senha.\n\n© {year} SIAC Sistemas — Todos os direitos reservados.\nwww.siacsistemas.com.br · (62) 4005-8550",
        password = password,
        year = current_year(),
    );
    AgendaEmail {
        to: recipient.to_owned(),
        subject: subject.to_owned(),
        html_body: html_shell(
            "Recuperação de senha da Agenda — SIAC Sistemas",
            "Aqui está a senha cadastrada para o módulo Agenda.",
            "Recuperação de senha da Agenda",
            "NewSiacDbManager · módulo Agenda",
            &body_html,
        ),
        text_body,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn configured_email_carries_branding_copyright_and_password() {
        let email = password_configured_email("user@example.com", "s3nha!");
        assert!(email.html_body.contains("SIAC"));
        assert!(email.html_body.contains("SISTEMAS"));
        assert!(email.html_body.contains("s3nha!"));
        assert!(email.html_body.contains("Todos os direitos reservados"));
        assert!(email.html_body.contains(&current_year().to_string()));
        assert!(email.text_body.contains("s3nha!"));
        assert_eq!(email.to, "user@example.com");
    }

    #[test]
    fn recovery_email_escapes_html_in_password() {
        let email = password_recovery_email("user@example.com", "<b>x</b>");
        assert!(email.html_body.contains("&lt;b&gt;x&lt;/b&gt;"));
        assert!(!email.html_body.contains("<b>x</b>"));
        assert!(email.text_body.contains("<b>x</b>"));
    }

    #[test]
    fn emails_follow_modern_design_system_tokens() {
        for email in [
            password_configured_email("user@example.com", "s3nha!"),
            password_recovery_email("user@example.com", "s3nha!"),
        ] {
            let html = &email.html_body;
            // Tokens centrais derivados da paleta SIAC do app.
            assert!(html.contains(EMAIL_PRIMARY), "primary: {html}");
            assert!(html.contains(EMAIL_ACCENT), "accent: {html}");
            assert!(html.contains(EMAIL_BG), "background: {html}");
            // Cabeçalho em gradiente com fallback sólido + cartão responsivo.
            assert!(html.contains("linear-gradient(135deg,#24303d 0%,#006779 100%)"));
            assert!(html.contains("border-radius:16px"));
            assert!(html.contains("@media only screen and (max-width:620px)"));
            // Preheader oculto e caixa de senha com rótulo acessível.
            assert!(html.contains("mso-hide:all"));
            assert!(html.contains("Sua senha"));
            // Sem emoji de título do layout legado.
            assert!(!html.contains("🔐"));
            assert!(!html.contains("🔑"));
        }
    }

    #[test]
    fn current_year_is_sane() {
        assert!((2024..=2100).contains(&current_year()));
    }
}
