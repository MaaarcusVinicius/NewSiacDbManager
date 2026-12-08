# DBA Oracle Users Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Adicionar uma rota filha “DBA Oracle” com a grade de usuários do legado e exclusão protegida por confirmação, incluindo encerramento opcional de sessões ativas.

**Architecture:** React/Tauri chama comandos Rust nomeados; o adapter Oracle existente executa consultas fixas, reutiliza o pool em memória, valida identificadores e registra auditoria local. Nenhum SQL ou DDL é aceito do WebView.

**Tech Stack:** Tauri 2, Rust 1.94, crate `oracle` 0.6.3, React 19, TypeScript, Vitest, Selenium/`tauri-driver`.

**Repo rule:** não executar `git add .`, `git commit` ou `git commit -a`. Deixar alterações unstaged.

---

### Task 1: Domínio e aplicação DBA

**Files:**
- Create: `src-tauri/src/application/dba.rs`
- Modify: `src-tauri/src/application/mod.rs`
- Test: `src-tauri/tests/dba_application.rs`

**Step 1: Write the failing test**

```rust
use new_siac_db_manager_lib::application::dba::{
    DbaApplicationError, DbaRepositoryError, DbaService, DbaUser, DropOracleUserRequest,
};

// fake repository with list_users = [user "ADMIN" with 2 sessions]
// test rejects "DROP USER x" as InvalidUsername
// test rejects unknown username as InvalidUsername
// test rejects request with active sessions and kill_sessions=false as ActiveSessions
// test delegates kill_sessions=true to repository and returns Ok(())
```

**Step 2: Run test to verify it fails**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo test --manifest-path src-tauri/Cargo.toml --test dba_application
```

Expected: compile failure because `application::dba` does not exist.

**Step 3: Write minimal implementation**

- `DbaUser` / `DbaSession` DTOs with `#[serde(rename_all = "camelCase")]`.
- `DropOracleUserRequest { username: String, kill_sessions: bool }`.
- `DbaRepositoryError` and `DbaApplicationError` typed enums.
- `DbaRepository` trait with `list_users()` and `drop_user(request)`.
- `DbaService::drop_user`: regex `^[A-Za-z][A-Za-z0-9_$#]{0,127}$`, uppercase, verify username exists in `list_users()`, reject active sessions when `kill_sessions == false`, delegate otherwise.

**Step 4: Run test to verify it passes**

Command from Step 2. Expected: 4 tests pass.

---

### Task 2: Adapter Oracle, consultas fixas e auditoria

**Files:**
- Modify: `src-tauri/src/infrastructure/oracle.rs`
- Test: `src-tauri/tests/dba_oracle.rs` (unit/SQL builders; live test remains ignored)

**Step 1: Write the failing test**

```rust
#[test]
fn builds_users_query_with_legacy_filter() {
    assert!(DBA_USERS_SQL.contains("DEFAULT_TABLESPACE = 'DADOS'"));
}

#[test]
fn builds_drop_statement_from_validated_uppercase_username() {
    assert_eq!(drop_user_sql("admin"), "DROP USER ADMIN CASCADE");
}
```

Run:

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Expected: FAIL because constants/functions do not exist.

**Step 2: Implement**

- Add fixed `DBA_USERS_SQL` reproducing legacy columns, without `DROP_USER` generated string, limited to 1000 rows.
- Add fixed `DBA_SESSIONS_SQL` from `V$SESSION`.
- Add fixed `TARGET_SESSIONS_SQL` with bind `:1` for username.
- Add fixed `CURRENT_SID_SQL` from `V$MYSTAT`.
- Implement `DbaRepository` for `OracleProductRepository` reusing its `pool`.
- `list_users`: two queries in `spawn_blocking`, group sessions by uppercase username.
- `drop_user`: re-query target sessions; if current SID is among them, return `CannotKillCurrentSession`; if sessions exist and `kill_sessions` is true, execute `ALTER SYSTEM DISCONNECT SESSION '<sid>,<serial>' IMMEDIATE` per numeric SID/serial; then `DROP USER <validated uppercase> CASCADE`.
- Add optional `with_audit_dir(PathBuf)` builder; append JSON line with timestamp, action, target, SIDs, outcome, no credentials.

**Step 3: Verify**

```powershell
$env:CARGO_TARGET_DIR='C:\Users\Requisito-pc\AppData\Local\Temp\opencode\siacdb-oracle-target-7d816f8819e14654827dd563aaffc4d2'
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
```

Expected: all pass, no Clippy warnings.

---

### Task 3: IPC commands, ACL and error mapping

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src-tauri/build.rs`
- Modify: `src-tauri/capabilities/default.json`
- Test: `src/infrastructure/tauri/errors.test.ts`

**Step 1: Write failing frontend test**

```ts
it("maps DBA errors to safe messages", () => {
  expect(normalizeIpcError({ code: "DBA_ACTIVE_SESSIONS" }))
    .toBe("O usuário possui sessões ativas. Encerre-as antes de excluir.");
});
```

Run: `npm run test:run -- src/infrastructure/tauri/errors.test.ts` — expected FAIL.

**Step 2: Implement**

- Add commands `get_dba_users` and `drop_oracle_user(username, kill_sessions)` in `lib.rs`.
- Map errors to codes: `DBA_NOT_CONNECTED`, `DBA_QUERY_FAILED`, `DBA_INVALID_USERNAME`, `DBA_ACTIVE_SESSIONS`, `DBA_CANNOT_KILL_CURRENT_SESSION`, `DBA_SESSION_NOT_FOUND`, `DBA_DROP_FAILED`, `DBA_KILL_SESSION_FAILED`.
- Add command names to `build.rs` `AppManifest::commands`.
- Add `allow-get-dba-users` and `allow-drop-oracle-user` to `capabilities/default.json`.
- Add safe messages to `src/infrastructure/tauri/errors.ts`.

**Step 3: Verify**

`npm run test:run -- src/infrastructure/tauri/errors.test.ts` — expected PASS.

---

### Task 4: Frontend route as submenu

**Files:**
- Modify: `src/app/routes.ts`
- Modify: `src/app/App.tsx`
- Modify: `src/components/layout/AppShell.tsx`
- Test: `src/components/layout/AppShell.test.tsx` (create if absent)

**Step 1: Write failing test**

```ts
it("renders DBA Oracle as a submenu under Conexão Oracle", () => {
  render(<AppShell activeView="oracle-dba" onNavigate={vi.fn()}>...</AppShell>);
  const submenu = screen.getByRole("button", { name: "DBA Oracle" });
  expect(submenu.className).toContain("pl-");
});
```

Run: `npm run test:run -- src/components/layout/AppShell.test.tsx` — expected FAIL.

**Step 2: Implement**

- Add route `{ id: "oracle-dba", label: "DBA Oracle", parentId: "oracle", eyebrow: "Dados / Oracle", icon: ShieldCheck }`.
- AppShell renders child routes indented after parent, with `aria-current` when active.
- App.tsx renders `<DbaUsersPage />` for `oracle-dba`.

**Step 3: Verify**

`npm run test:run -- src/components/layout/AppShell.test.tsx` — expected PASS.

---

### Task 5: DBA users page with trash icon and modals

**Files:**
- Create: `src/features/dba/DbaUsersPage.tsx`
- Create: `src/features/dba/DbaUsersPage.test.tsx`
- Create: `src/features/dba/components/ConfirmDialog.tsx`
- Modify: `src/infrastructure/tauri/commands.ts`

**Step 1: Write failing tests**

```ts
it("loads users and renders a trash action per row");
it("opens the irreversible confirmation modal before deleting");
it("opens the active-sessions modal when the user has sessions");
it("sends killSessions=true only after Sim, then reloads users");
it("does not call drop when Cancelar/Não is chosen");
```

Run: `npm run test:run -- src/features/dba/DbaUsersPage.test.tsx` — expected FAIL.

**Step 2: Implement**

- Add typed `DbaUser`, `DbaSession`, `getDbaUsers`, `dropOracleUser` to `commands.ts`.
- Page reads `connection` from `useOracleSessionStore`; loads users when connected and on manual refresh.
- Table columns: Usuário, Data Criação, Último Login, Dias Sem Login, Tamanho GB, Sessões, Ação.
- Trash button per row with `aria-label` containing username; selected row highlighted.
- First modal: irreversible warning; Cancelar / Excluir.
- If `activeSessions.length > 0`, second modal: sessions warning; Não / Sim.
- On success, reload users and close modal; on error, show safe message.

**Step 3: Verify**

`npm run test:run -- src/features/dba/DbaUsersPage.test.tsx` — expected PASS.

---

### Task 6: Docs, E2E, release build and run

**Files:**
- Modify: `README.md`
- Modify: `docs/architecture.md`
- Modify: `docs/security.md`
- Modify: `docs/legacy-migration-assessment.md`
- Modify: `tests/e2e/diagnostics.e2e.mjs`
- Rebuild: `src-tauri/target/release/bundle/nsis/NewSiacDbManager_0.1.0_x64-setup.exe`

**Steps:**

1. Update docs with new submenu, read-only query, guarded destructive flow, audit log and no arbitrary SQL.
2. Update E2E to open `Conexão Oracle`, verify the new heading, click the `DBA Oracle` submenu and assert the connection guard appears.
3. Run full gates:

```powershell
npm run test:run
npm run typecheck
npm run lint
npm run build
npm audit --audit-level=high
```

Rust gates with `CARGO_TARGET_DIR` as above: `cargo fmt --check`, `cargo test --all-targets --all-features`, `cargo clippy -- -D warnings`.

4. Run `npm run test:e2e`, then `npm run tauri:build`.
5. Start the release exe with Oracle Client on PATH and confirm PID is alive.
6. Do not commit; report exact evidence.

**Expected:** all gates pass, installer rebuilt, app running.
