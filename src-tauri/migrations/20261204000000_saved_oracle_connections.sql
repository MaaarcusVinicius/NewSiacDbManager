CREATE TABLE saved_oracle_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE BINARY,
    server_ip TEXT NOT NULL,
    protected_password BLOB NOT NULL,
    protection_version INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(username, server_ip)
);

CREATE INDEX idx_saved_oracle_connections_updated_at
    ON saved_oracle_connections(updated_at DESC);
