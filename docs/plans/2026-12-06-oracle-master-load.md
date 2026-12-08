# Oracle Master Load Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a hero-level button that force-refreshes all four Oracle information sections and reports complete or partial success.

**Architecture:** Reuse `useOracleInfoStore.loadAll` and its four existing independent loaders. Add an optional force argument to `loadAll`, expose the action from `OracleInfoPage`, and summarize per-section errors inline in the hero. The shared one-connection Oracle pool waits for available access, and sanitized Oracle diagnostics travel through typed application errors to the IPC boundary.

**Tech Stack:** React, TypeScript, Zustand, Vitest, Testing Library, Tauri IPC.

---

## Understanding

- The target page is `Informações Oracle`, with Instância, Tablespaces, Arquivos de dados, and Parâmetros Oracle tabs.
- The hero button will reload all four datasets whether their tabs are open or not.
- Each dataset remains independent; a failure in one does not cancel successful results from the others.
- Existing per-tab Atualizar buttons and automatic loading after Oracle connection remain.
- The master action is disabled without an Oracle connection or while any section query is in progress.
- The hero reports full success or lists the sections that failed; the affected tabs retain their detailed safe error messages.

## Assumptions and Constraints

- Each click forces a refresh, rather than only filling uncached datasets.
- Existing fixed, read-only IPC commands remain the only data source.
- The existing datafiles query has no row limit; the master action preserves that behavior.
- Oracle error feedback displays only driver error code/message; it never includes SQL, bind values, credentials, or the connection string.
- Local SQLite/DPAPI and input-validation errors keep their existing safe messages.
- No installer, schema, permission, or SQL changes are part of this feature;
  shared-pool and Oracle error propagation changes are included.
- Existing repository changes are preserved; no commit is made unless requested.

## Decision Log

| Decision | Alternative | Reason |
|---|---|---|
| Extend `loadAll(force = false)` and call `loadAll(true)` from the hero | Duplicate four calls in the page | Keeps orchestration and independent error handling in the store. |
| Continue all section loads and summarize partial failures inline in the hero | Stop at the first failure or use a transient toast | Other Oracle sections remain useful when one query lacks permission or fails; the summary remains visible while the user is on the page. |
| Keep automatic load on connect and per-tab refresh | Replace current loading paths | The master button supplements existing workflows. |
| Set Oracle pool acquisition to wait while retaining one connection | Increase pool size or let concurrent acquisition fail immediately | Prevents parallel Oracle commands from racing for the sole pool connection without creating extra database sessions. |
| Carry a structured Oracle diagnostic (`code`, sanitized `message`) through typed errors and IPC | Return raw driver errors or log-only details | Gives the user actionable Oracle diagnostics without exposing SQL or credentials. |

## Implementation Plan

### Task 1: Store force-refresh behavior

**Files:** `src/stores/oracle-info-store.ts`, `src/stores/oracle-info-store.test.ts`

1. Add a failing test that loads all sections once, then calls `loadAll(true)` and expects each existing Oracle command to be called again.
2. Run `npm run test:run -- src/stores/oracle-info-store.test.ts`; verify the new force-refresh expectation fails.
3. Add `force?: boolean` to `loadAll` and pass it to the four existing loaders.
4. Rerun the focused test and confirm it passes, including the independent-error cases.

### Task 2: Hero control and result feedback

**Files:** `src/features/dba/OracleInfoPage.tsx`, `src/app/App.test.tsx`

1. Add failing tests for the hero control: it force-refreshes all four datasets, reports full success, and summarizes partial failures without hiding successful results.
2. Run `npm run test:run -- src/app/App.test.tsx`; verify the new behavior fails before implementation.
3. Add the connected/loading-gated “Carregar tudo” button and call the store's `loadAll(true)`.
4. Report full or partial completion inline in the hero using only section names and safe messages.
5. Rerun focused tests, then the full frontend suite, lint, typecheck, and build.

### Task 3: Final verification

1. Run `npm run test:run`, `npm run lint`, `npm run typecheck`, and `npm run build`.
2. Do not generate an installer or commit changes.

### Task 4: Oracle pool and error diagnostics

**Files:** `src-tauri/src/infrastructure/oracle.rs`, `src-tauri/src/application/oracle.rs`, `src-tauri/src/application/dba.rs`, `src-tauri/src/application/oracle_info.rs`, `src-tauri/src/application/saved_oracle_connections.rs`, `src-tauri/src/lib.rs`, `src/infrastructure/tauri/errors.ts`, related tests.

1. Add failing tests for Oracle diagnostic sanitization, typed-error propagation, IPC serialization, and frontend display.
2. Set the shared pool get mode to wait while keeping `max_connections(1)` and the existing per-call timeout.
3. Extract only Oracle/ODPI error code and driver message, normalize control characters, cap message length, and avoid raw `Debug`/SQL output.
4. Preserve diagnostic details through Oracle, DBA, Oracle-info, and saved-connection application errors into an optional IPC diagnostic field.
5. Append the diagnostic to the existing localized frontend message and include section details in the master hero summary.
6. Run focused tests, the full frontend and Rust suites, lint, typecheck, build, and Clippy. Do not execute DDL/DML against a real Oracle database.

## Status

Implemented in `OracleInfoPage` and `oracle-info-store`: “Carregar tudo” forces
all four existing requests, reports complete or partial success in the hero, and
preserves per-tab error messages. The shared Oracle pool now waits for its
single connection, and Oracle driver diagnostics flow through typed errors and
IPC to the UI without SQL or credentials. Validation: 90 frontend tests and
59 Rust tests passed; one optional Oracle read-only integration test was
ignored. Clippy, lint, typecheck, frontend build, no-bundle Tauri build, and
dependency audit passed. No live Oracle integration or destructive operation
was run.
