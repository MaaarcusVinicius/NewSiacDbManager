# Saved Oracle Connections Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let a user explicitly save an Oracle username, password, and IPv4 in the local database, then choose a saved entry to connect automatically.

**Architecture:** SQLx/SQLite stores the exact Oracle username, canonical IPv4, and a per-user Windows DPAPI ciphertext blob. Rust alone decrypts credentials and connects through the existing Oracle service; the React/WebView receives summaries only. Save, connect-saved, list, and delete use named Tauri commands.

**Tech Stack:** Rust 1.94, Tauri 2, SQLx/SQLite, Windows DPAPI via `windows-sys`, React 19, TypeScript, Zustand, Vitest.

**Workspace note:** The NewSiacDbManager directory is untracked and the parent repository has unrelated staged changes. Work in the existing workspace; do not stage or commit paths.

---

### Task 1: DPAPI protection helper

**Files:**
- Create: `src-tauri/src/infrastructure/secret_protection.rs`
- Modify: `src-tauri/src/infrastructure/mod.rs`
- Modify: `src-tauri/Cargo.toml`
- Test: `src-tauri/src/infrastructure/secret_protection.rs`

**Step 1: Write failing tests**

Add Windows-only tests:

```rust
#[test]
fn dpapi_round_trip_returns_original_secret() {
    let protected = protect_secret(b"test-oracle-password").unwrap();
    assert_ne!(protected, b"test-oracle-password");
    assert_eq!(
        unprotect_secret(&protected).unwrap(),
        b"test-oracle-password"
    );
}

#[test]
fn rejects_malformed_ciphertext_without_plaintext_fallback() {
    assert!(unprotect_secret(b"not-a-dpapi-blob").is_err());
}
```

**Step 2: Run tests to verify RED**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo test --manifest-path src-tauri/Cargo.toml --lib secret_protection
```

Expected: compilation fails because the module/functions do not exist.

**Step 3: Implement**

- Add direct `windows-sys` dependency with the `Win32_Security_Cryptography` and `Win32_System_Memory` features.
- Call `CryptProtectData`/`CryptUnprotectData` with `CRYPTPROTECT_UI_FORBIDDEN`, current-user scope, and no UI.
- Copy output into an owned byte vector, free Windows-allocated output with `LocalFree`, and use zeroizing buffers where possible.
- On non-Windows targets, return an explicit unsupported-platform error; never store plaintext as fallback.
- Expose a small typed error enum that does not contain secret or raw Windows error text.

**Step 4: Run tests to verify GREEN**

Run the command from Step 2. Expected: both tests pass on Windows.

---

### Task 2: SQLite migration and saved-connection repository

**Files:**
- Create: `src-tauri/migrations/20261204000000_saved_oracle_connections.sql`
- Create: `src-tauri/src/infrastructure/saved_oracle_connections.rs`
- Modify: `src-tauri/src/infrastructure/sqlite.rs`
- Modify: `src-tauri/src/infrastructure/mod.rs`
- Test: `src-tauri/tests/saved_oracle_connections.rs`

**Step 1: Write failing repository tests**

Cover:
- migration creates the table and unique index;
- save then list returns username/IP but never ciphertext/password;
- saving the same exact username + canonical IPv4 updates the encrypted password instead of duplicating;
- usernames retain exact case/characters; IPv4 is canonicalized;
- delete removes only the requested ID and is repeat-safe;
- unavailable pool returns a typed storage error.

**Step 2: Run tests to verify RED**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo test --manifest-path src-tauri/Cargo.toml --test saved_oracle_connections
```

Expected: missing module/table/API failures.

**Step 3: Implement**

Create `saved_oracle_connections` with:

```sql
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
```

- Share the existing `SqlitePool`; run migrations exactly once before IPC commands become available.
- Set a finite SQLite busy timeout.
- Validate username length and IPv4 in Rust; preserve username exactly, canonicalize IPv4.
- DPAPI-protect before writing and only select the ciphertext for backend connect-by-ID.
- Use an atomic `INSERT ... ON CONFLICT(username, server_ip) DO UPDATE`.
- List only ID, username, IP, and timestamp; do not deserialize ciphertext in list results.

**Step 4: Verify**

Run the repository test command. Expected: all tests pass, including upsert and migration behavior.

---

### Task 3: Application service, Tauri commands, and race protection

**Files:**
- Create: `src-tauri/src/application/saved_oracle_connections.rs`
- Modify: `src-tauri/src/application/mod.rs`
- Modify: `src-tauri/src/lib.rs`
- Modify: `src-tauri/build.rs`
- Modify: `src-tauri/capabilities/default.json`
- Create: `src-tauri/permissions/autogenerated/list_saved_oracle_connections.toml`
- Create: `src-tauri/permissions/autogenerated/save_oracle_connection.toml`
- Create: `src-tauri/permissions/autogenerated/connect_saved_oracle_connection.toml`
- Create: `src-tauri/permissions/autogenerated/delete_saved_oracle_connection.toml`
- Test: `src-tauri/tests/saved_oracle_application.rs`

**Step 1: Write failing application tests**

Cover list/save/delete, DPAPI failure fail-closed, invalid IDs, safe error mapping, and that connect-by-ID decrypts and connects without serializing the password into the response.

**Step 2: Run tests to verify RED**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo test --manifest-path src-tauri/Cargo.toml --test saved_oracle_application
```

Expected: missing service/commands.

**Step 3: Implement**

- Add typed list/save/connect/delete requests, summaries, and safe application errors.
- Add backend-only `connect_saved_oracle_connection(id)`: load row, check protection version, DPAPI-unprotect, validate request, call existing `OracleService::connect`, and return only Oracle server version.
- Use a backend async operation gate around saved connect/delete; serialize all Oracle pool replacement, preserve the current pool until a replacement connects successfully.
- Configure bounded Easy Connect parameters: `connect_timeout=30sec`, `transport_connect_timeout=10sec`, no automatic retries.
- Upsert by exact username + canonical IPv4; map storage/DPAPI/Oracle failures to static IPC error codes.
- Audit no credentials, ciphertext, raw OCI/DPAPI details, or connection strings.
- Add named command allow-list and permissions.

**Step 4: Verify**

Run the integration test from Step 2, then:

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
```

---

### Task 4: Frontend commands and connection UI

**Files:**
- Modify: `src/infrastructure/tauri/commands.ts`
- Modify: `src/infrastructure/tauri/errors.ts`
- Modify: `src/infrastructure/tauri/errors.test.ts`
- Modify: `src/features/oracle/OracleProductsPage.tsx`
- Modify: `src/features/oracle/OracleProductsPage.test.tsx`
- Modify: `src/stores/oracle-session-store.ts`

**Step 1: Write failing UI tests**

Cover:
- save is explicit and does not connect;
- save clears the password field and reports that it did not connect;
- saved list exposes only username/IP summaries;
- selecting a saved connection fills username/IP and calls backend connect-by-ID (not `connectOracle` with plaintext);
- safe DPAPI failure message tells the user to enter and save the password again;
- removal asks confirmation and deletes the saved record only;
- connection failure keeps the saved entry available.

**Step 2: Run to verify RED**

```powershell
npm run test:run -- src/features/oracle/OracleProductsPage.test.tsx
```

Expected: missing wrappers and controls.

**Step 3: Implement**

- Add typed frontend interfaces and wrappers for the four named commands.
- Add **Salvar conexão** beside the manual connect button; require valid username, password, and IPv4. On success, clear the password and show “Conexão salva; nenhuma conexão foi iniciada”.
- Add a **Conexões salvas** list with an explicit button per entry labelled “Conectar como {username} — IP do servidor {IP}” and an independent remove icon. Clicking the connect button fills username/IP and invokes backend connect-by-ID immediately.
- Do not fetch/decrypt/render a saved password. Show “Senha salva com segurança” only as a stored-credential state; on DPAPI failure show that it cannot be read in this Windows profile and allow re-entry/save.
- Add remove control with a confirmation that deleting the saved entry does not disconnect an active Oracle session.
- Disable selection/removal while connecting; show “Não foi possível conectar; a conexão salva foi mantida” on failure.

**Step 4: Verify**

Run targeted UI tests, full Vitest, typecheck, and lint.

---

### Task 5: Documentation, final gates, build, and run

**Files:**
- Modify: `README.md`
- Modify: `docs/architecture.md`
- Modify: `docs/security.md`
- Modify: `docs/development.md`
- Modify: `tests/e2e/diagnostics.e2e.mjs`
- Rebuild: `src-tauri/target/release/bundle/nsis/NewSiacDbManager_0.1.0_x64-setup.exe`

**Steps:**

1. Document DPAPI scope, threat limits, SQLite schema, explicit save semantics, auto-connect, delete confirmation, and no secret logging.
2. E2E: open Oracle page, verify save/list labels, verify submenu/API surface without using live credentials.
3. Run full frontend tests, typecheck, lint, build, `npm audit --audit-level=high`, Rust fmt/tests/Clippy.
4. Build NSIS with Oracle Client on PATH and start the updated release application.
5. Verify the app process remains alive. Do not execute live Oracle writes or store real credentials as part of tests.

Expected: all automated checks pass, installer rebuilt, app starts, and no secrets appear in logs or source.

## Conclusão — 2026-12-04

- Migration/repositório SQLite, Windows DPAPI, aplicação/IPC e interface de conexões salvas foram implementados.
- 52 testes Vitest passaram; typecheck, ESLint, Vite build e `npm audit --audit-level=high` passaram (0 vulnerabilidades).
- Rust: 34 testes passaram, 1 teste live Oracle ficou ignorado por exigir uma conta autorizada; `cargo fmt --check` e Clippy all-targets passaram.
- E2E nativo passou; NSIS foi reconstruído em `src-tauri/target/release/bundle/nsis/NewSiacDbManager_0.1.0_x64-setup.exe`.
- Aplicativo atualizado foi iniciado a partir do target isolado para não interromper outra instância aberta.
- Nenhuma credencial real foi salva e nenhuma conexão Oracle real foi executada durante esta validação.

## Conclusão — 2026-12-04

- Implementação concluída; a feature paralela de Empresas Oracle foi preservada.
- Frontend: 52 Vitest tests passed, TypeScript, ESLint, Vite build and npm audit (0 vulnerabilities).
- Rust: 34 tests passed and 1 live Oracle integration test remained ignored because it requires an explicitly configured read-only account; fmt and Clippy passed.
- Native Tauri E2E passed; NSIS installer rebuilt; release app process verified running.
- No production Oracle credential was saved and no real Oracle login was executed as part of this feature validation.
