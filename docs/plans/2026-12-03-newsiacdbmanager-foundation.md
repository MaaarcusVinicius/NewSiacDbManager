# NewSiacDbManager Foundation Implementation Plan

**Goal:** Build a Windows-only Tauri 2 desktop foundation with React/TypeScript, a Rust Clean Architecture boundary, SQLite through SQLx, controlled IPC diagnostics, tests, and technical documentation.

**Architecture:** React is a presentation-only client of typed Tauri commands/events. Rust owns application orchestration, domain contracts, SQLite access, migrations, logging, and error mapping. The first migration contains no business tables; Oracle workflows and business behavior are explicitly outside this foundation.

**Tech Stack:** Rust stable MSVC, Tauri 2, Tokio, Serde, SQLx/SQLite, tracing; React, TypeScript strict, Vite, Tailwind CSS, shadcn/ui, Zustand, TanStack Query; Vitest, React Testing Library, Selenium with the official Tauri WebDriver.

---

## Decisions and constraints

1. Keep all project files under `C:\MyProjeto\SiacDBManager\NewSiacDbManager`.
2. The documented Go migration is historical proposal material; the requested Rust/Tauri stack is authoritative.
3. SQLite is accessible only through Rust. Do not register Tauri's SQL frontend plugin or expose arbitrary SQL through IPC.
4. No Oracle features, credentials, business entities, or business tables are implemented in this foundation.
5. Use Tauri's app-local-data directory for SQLite and its app-log directory for logs.
6. Only the diagnostic IPC command and backend-ready event are exposed initially.
7. Prefer a signed NSIS installer target; do not require MSI-only VBScript.
8. Use the existing Visual Studio Community 18 instance and install only MSVC x64/x86 tools and a current Windows SDK. Do not add optional/recommended workloads.
9. Keep existing staged/untracked repository changes untouched; do not run broad Git staging or cleanup commands.

## Implementation tasks

### Task 1: Prepare and verify the Windows toolchain

**Scope:** Add the minimal C++ build components to the existing VS 18 Community instance, install Rust stable for `x86_64-pc-windows-msvc`, and verify `rustc`, `cargo`, `cl.exe`, SDK, WebView2, and remaining disk space.

**Validation:** `rustc --version`, `cargo --version`, `rustup show`, `cl.exe` from the VS developer environment, SDK directory inspection, and `npm --version`.

### Task 2: Initialize the desktop workspace

**Files:** root npm/Vite/TypeScript/Tailwind/shadcn configuration; `src/`; `src-tauri/Cargo.toml`, `build.rs`, `tauri.conf.json`, capabilities, and entry points.

**Steps:** Create strict TypeScript and desktop-only Vite configuration; install stable compatible dependencies; configure Tauri 2 and a restrictive local-content CSP; configure minimal capabilities; install only shadcn components used by the initial screen.

**Validation:** `npm run typecheck`, `npm run build`, and `cargo check`.

### Task 3: Implement typed Rust layers and tests

**Files:** `src-tauri/src/domain/`, `application/`, `commands/`, `shared/`, and Rust unit tests.

**Steps:** Test the diagnostics use case and IPC error serialization first; add framework-independent diagnostic contracts; add the use case and controlled DTO; keep Tauri commands thin and return sanitized, typed errors.

**Validation:** `cargo test`, `cargo fmt --check`, and `cargo clippy --all-targets --all-features -- -D warnings`.

### Task 4: Add SQLite infrastructure and logging

**Files:** `src-tauri/src/infrastructure/`, `src-tauri/migrations/`, and database tests.

**Steps:** Test database initialization in a temporary directory first; implement a single SQLx pool under Rust infrastructure; resolve the production database path through Tauri; apply versioned migrations; run `SELECT 1`; create no business schema; write structured local logs without secrets.

**Validation:** Rust unit/integration tests; verify a fresh database contains no business tables and that migrations are idempotent.

### Task 5: Build the React desktop shell and IPC client

**Files:** `src/app/`, `src/components/`, `src/features/diagnostics/`, `src/infrastructure/tauri/`, `src/stores/`, `src/styles/`.

**Steps:** Add failing frontend tests for navigation, loading/error states, diagnostic rendering, and IPC error normalization; implement the Tauri command/event facade; add TanStack Query and Zustand providers/stores; create the initial Windows desktop shell and technical diagnostics screen.

**Validation:** `npm test -- --run`, `npm run typecheck`, and `npm run build`.

### Task 6: Validate native IPC and desktop UI

**Files:** `tests/e2e/diagnostics.e2e.mjs` and `tests/e2e/run.ps1`.

**Steps:** Add a desktop E2E smoke test that launches the built Tauri application through `tauri-driver`, verifies the initial screen, invokes diagnostics through the UI, and checks the returned backend/database status. Download EdgeDriver only from Microsoft's endpoint and verify its Authenticode signature before use.

**Validation:** Run the E2E test on Windows when the native driver is available; if driver provisioning is blocked, report the exact blocker and retain the reproducible test command.

### Task 7: Package and document the foundation

**Files:** project `README.md`, `docs/architecture.md`, `docs/development.md`, `docs/security.md`, and distribution configuration.

**Steps:** Document layers, IPC/error contracts, SQLite location/migrations, environment setup, development/build/test commands, security boundaries, installer format, and known legacy-analysis blockers.

**Validation:** Run all configured tests, type checking, linting, formatting, Clippy, production build, and NSIS installer build when the machine has enough disk space.
