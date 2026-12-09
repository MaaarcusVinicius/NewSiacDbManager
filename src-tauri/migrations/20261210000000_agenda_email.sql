-- Agenda: e-mail de recuperação da senha do módulo (decisão do usuário,
-- 2026-12-09) + configuração SMTP p/ envio (KingHost, como no legado).
-- A senha da Agenda continua verificada pelo hash argon2; a cópia
-- recuperável fica cifrada com DPAPI (BLOB), descriptografada só no backend.

ALTER TABLE agenda_access ADD COLUMN recovery_email TEXT;
ALTER TABLE agenda_access ADD COLUMN recovery_password_enc BLOB;

CREATE TABLE agenda_smtp_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    host TEXT NOT NULL DEFAULT 'smtp.kinghost.net',
    port INTEGER NOT NULL DEFAULT 587,
    username TEXT NOT NULL DEFAULT 'cliente@siacsistemas.com.br',
    from_address TEXT NOT NULL DEFAULT 'cliente@siacsistemas.com.br',
    password_enc BLOB,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO agenda_smtp_config (id) VALUES (1);
