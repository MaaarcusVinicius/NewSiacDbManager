-- Módulo Agenda (decisões D1/D2/D4 em NewAgenda/decisions.md):
-- dados no SQLite local; sem tabela de usuários/login; compromissos
-- profissionais e pessoais com horário livre (inicio/fim).

CREATE TABLE agenda_clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    birth_date TEXT,
    cpf TEXT,
    rg TEXT,
    cep TEXT,
    address TEXT,
    number TEXT,
    complement TEXT,
    district TEXT,
    city TEXT,
    uf TEXT,
    phone TEXT,
    phone2 TEXT,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE agenda_professionals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    specialty TEXT,
    contact TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE agenda_appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('professional', 'personal')),
    title TEXT,
    client_id INTEGER REFERENCES agenda_clients(id),
    professional_id INTEGER REFERENCES agenda_professionals(id),
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_agenda_appointments_starts_at
    ON agenda_appointments(starts_at);
CREATE INDEX idx_agenda_appointments_professional
    ON agenda_appointments(professional_id, starts_at, ends_at);
CREATE INDEX idx_agenda_appointments_client
    ON agenda_appointments(client_id);

-- Senha única do módulo Agenda (D2.1): apenas o hash (argon2), nunca texto claro.
-- Linha única (id = 1); password_hash NULL = senha não definida.
CREATE TABLE agenda_access (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    password_hash TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO agenda_access (id, password_hash) VALUES (1, NULL);
