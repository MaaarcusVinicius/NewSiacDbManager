use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use oracle::pool::{GetMode, Pool, PoolBuilder};
use tokio::sync::{Mutex, RwLock};
use zeroize::Zeroizing;

use super::oracle_script::split_sql_statements;
use crate::application::company_operations::{
    COMPANY_OPERATION_CHANGE_CNPJ, COMPANY_OPERATION_DELETE_COMPANY, CompanyCnpjChangePreview,
    CompanyCnpjChangeResult, CompanyDeletionResult, CompanyDeletionValidation,
    CompanyOperationProgress, CompanyOperationProgressCallback, CompanyOperationTarget,
    CompanyOperationsRepository, CompanyOperationsRepositoryError, CompanyTransferPreview,
    CompanyTransferRequest, CompanyTransferResult, DatabaseConstraintInfo,
    DatabaseObjectOperationOutcome, DatabaseObjectsPreview, DatabaseObjectsProgress,
    DatabaseObjectsProgressCallback, DatabaseObjectsSetResult, DatabaseTriggerInfo,
    can_delete_company, cnpj_change_targets, company_deletion_targets, company_has_linked_records,
    digits_only, transfer_employees_sql, transfer_registrations_sql,
};
use crate::application::dba::{
    CreateOracleUserRequest, CreateOracleUserResult, DbaRepository, DbaRepositoryError, DbaSession,
    DbaUser, DropOracleUserRequest, KillOracleSessionRequest, OracleUserCreationProgress,
    normalize_username,
};
use crate::application::oracle::{
    ActiveProduct, CompanyFinancialMovement, CompanyFinancialMovementsFilter,
    CompanyFinancialMovementsPage, CompanySummary, DEFAULT_COMPANY_FINANCIAL_PAGE,
    DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE, FinancialAccountTypeFilter, FinancialCreditDeletionResult,
    FinancialDocumentIdMode, FinancialMovementAlteration, FinancialMovementWriteResult,
    FinancialPeriodDateType, FinancialStatusFilter, MAX_COMPANY_FINANCIAL_PAGE,
    MOVEMENT_SELECTION_ENTITIES, MovementCleanupAnalysis, MovementCleanupResult,
    MovementCleanupTable, MovementProtectedTablesResult, MovementSelectionAnalysis,
    MovementSelectionEntity, MovementSelectionTable, OracleConnectionInfo, OracleCredentials,
    OracleDiagnostic, OracleRepository, OracleRepositoryError, OracleSessionSnapshot,
    OracleSessionSnapshotError, is_effectively_protected_movement_table,
    is_protected_movement_table, merged_movement_protected_tables, normalize_movement_table_name,
    validate_session_snapshot,
};
use crate::application::oracle_info::{
    OracleDatafile, OracleInfoRepository, OracleInfoRepositoryError, OracleInstanceInfo,
    OracleParameter, TablespaceSummary,
};

const ACTIVE_PRODUCTS_PREVIEW_LIMIT: i32 = 50;
const DBA_USERS_LIMIT: i32 = 1000;
const DBA_SESSIONS_LIMIT: i32 = 1000;
const ORACLE_PORT: u16 = 1521;
const ORACLE_SERVICE: &str = "ORCL";
const ORACLE_POOL_MAX_CONNECTIONS: u32 = 1;
const ORACLE_OPERATION_TIMEOUT: Duration = Duration::from_secs(30);
const DATABASE_OBJECTS_PROGRESS_INTERVAL: Duration = Duration::from_millis(50);
const DBA_SESSION_CLEAR_POLL_INTERVAL: Duration = Duration::from_millis(500);
const ORACLE_POOL_GET_MODE: GetMode = GetMode::TimedWait(ORACLE_OPERATION_TIMEOUT);
static ORACLE_SESSION_GENERATION: AtomicU64 = AtomicU64::new(0);
const CREATE_USER_TEMPLATE: &str = include_str!("../../../src/Utils/auxUserOracle.txt");
const CREATE_USER_PLACEHOLDER: &str = ":vUsuario";
const CREATE_USER_EXISTS_SQL: &str = "SELECT COUNT(*) FROM ALL_USERS WHERE USERNAME = :1";
/// Current schema of the active session, read once at connection time and
/// kept in the active session snapshot (cleared on disconnect).
const CURRENT_SCHEMA_SQL: &str = "SELECT SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') FROM DUAL";
/// Movement-cleanup analysis: every table owned by the logged-in user
/// (`USER_TABLES` is scoped to the session user, so other schemas and
/// SYS/SYSTEM tables never appear). Only the table names are read here;
/// each deletable table's row count comes from a real `SELECT COUNT(*)`
/// (legacy `GerarSQLContagemTabelas`). `USER_TABLES.NUM_ROWS` is only an
/// optimizer estimate and is NULL/0 for tables without gathered statistics,
/// which hid every deletable table in the UI.
const MOVEMENT_CLEANUP_ANALYSIS_SQL: &str =
    "SELECT TABLE_NAME FROM USER_TABLES ORDER BY TABLE_NAME";

/// Builds the real row-count query for one validated table of the connected
/// schema. The identifier goes through the same Oracle allowlist used by the
/// cleanup and is double-quoted, so no SQL from the WebView or dictionary can
/// escape the statement.
fn movement_cleanup_count_sql(table_name: &str) -> Option<String> {
    let normalized = normalize_movement_table_name(table_name)?;
    Some(format!("SELECT COUNT(*) FROM \"{normalized}\""))
}
/// Ownership re-check before any cleanup DELETE: the name must be a table
/// owned by the logged-in user (`USER_TABLES` is scoped to the session
/// user — other schemas, SYS/SYSTEM and DBA views are never listed or
/// accepted here, and a same-named synonym in the user's schema cannot be
/// used to reach another schema's table).
const MOVEMENT_TABLE_OWNERSHIP_SQL: &str = "SELECT COUNT(*) FROM USER_TABLES WHERE TABLE_NAME = :1";

/// Dictionary discovery for the legacy company operations (FUNC 000004
/// trocar CNPJ / FUNC 000005 excluir empresa): every `(table, column)` of
/// the connected schema carrying a company reference. The application
/// module applies the legacy segment/exclusion rules to these rows; the
/// frontend never supplies identifiers.
const COMPANY_OPERATION_DISCOVERY_SQL: &str = "SELECT C.TABLE_NAME, C.COLUMN_NAME FROM USER_TAB_COLUMNS C WHERE C.COLUMN_NAME IN ('EMPRESA_ID', 'SIAC_EMPRESA_ID', 'EMPRESA_ALTERACAO', 'EMPRESA_USO') AND EXISTS (SELECT 1 FROM USER_TABLES T WHERE T.TABLE_NAME = C.TABLE_NAME) ORDER BY C.TABLE_NAME, C.COLUMN_NAME";
const COMPANY_EXISTS_SQL: &str = "SELECT COUNT(*) FROM EMPRESAS WHERE EMPRESA_ID = :1";
/// Destination-CNPJ existence compares digits only on both sides, so it
/// works whether `EMPRESAS.EMPRESA_ID` is stored numeric or masked.
const COMPANY_CNPJ_EXISTS_SQL: &str =
    "SELECT COUNT(*) FROM EMPRESAS WHERE REGEXP_REPLACE(TO_CHAR(EMPRESA_ID), '[^0-9]', '') = :1";
const COMPANY_DEFAULT_SQL: &str = "SELECT COUNT(*) FROM EMPRESA_PADRAO WHERE EMPRESA_ID = :1";
/// Legacy `ValidarEmpresaPadrao` picked the first other company without an
/// `ORDER BY`; the port keeps the first-row rule but makes it deterministic.
const COMPANY_DEFAULT_REPLACEMENT_SQL: &str =
    "SELECT EMPRESA_ID FROM EMPRESAS WHERE EMPRESA_ID <> :1 ORDER BY EMPRESA_ID";
const COMPANY_DEFAULT_REASSIGN_SQL: &str =
    "UPDATE EMPRESA_PADRAO SET EMPRESA_ID = :1 WHERE EMPRESA_ID = :2";
const COMPANY_REGISTRATIONS_COUNT_SQL: &str =
    "SELECT COUNT(*) FROM CADASTROS WHERE EMPRESA_ID = :1";
const COMPANY_EMPLOYEES_COUNT_SQL: &str = "SELECT COUNT(*) FROM FUNCIONARIOS WHERE EMPRESA_ID = :1";
/// Stock-transfer records reference the company through
/// `EMPRESA_ORIGEM`/`EMPRESA_DESTINO` (not `EMPRESA_ID`), so the company
/// deletion/CNPJ change never removes or rewrites them. The validation counts
/// records referencing the selected company and records already orphaned
/// (e.g. by a previous CNPJ change) to warn the user before deleting.
const COMPANY_STOCK_TRANSFER_REFERENCES_COUNT_SQL: &str = "SELECT COUNT(*) FROM TRANSFERENCIA_ESTOQUE T \
     WHERE :1 IN (T.EMPRESA_ORIGEM, T.EMPRESA_DESTINO) \
        OR (T.EMPRESA_ORIGEM IS NOT NULL AND NOT EXISTS (SELECT 1 FROM EMPRESAS E WHERE E.EMPRESA_ID = T.EMPRESA_ORIGEM)) \
        OR (T.EMPRESA_DESTINO IS NOT NULL AND NOT EXISTS (SELECT 1 FROM EMPRESAS E WHERE E.EMPRESA_ID = T.EMPRESA_DESTINO))";
/// Database-objects preview (FUNC 000007): objects of the connected schema
/// only (`USER_*` views), with current status, instead of the legacy
/// typed-username `DBA_CONSTRAINTS` lookup.
const DATABASE_TRIGGERS_SQL: &str =
    "SELECT TRIGGER_NAME, STATUS FROM USER_TRIGGERS ORDER BY TRIGGER_NAME";
const DATABASE_CONSTRAINTS_SQL: &str = "SELECT CONSTRAINT_NAME, TABLE_NAME, \
    CONSTRAINT_TYPE, STATUS FROM USER_CONSTRAINTS ORDER BY TABLE_NAME, CONSTRAINT_NAME";

fn oracle_error_diagnostic(error: &oracle::Error) -> OracleDiagnostic {
    let code = error
        .oci_code()
        .map(|code| format!("ORA-{:05}", code.unsigned_abs()))
        .or_else(|| {
            error
                .dpi_code()
                .map(|code| format!("DPI-{:04}", code.unsigned_abs()))
        });
    let message = error
        .db_error()
        .map(|db_error| db_error.message())
        .unwrap_or("Oracle client operation failed.");

    OracleDiagnostic::new(code, message)
}

fn company_operations_query_failed(error: &oracle::Error) -> CompanyOperationsRepositoryError {
    CompanyOperationsRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(error))
}

fn company_operations_write_failed(error: &oracle::Error) -> CompanyOperationsRepositoryError {
    CompanyOperationsRepositoryError::WriteFailedWithDiagnostic(oracle_error_diagnostic(error))
}

fn company_operations_query_failed_owned(error: oracle::Error) -> CompanyOperationsRepositoryError {
    company_operations_query_failed(&error)
}

fn company_operations_write_failed_owned(error: oracle::Error) -> CompanyOperationsRepositoryError {
    company_operations_write_failed(&error)
}

/// Counts rows for a single-bind `SELECT COUNT(*)` company-operations query.
/// The caller picks the error mapping (preview = query, execute = write) so
/// the original Oracle diagnostic is preserved either way (§6).
fn company_operation_count(
    connection: &oracle::Connection,
    sql: &str,
    company_id: &String,
    map_error: fn(oracle::Error) -> CompanyOperationsRepositoryError,
) -> Result<i64, CompanyOperationsRepositoryError> {
    connection
        .query_row_as::<i64>(sql, &[company_id])
        .map_err(map_error)
}

fn discover_company_operation_rows(
    connection: &oracle::Connection,
    map_error: fn(oracle::Error) -> CompanyOperationsRepositoryError,
) -> Result<Vec<(String, String)>, CompanyOperationsRepositoryError> {
    let rows = connection
        .query_as::<(String, String)>(COMPANY_OPERATION_DISCOVERY_SQL, &[])
        .map_err(map_error)?;
    let mut discovered = Vec::new();
    for row in rows {
        discovered.push(row.map_err(map_error)?);
    }
    Ok(discovered)
}

/// Validates a dictionary-discovered identifier before it is composed into
/// a statement: plain Oracle identifier, normalized uppercase (same
/// allowlist as the movement cleanup).
fn company_operation_identifier(value: &str) -> Option<String> {
    normalize_movement_table_name(value).filter(|normalized| normalized == value)
}

/// UPDATE for one discovered target of the CNPJ change. `EMPRESA_USO`
/// columns can still hold an orphan value from a previous execution that ran
/// before this column was included in the operation; besides matching the
/// origin value, the statement repoints orphan `EMPRESA_USO` references (not
/// present in `EMPRESAS.EMPRESA_ID`) to the new CNPJ.
fn cnpj_change_update_sql(target: &CompanyOperationTarget) -> String {
    if target.column_name == "EMPRESA_USO" {
        return format!(
            "UPDATE \"{}\" E SET \"EMPRESA_USO\" = :1 WHERE E.\"EMPRESA_USO\" = :2 OR (E.\"EMPRESA_USO\" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM \"EMPRESAS\" P WHERE P.\"EMPRESA_ID\" = E.\"EMPRESA_USO\"))",
            target.table_name
        );
    }
    format!(
        "UPDATE \"{}\" SET \"{}\" = :1 WHERE \"{}\" = :2",
        target.table_name, target.column_name, target.column_name
    )
}

fn company_delete_sql(target: &CompanyOperationTarget) -> String {
    format!(
        "DELETE FROM \"{}\" WHERE \"{}\" = :1",
        target.table_name, target.column_name
    )
}

fn trigger_set_sql(trigger_name: &str, enabled: bool) -> String {
    format!(
        "ALTER TRIGGER \"{}\" {}",
        trigger_name,
        if enabled { "ENABLE" } else { "DISABLE" }
    )
}

fn constraint_set_sql(table_name: &str, constraint_name: &str, enabled: bool) -> String {
    format!(
        "ALTER TABLE \"{}\" {} CONSTRAINT \"{}\"",
        table_name,
        if enabled { "ENABLE" } else { "DISABLE" },
        constraint_name
    )
}

/// Orders constraints so dependency-sensitive DDL succeeds: when disabling,
/// foreign keys (`R`) must be disabled before the parent keys (`P`/`U`) they
/// reference; when enabling, parent keys must be enabled first. The original
/// relative order is preserved within each group.
fn ordered_constraints_for_transition(
    constraints: &[DatabaseConstraintInfo],
    enabled: bool,
) -> Vec<&DatabaseConstraintInfo> {
    let (foreign_keys, other_constraints): (Vec<_>, Vec<_>) = constraints
        .iter()
        .partition(|constraint| constraint.constraint_type == "R");
    if enabled {
        other_constraints.into_iter().chain(foreign_keys).collect()
    } else {
        foreign_keys.into_iter().chain(other_constraints).collect()
    }
}

fn database_object_operation_outcome(
    kind: &str,
    name: &str,
    table_name: Option<&str>,
    outcome: Result<(), OracleDiagnostic>,
) -> DatabaseObjectOperationOutcome {
    match outcome {
        Ok(()) => DatabaseObjectOperationOutcome {
            kind: kind.to_owned(),
            name: name.to_owned(),
            table_name: table_name.map(str::to_owned),
            success: true,
            oracle_error: None,
        },
        Err(oracle_error) => DatabaseObjectOperationOutcome {
            kind: kind.to_owned(),
            name: name.to_owned(),
            table_name: table_name.map(str::to_owned),
            success: false,
            oracle_error: Some(oracle_error),
        },
    }
}

fn load_database_objects(
    connection: &oracle::Connection,
    map_error: fn(oracle::Error) -> CompanyOperationsRepositoryError,
) -> Result<DatabaseObjectsPreview, CompanyOperationsRepositoryError> {
    let trigger_rows = connection
        .query_as::<(String, String)>(DATABASE_TRIGGERS_SQL, &[])
        .map_err(map_error)?;
    let mut triggers = Vec::new();
    for row in trigger_rows {
        let (name, status) = row.map_err(map_error)?;
        if let Some(name) = company_operation_identifier(&name) {
            triggers.push(DatabaseTriggerInfo { name, status });
        }
    }

    let constraint_rows = connection
        .query_as::<(String, String, String, String)>(DATABASE_CONSTRAINTS_SQL, &[])
        .map_err(map_error)?;
    let mut constraints = Vec::new();
    for row in constraint_rows {
        let (name, table_name, constraint_type, status) = row.map_err(map_error)?;
        if let (Some(name), Some(table_name)) = (
            company_operation_identifier(&name),
            company_operation_identifier(&table_name),
        ) {
            constraints.push(DatabaseConstraintInfo {
                name,
                table_name,
                constraint_type,
                status,
            });
        }
    }

    Ok(DatabaseObjectsPreview {
        triggers,
        constraints,
    })
}

fn oracle_connect_string(server_ip: &str) -> String {
    format!(
        "//{server_ip}:{ORACLE_PORT}/{ORACLE_SERVICE}?connect_timeout=30sec&transport_connect_timeout=10sec&retry_count=0"
    )
}

// Pre-existing: `try_update` is stable since 1.95 while the crate declares
// MSRV 1.94, and current toolchains deprecate the older `fetch_update` name.
// Lint is allowed at this single site until the MSRV policy is revisited.
#[allow(clippy::incompatible_msrv)]
fn next_oracle_generation() -> Result<u64, OracleRepositoryError> {
    ORACLE_SESSION_GENERATION
        .try_update(Ordering::SeqCst, Ordering::SeqCst, |generation| {
            generation.checked_add(1)
        })
        .map(|previous| previous + 1)
        .map_err(|_| OracleRepositoryError::Unavailable)
}

fn make_connection_snapshot(
    username: String,
    schema: String,
    server_ip: String,
    server_version: String,
    generation: u64,
) -> OracleSessionSnapshot {
    OracleSessionSnapshot {
        username,
        schema,
        server_ip,
        port: ORACLE_PORT,
        service: ORACLE_SERVICE.to_owned(),
        generation,
        server_version,
    }
}

fn replace_active_session<T>(
    active_session: &mut Option<OracleSessionSnapshot>,
    candidate: Result<(T, OracleSessionSnapshot), OracleRepositoryError>,
) -> Result<(T, OracleSessionSnapshot), OracleRepositoryError> {
    let (resource, snapshot) = candidate?;
    *active_session = Some(snapshot.clone());
    Ok((resource, snapshot))
}

fn clear_active_session(active_session: &mut Option<OracleSessionSnapshot>) {
    *active_session = None;
}

fn drop_user_sql(username: &str) -> String {
    format!("DROP USER {} CASCADE", username.to_ascii_uppercase())
}

fn create_user_statements(username: &str) -> Result<Zeroizing<String>, DbaRepositoryError> {
    let username = normalize_username(username).ok_or(DbaRepositoryError::InvalidUsername)?;
    if !CREATE_USER_TEMPLATE.contains(CREATE_USER_PLACEHOLDER) {
        return Err(DbaRepositoryError::CreateUserTemplateInvalid);
    }

    let rendered = Zeroizing::new(CREATE_USER_TEMPLATE.replace(CREATE_USER_PLACEHOLDER, &username));
    let statements = split_sql_statements(&rendered)
        .map_err(|_| DbaRepositoryError::CreateUserTemplateInvalid)?;
    if rendered.contains(CREATE_USER_PLACEHOLDER) || statements.is_empty() {
        return Err(DbaRepositoryError::CreateUserTemplateInvalid);
    }

    Ok(rendered)
}

fn create_user_progress(
    completed_steps: u32,
    total_steps: u32,
    current_step: Option<u32>,
    outcome_unknown: bool,
    audit_failed: bool,
) -> OracleUserCreationProgress {
    OracleUserCreationProgress {
        completed_steps,
        total_steps,
        current_step,
        outcome_unknown,
        audit_failed,
    }
}

fn create_user_failure(
    diagnostic: Option<OracleDiagnostic>,
    progress: OracleUserCreationProgress,
) -> DbaRepositoryError {
    DbaRepositoryError::CreateUserFailed {
        diagnostic,
        progress,
    }
}

fn update_create_user_progress(
    progress: &std::sync::Mutex<OracleUserCreationProgress>,
    next: OracleUserCreationProgress,
) {
    if let Ok(mut current) = progress.lock() {
        *current = next;
    }
}

fn read_create_user_progress(
    progress: &std::sync::Mutex<OracleUserCreationProgress>,
    total_steps: u32,
) -> OracleUserCreationProgress {
    progress.lock().map_or_else(
        |_| create_user_progress(0, total_steps, Some(1), true, false),
        |current| current.clone(),
    )
}

fn disconnect_session_sql(sid: u32, serial: u32) -> String {
    format!("ALTER SYSTEM DISCONNECT SESSION '{sid},{serial}' IMMEDIATE")
}

/// `DROP USER ... CASCADE` pode remover milhares de objetos e levar horas em
/// bases grandes; o DDL aguarda a resposta do Oracle sem timeout de chamada,
/// enquanto as consultas e o encerramento de sessões mantêm o timeout finito.
fn drop_user_ddl_call_timeout() -> Option<Duration> {
    None
}

/// Limpeza da Movimentação pode remover milhões de linhas em transação; assim
/// como o `DROP USER`, aguarda a resposta do Oracle sem timeout de chamada e
/// restaura o timeout padrão antes de devolver a conexão ao pool.
fn movement_cleanup_call_timeout() -> Option<Duration> {
    None
}

/// A troca de CNPJ e a exclusão de empresa atualizam/excluem referências em
/// centenas de tabelas na mesma transação e podem levar horas em bases
/// grandes; depois de enviar o comando, aguardam a resposta do Oracle sem
/// timeout de chamada e restauram o timeout padrão ao devolver a conexão.
fn company_operation_write_call_timeout() -> Option<Duration> {
    None
}

/// Ativar/desativar triggers e constraints executa DDL que pode aguardar
/// locks ou validações longas em bases grandes; aguarda a resposta do Oracle
/// sem timeout de chamada e restaura o timeout padrão ao devolver a conexão.
fn database_objects_call_timeout() -> Option<Duration> {
    None
}

fn count_distinct_company_tables(targets: &[CompanyOperationTarget]) -> usize {
    let mut names: Vec<&str> = targets
        .iter()
        .map(|target| target.table_name.as_str())
        .collect();
    names.sort_unstable();
    names.dedup();
    names.len()
}

fn kill_session_sql(sid: u32, serial: u32) -> String {
    format!("ALTER SYSTEM KILL SESSION '{sid},{serial}' IMMEDIATE")
}

fn session_is_marked_for_kill(session: &DbaSession) -> bool {
    session
        .status
        .as_deref()
        .is_some_and(|status| status.eq_ignore_ascii_case("KILLED"))
}

fn session_disconnect_is_already_handled(diagnostic: &OracleDiagnostic) -> bool {
    matches!(diagnostic.code.as_deref(), Some("ORA-00030" | "ORA-00031"))
}

fn query_target_sessions(
    connection: &oracle::Connection,
    username: &str,
) -> Result<Vec<DbaSession>, DbaRepositoryError> {
    let session_rows = connection
        .query_as::<DbaSessionRow>(DBA_TARGET_SESSIONS_SQL, &[&username, &DBA_SESSIONS_LIMIT])
        .map_err(|error| {
            DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
        })?;

    let mut sessions = Vec::new();
    for row in session_rows {
        sessions.push(row.map(map_session).map_err(|error| {
            DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
        })?);
    }
    Ok(sessions)
}

fn validate_live_session(
    requested_sid: u32,
    requested_serial: u32,
    requested_username: &str,
    active_session: Option<(u32, u32, &str)>,
) -> Result<(), DbaRepositoryError> {
    let Some((active_sid, active_serial, active_username)) = active_session else {
        return Err(DbaRepositoryError::SessionNotFound);
    };

    if active_sid != requested_sid
        || active_serial != requested_serial
        || !active_username.eq_ignore_ascii_case(requested_username)
    {
        return Err(DbaRepositoryError::SessionNotFound);
    }

    Ok(())
}

fn ensure_not_current_session(target_sid: u32, current_sid: u32) -> Result<(), DbaRepositoryError> {
    if target_sid == current_sid {
        return Err(DbaRepositoryError::CannotKillCurrentSession);
    }

    Ok(())
}

const ACTIVE_PRODUCTS_SQL: &str = r#"
SELECT PRODUTO_ID, NOME_PRODUTO, CUSTO_COMPRA, PRECO
  FROM (
        SELECT P.PRODUTO_ID,
               P.NOME_PRODUTO,
               P.CUSTO_COMPRA,
               P.CUSTO_vENDA AS PRECO
          FROM PRODUTOS P
         WHERE P.ATIVO = 'S'
         ORDER BY PRODUTO_ID DESC
       )
 WHERE ROWNUM <= :1
"#;

const COMPANIES_SQL: &str = r#"
SELECT EMPRESA_ID, RAZAO_SOCIAL, FANTASIA, E.ATIVO,
      (SELECT COUNT(*) FROM CADASTROS C WHERE C.EMPRESA_ID = E.EMPRESA_ID) QTD_CADASTROS,
      (SELECT COUNT(*) FROM FUNCIONARIOS C WHERE C.EMPRESA_ID = E.EMPRESA_ID) QTD_FUNCIONARIOS,
      (SELECT COUNT(*) FROM FINANCEIRO F WHERE 1=1 AND F.EMPRESA_ID = E.EMPRESA_ID) QTD_FINANCEIRO_EMPRESA,
      (SELECT COUNT(*) FROM PRODUTOS PR, PRODUTOS_EMPRESAS PE WHERE PR.PRODUTO_ID = PE.PRODUTO_ID AND PE.EMPRESA_ID = E.EMPRESA_ID) QTD_PRODUTOS_EMPRESA,
      (SELECT NVL(TRUNC(SUM(ESTOQUE_ATUAL),4),0) FROM ESTOQUES ET WHERE 1=1 AND ET.EMPRESA_ID = E.EMPRESA_ID AND ET.ESTOQUE_ATUAL >0) QTD_ESTOQUE_EMPRESA
FROM EMPRESAS E
ORDER BY RAZAO_SOCIAL
"#;

// Read-only preview of FINANCEIRO for one company. Column set and ordering
// follow the legacy CarregarMovimentoFinanceiro (Classe.MovimentoFinanceiro.pas),
// with the legacy `(+)` outer join written as LEFT JOIN, the company bound
// as :1 and a hard row cap so no unbounded scan reaches the WebView.
//
// Legacy filters (FUNC 000014, spec 2026-12-09-financial-legacy-filters-spec):
// the frontend sends only typed enums/dates; this adapter derives fixed
// predicates from them. Bind positions are stable by construction:
// :1 = company, optional :2.. for account-type/status literals, then the
// period bounds (TO_DATE), and the final bind is always the row cap.
// Period semantics: `TRUNC(F.<col>) BETWEEN :ini AND :fim` (day comparison),
// matching the legacy `BETWEEN :ini AND :fim` on TDateTime midnight binds
// for DATE columns and including the final day if a column carries time.
const COMPANY_FINANCIAL_MOVEMENTS_SQL_HEAD: &str = r#"
SELECT EMPRESA_ID, TIPO_CONTA, TIPO_DOC, CADASTRO_ID, COMPL, CLIENTE,
       DOCUMENTO_ID, PEDIDO_ID, VLR_TITULO, STATUS,
       DT_CADASTRAMENTO, DT_EMISSAO, DT_VENCTO, DT_BAIXA, ROW_ID
  FROM (
        SELECT ROWNUM AS RN,
               EMPRESA_ID, TIPO_CONTA, TIPO_DOC, CADASTRO_ID, COMPL, CLIENTE,
               DOCUMENTO_ID, PEDIDO_ID, VLR_TITULO, STATUS,
               DT_CADASTRAMENTO, DT_EMISSAO, DT_VENCTO, DT_BAIXA, ROW_ID
          FROM (
                SELECT TO_CHAR(F.EMPRESA_ID) AS EMPRESA_ID,
               F.TIPO_CONTA,
               F.TIPO_DOC,
               TO_CHAR(F.CADASTRO_ID) AS CADASTRO_ID,
               TO_CHAR(F.COMPL_CADASTRO_ID) AS COMPL,
               NVL(NVL(C.FANTASIA, C.RAZAO_SOCIAL), 'CADASTRO NÃO ENCONTRADO') AS CLIENTE,
               TO_CHAR(F.DOCUMENTO_ID) AS DOCUMENTO_ID,
               TO_CHAR(F.PEDIDO_ID) AS PEDIDO_ID,
               TO_CHAR(F.VLR_TITULO, 'FM9999999999999990D00', 'NLS_NUMERIC_CHARACTERS=''.,''') AS VLR_TITULO,
               F.STATUS,
               TO_CHAR(TRUNC(F.DT_CADASTRAMENTO), 'DD/MM/YYYY') AS DT_CADASTRAMENTO,
               TO_CHAR(TRUNC(F.DT_EMISSAO), 'DD/MM/YYYY') AS DT_EMISSAO,
               TO_CHAR(TRUNC(F.DT_VENCTO), 'DD/MM/YYYY') AS DT_VENCTO,
               TO_CHAR(TRUNC(F.DT_BAIXA), 'DD/MM/YYYY') AS DT_BAIXA,
               ROWIDTOCHAR(F.ROWID) AS ROW_ID
          FROM FINANCEIRO F
          LEFT JOIN CADASTROS C
            ON C.CADASTRO_ID = F.CADASTRO_ID
           AND C.COMPL_CADASTRO_ID = F.COMPL_CADASTRO_ID
         WHERE F.EMPRESA_ID = :1
"#;

/// Total for the same filters as the paged preview. The `LEFT JOIN` is kept
/// so the count matches the rows the preview query can produce.
const COMPANY_FINANCIAL_MOVEMENTS_COUNT_SQL_HEAD: &str = r#"
SELECT COUNT(*) AS TOTAL_COUNT
  FROM FINANCEIRO F
  LEFT JOIN CADASTROS C
    ON C.CADASTRO_ID = F.CADASTRO_ID
   AND C.COMPL_CADASTRO_ID = F.COMPL_CADASTRO_ID
 WHERE F.EMPRESA_ID = :1
"#;

const COMPANY_FINANCIAL_MOVEMENTS_SQL_TAIL: &str = r#"
         ORDER BY F.DT_VENCTO, F.ROWID
        )
        )
 WHERE RN > PLACEHOLDER_OFFSET AND RN <= PLACEHOLDER_END
"#;

// Financial write statements compare EMPRESA_ID as text: the column is
// VARCHAR2(18) in the SIAC schema (company identifier with CNPJ mask), so
// wrapping the bind in TO_NUMBER makes Oracle raise ORA-01722.
const FINANCEIRO_ROW_LINKED_COUNT_SQL: &str =
    "SELECT COUNT(*) FROM FINANCEIRO F WHERE ROWIDTOCHAR(F.ROWID) = :1 AND F.EMPRESA_ID = :2";
const FINANCEIRO_FLUXO_DELETE_BY_FINANCEIRO_ROW_SQL: &str = "DELETE FROM FINANCEIRO_FLUXO WHERE EMPRESA_ID = :1 AND DOCUMENTO_ID IN (SELECT DOCUMENTO_ID FROM FINANCEIRO WHERE ROWIDTOCHAR(ROWID) = :2)";
const FINANCEIRO_DELETE_BY_ROW_SQL: &str =
    "DELETE FROM FINANCEIRO WHERE ROWIDTOCHAR(ROWID) = :1 AND EMPRESA_ID = :2";
const FINANCEIRO_CLEAR_ORDER_ID_SQL: &str =
    "UPDATE FINANCEIRO SET PEDIDO_ID = NULL WHERE ROWIDTOCHAR(ROWID) = :1 AND EMPRESA_ID = :2";
const FINANCEIRO_CLEAR_OUR_NUMBER_SQL: &str =
    "UPDATE FINANCEIRO SET NOSSO_NUMERO = NULL WHERE ROWIDTOCHAR(ROWID) = :1 AND EMPRESA_ID = :2";
const FINANCEIRO_DOCUMENT_ID_BY_ROW_SQL: &str = "SELECT TO_CHAR(DOCUMENTO_ID) FROM FINANCEIRO WHERE ROWIDTOCHAR(ROWID) = :1 AND EMPRESA_ID = :2";
const FINANCEIRO_SET_DOCUMENT_ID_BY_ROW_SQL: &str =
    "UPDATE FINANCEIRO SET DOCUMENTO_ID = :1 WHERE ROWIDTOCHAR(ROWID) = :2 AND EMPRESA_ID = :3";

const CREDITOS_COUNT_BY_COMPANY_SQL: &str =
    "SELECT COUNT(*) FROM CREDITOS C WHERE C.EMPRESA_ID = :1";
const CREDITOS_COUNT_BY_COMPANY_AND_PERIOD_SQL: &str = "SELECT COUNT(*) FROM CREDITOS C WHERE C.EMPRESA_ID = :1 AND TRUNC(C.DATA_CADASTRO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD')";
const CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_SQL: &str = "DELETE FROM CREDITOS_MOVIMENTOS_CEMITERIO M WHERE M.CREDITO_ID IN (SELECT C.CREDITO_ID FROM CREDITOS C WHERE C.EMPRESA_ID = :1)";
const CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_AND_PERIOD_SQL: &str = "DELETE FROM CREDITOS_MOVIMENTOS_CEMITERIO M WHERE M.CREDITO_ID IN (SELECT C.CREDITO_ID FROM CREDITOS C WHERE C.EMPRESA_ID = :1 AND TRUNC(C.DATA_CADASTRO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD'))";
const CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_SQL: &str = "DELETE FROM CREDITOS_MOVIMENTOS M WHERE M.CREDITO_ID IN (SELECT C.CREDITO_ID FROM CREDITOS C WHERE C.EMPRESA_ID = :1)";
const CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_AND_PERIOD_SQL: &str = "DELETE FROM CREDITOS_MOVIMENTOS M WHERE M.CREDITO_ID IN (SELECT C.CREDITO_ID FROM CREDITOS C WHERE C.EMPRESA_ID = :1 AND TRUNC(C.DATA_CADASTRO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD'))";
const CREDITOS_DELETE_BY_COMPANY_SQL: &str = "DELETE FROM CREDITOS C WHERE C.EMPRESA_ID = :1";
const CREDITOS_DELETE_BY_COMPANY_AND_PERIOD_SQL: &str = "DELETE FROM CREDITOS C WHERE C.EMPRESA_ID = :1 AND TRUNC(C.DATA_CADASTRO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD')";

/// Builds the fixed predicates + bind values shared by the paged preview
/// and its total count, so both always describe the same filtered set.
/// Predicates derive only from the typed enums (never from free text);
/// bind positions follow the order in which predicates are appended
/// (bind `:1` is always the company, prepended by the caller).
fn company_financial_movements_predicates(
    filter: &CompanyFinancialMovementsFilter,
) -> (Vec<String>, Vec<CompanyFinancialMovementBind>) {
    let mut predicates: Vec<String> = Vec::new();
    let mut binds: Vec<CompanyFinancialMovementBind> = Vec::new();

    let next_position = |binds: &Vec<CompanyFinancialMovementBind>| binds.len() + 2;

    match filter.account_type {
        FinancialAccountTypeFilter::All => {
            predicates.push("AND F.TIPO_CONTA IN ('CR','CP')".to_owned());
        }
        FinancialAccountTypeFilter::Receivable => {
            predicates.push("AND F.TIPO_CONTA = 'CR'".to_owned());
        }
        FinancialAccountTypeFilter::Payable => {
            predicates.push("AND F.TIPO_CONTA = 'CP'".to_owned());
        }
    }

    match filter.status {
        FinancialStatusFilter::All => {}
        FinancialStatusFilter::Open => {
            predicates.push("AND F.STATUS = 'A'".to_owned());
        }
        FinancialStatusFilter::SettledOrCancelled => {
            predicates.push("AND F.STATUS IN ('B','C')".to_owned());
        }
        FinancialStatusFilter::Discounted => {
            predicates.push("AND F.STATUS = 'D'".to_owned());
        }
        FinancialStatusFilter::Extended => {
            predicates.push("AND F.STATUS = 'P'".to_owned());
        }
    }

    if let Some(period) = &filter.period {
        let column = match period.date_type {
            FinancialPeriodDateType::Registration => "DT_CADASTRAMENTO",
            FinancialPeriodDateType::Issue => "DT_EMISSAO",
            FinancialPeriodDateType::Due => "DT_VENCTO",
            FinancialPeriodDateType::Settlement => "DT_BAIXA",
        };
        let start_position = next_position(&binds);
        let end_position = start_position + 1;
        predicates.push(format!(
            "AND TRUNC(F.{column}) BETWEEN TO_DATE(:{start_position}, 'YYYY-MM-DD') AND TO_DATE(:{end_position}, 'YYYY-MM-DD')"
        ));
        binds.push(CompanyFinancialMovementBind::Text(
            period.start_date.clone(),
        ));
        binds.push(CompanyFinancialMovementBind::Text(period.end_date.clone()));
    }

    (predicates, binds)
}

/// Builds the fixed SQL + bind values for one filtered page. The row
/// window (`RN > offset AND RN <= end`) is always the last two binds; the
/// service always sends a normalized filter, and the builder mirrors the
/// same defaults/clamps defensively.
fn company_financial_movements_query(
    filter: &CompanyFinancialMovementsFilter,
) -> (String, Vec<CompanyFinancialMovementBind>) {
    let (predicates, mut binds) = company_financial_movements_predicates(filter);

    let page = filter
        .page
        .unwrap_or(DEFAULT_COMPANY_FINANCIAL_PAGE)
        .clamp(1, MAX_COMPANY_FINANCIAL_PAGE);
    let page_size = filter
        .page_size
        .unwrap_or(DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE)
        .clamp(1, DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE);
    let offset = (page - 1) * page_size;
    let end = offset + page_size;
    let offset_position = binds.len() + 2;
    let end_position = offset_position + 1;
    binds.push(CompanyFinancialMovementBind::Limit(offset));
    binds.push(CompanyFinancialMovementBind::Limit(end));

    let mut sql = String::with_capacity(
        COMPANY_FINANCIAL_MOVEMENTS_SQL_HEAD.len()
            + predicates.iter().map(|p| p.len() + 1).sum::<usize>()
            + COMPANY_FINANCIAL_MOVEMENTS_SQL_TAIL.len(),
    );
    sql.push_str(COMPANY_FINANCIAL_MOVEMENTS_SQL_HEAD);
    for predicate in &predicates {
        sql.push_str(predicate);
        sql.push('\n');
    }
    sql.push_str(
        &COMPANY_FINANCIAL_MOVEMENTS_SQL_TAIL
            .replace("PLACEHOLDER_OFFSET", &format!(":{offset_position}"))
            .replace("PLACEHOLDER_END", &format!(":{end_position}")),
    );

    (sql, binds)
}

/// Builds the fixed SQL + bind values for the total of the same filtered
/// set (no pagination binds).
fn company_financial_movements_count_query(
    filter: &CompanyFinancialMovementsFilter,
) -> (String, Vec<CompanyFinancialMovementBind>) {
    let (predicates, binds) = company_financial_movements_predicates(filter);

    let mut sql = String::with_capacity(
        COMPANY_FINANCIAL_MOVEMENTS_COUNT_SQL_HEAD.len()
            + predicates.iter().map(|p| p.len() + 1).sum::<usize>(),
    );
    sql.push_str(COMPANY_FINANCIAL_MOVEMENTS_COUNT_SQL_HEAD);
    for predicate in &predicates {
        sql.push_str(predicate);
        sql.push('\n');
    }

    (sql, binds)
}

/// Owned text copies for the `Text` binds of a financial-movements query
/// (`Limit` binds reference the enum values directly).
fn company_financial_owned_text_binds(
    filter_binds: &[CompanyFinancialMovementBind],
) -> Vec<String> {
    filter_binds
        .iter()
        .map(|bind| match bind {
            CompanyFinancialMovementBind::Text(value) => value.clone(),
            CompanyFinancialMovementBind::Limit(_) => String::new(),
        })
        .collect()
}

/// Assembles the `ToSql` bind list for a financial-movements query: the
/// company id first (always bind `:1`), then each filter bind in order.
fn company_financial_movement_binds<'a>(
    company_id: &'a String,
    filter_binds: &'a [CompanyFinancialMovementBind],
    owned_text_binds: &'a [String],
) -> Vec<&'a dyn oracle::sql_type::ToSql> {
    let mut binds: Vec<&dyn oracle::sql_type::ToSql> = vec![company_id];
    for (bind, owned) in filter_binds.iter().zip(owned_text_binds.iter()) {
        match bind {
            CompanyFinancialMovementBind::Text(_) => binds.push(owned),
            CompanyFinancialMovementBind::Limit(value) => binds.push(value),
        }
    }
    binds
}

/// One bind value for the financial-movements query. The company id is
/// always bind `:1` and is prepended by the caller.
#[derive(Clone, Debug, PartialEq, Eq)]
enum CompanyFinancialMovementBind {
    Text(String),
    Limit(i32),
}

const DBA_USERS_SQL: &str = r#"
SELECT USERNAME, DT_CRIACAO, ULTIMO_LOGIN, DIAS_SEM_LOGIN, TAMANHO_GB
  FROM (
    SELECT C.USERNAME,
           TO_CHAR(TRUNC(C.CREATED), 'DD/MM/YYYY') AS DT_CRIACAO,
           TO_CHAR(TRUNC(C.LAST_LOGIN), 'DD/MM/YYYY') AS ULTIMO_LOGIN,
           TO_CHAR(TRUNC(SYSDATE) - TRUNC(C.LAST_LOGIN)) AS DIAS_SEM_LOGIN,
           NVL(S.TAMANHO_GB, 0) AS TAMANHO_GB
      FROM DBA_USERS C
      LEFT JOIN (
        SELECT OWNER, ROUND(SUM(BYTES) / 1024 / 1024 / 1024, 2) AS TAMANHO_GB
          FROM DBA_SEGMENTS
         GROUP BY OWNER
      ) S ON S.OWNER = C.USERNAME
     WHERE C.DEFAULT_TABLESPACE = 'DADOS'
     ORDER BY C.USERNAME
  )
 WHERE ROWNUM <= :1
"#;

const BACKUP_RESTORE_SCHEMAS_SQL: &str = r#"
SELECT C.USERNAME
  FROM DBA_USERS C
 WHERE C.DEFAULT_TABLESPACE NOT IN ('SYSTEM', 'SYSAUX')
   AND C.USER_ID BETWEEN 100 AND 700
 ORDER BY C.USERNAME
"#;

const BACKUP_RESTORE_TABLES_SQL: &str = r#"
SELECT TABLE_NAME FROM (
  SELECT TABLE_NAME
    FROM DBA_TABLES
   WHERE OWNER = :1
   ORDER BY TABLE_NAME
)
 WHERE ROWNUM <= 5000
"#;

const BACKUP_RESTORE_DIRECTORIES_SQL: &str = r#"
SELECT DIRECTORY_NAME, DIRECTORY_PATH
  FROM DBA_DIRECTORIES
 WHERE DIRECTORY_NAME = 'DATA_PUMP_DIR'
    OR DIRECTORY_NAME LIKE '%PUMP%'
 ORDER BY DIRECTORY_NAME
"#;

const DBA_SESSIONS_SQL: &str = r#"
SELECT SID, SERIAL, USERNAME, STATUS, OSUSER, MACHINE, TERMINAL, PROGRAM, MODULE, LOGON_TIME
  FROM (
    SELECT SID,
           SERIAL# AS SERIAL,
           USERNAME,
           STATUS,
           OSUSER,
           MACHINE,
           TERMINAL,
           PROGRAM,
           MODULE,
           TO_CHAR(LOGON_TIME, 'DD/MM/YYYY HH24:MI:SS') AS LOGON_TIME
      FROM V$SESSION
     WHERE USERNAME IS NOT NULL
     ORDER BY SID
  )
 WHERE ROWNUM <= :1
"#;

const DBA_TARGET_SESSIONS_SQL: &str = r#"
SELECT SID, SERIAL, USERNAME, STATUS, OSUSER, MACHINE, TERMINAL, PROGRAM, MODULE, LOGON_TIME
  FROM (
    SELECT SID,
           SERIAL# AS SERIAL,
           USERNAME,
           STATUS,
           OSUSER,
           MACHINE,
           TERMINAL,
           PROGRAM,
           MODULE,
           TO_CHAR(LOGON_TIME, 'DD/MM/YYYY HH24:MI:SS') AS LOGON_TIME
      FROM V$SESSION
     WHERE USERNAME = :1
     ORDER BY SID
  )
  WHERE ROWNUM <= :2
"#;

const DBA_SESSION_TO_KILL_SQL: &str = r#"
SELECT SID, SERIAL#, USERNAME
  FROM V$SESSION
 WHERE SID = :1
   AND SERIAL# = :2
   AND USERNAME = :3
"#;

const DBA_CURRENT_SID_SQL: &str = "SELECT SID FROM V$MYSTAT WHERE ROWNUM = 1";

const ORACLE_INSTANCE_INFO_SQL: &str = r#"
SELECT (SELECT NVL(BANNER_FULL, BANNER)
          FROM V$VERSION
         WHERE ROWNUM = 1) AS VERSION_BANNER,
       (SELECT GLOBAL_NAME
          FROM GLOBAL_NAME) AS GLOBAL_NAME,
       TO_CHAR(I.STARTUP_TIME, 'DD/MM/YYYY HH24:MI:SS') AS STARTUP_TIME,
       TO_CHAR(TRUNC(SYSDATE) - TRUNC(I.STARTUP_TIME), 'FM9999999990') AS DAYS_ONLINE
  FROM V$INSTANCE I
"#;

const ORACLE_TABLESPACE_SUMMARY_SQL: &str = r#"
WITH TOTAL_SPACE AS (
    SELECT TABLESPACE_NAME, SUM(BYTES) AS TOTAL_BYTES
      FROM DBA_DATA_FILES
     GROUP BY TABLESPACE_NAME
),
FREE_SPACE AS (
    SELECT TABLESPACE_NAME, SUM(BYTES) AS FREE_BYTES
      FROM DBA_FREE_SPACE
     GROUP BY TABLESPACE_NAME
)
SELECT T.TABLESPACE_NAME,
       TO_CHAR(ROUND(T.TOTAL_BYTES / (1024 * 1024), 2),
               'FM9999999999999990D00',
               'NLS_NUMERIC_CHARACTERS=''.,''') AS TOTAL_MB,
       TO_CHAR(ROUND((T.TOTAL_BYTES - NVL(F.FREE_BYTES, 0)) / (1024 * 1024), 2),
               'FM9999999999999990D00',
               'NLS_NUMERIC_CHARACTERS=''.,''') AS USED_MB,
       TO_CHAR(ROUND(NVL(F.FREE_BYTES, 0) / (1024 * 1024), 2),
               'FM9999999999999990D00',
               'NLS_NUMERIC_CHARACTERS=''.,''') AS FREE_MB,
       TO_CHAR(ROUND(
           CASE
               WHEN T.TOTAL_BYTES = 0 THEN 0
               ELSE ((T.TOTAL_BYTES - NVL(F.FREE_BYTES, 0)) / T.TOTAL_BYTES) * 100
           END, 2),
           'FM9999999999999990D00',
           'NLS_NUMERIC_CHARACTERS=''.,''') AS USED_PERCENT,
       TO_CHAR(ROUND(
           CASE
               WHEN T.TOTAL_BYTES = 0 THEN 0
               ELSE (NVL(F.FREE_BYTES, 0) / T.TOTAL_BYTES) * 100
           END, 2),
           'FM9999999999999990D00',
           'NLS_NUMERIC_CHARACTERS=''.,''') AS FREE_PERCENT
  FROM TOTAL_SPACE T
  LEFT JOIN FREE_SPACE F ON F.TABLESPACE_NAME = T.TABLESPACE_NAME
 ORDER BY T.TABLESPACE_NAME
"#;

const ORACLE_DATAFILES_SQL: &str = r#"
SELECT TABLESPACE_NAME,
       FILE_NAME,
       TO_CHAR(ROUND(BYTES / (1024 * 1024 * 1024), 2),
               'FM9999999999999990D00',
               'NLS_NUMERIC_CHARACTERS=''.,''') AS SIZE_GB,
       ONLINE_STATUS,
       AUTOEXTENSIBLE
  FROM DBA_DATA_FILES
 ORDER BY TABLESPACE_NAME, FILE_NAME
"#;

const ORACLE_PARAMETERS_SQL: &str = r#"
SELECT UPPER(PARAMETER) AS PARAMETER, VALUE
  FROM (
        SELECT 'open_cursors' AS PARAMETER, VALUE
          FROM V$PARAMETER
         WHERE NAME = 'open_cursors'
        UNION ALL
        SELECT 'processes', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'processes'
        UNION ALL
        SELECT NAME, VALUE
          FROM V$PARAMETER
         WHERE NAME = 'filesystemio_options'
        UNION ALL
        SELECT NAME, VALUE
          FROM V$PARAMETER
         WHERE NAME = 'disk_asynch_io'
        UNION ALL
        SELECT 'sessions', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'sessions'
        UNION ALL
        SELECT 'db_block_size', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'db_block_size'
        UNION ALL
        SELECT 'shared_pool_size', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'shared_pool_size'
        UNION ALL
        SELECT 'cursor_sharing', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'cursor_sharing'
        UNION ALL
        SELECT 'optimizer_mode', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'optimizer_mode'
        UNION ALL
        SELECT 'workarea_size_policy', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'workarea_size_policy'
        UNION ALL
        SELECT 'db_cache_size', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'db_cache_size'
        UNION ALL
        SELECT 'undo_tablespace', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'undo_tablespace'
        UNION ALL
        SELECT 'undo_management', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'undo_management'
        UNION ALL
        SELECT 'nls_date_format', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'nls_date_format'
        UNION ALL
        SELECT 'compatible', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'compatible'
        UNION ALL
        SELECT 'control_files', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'control_files'
        UNION ALL
        SELECT 'db_files', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'db_files'
        UNION ALL
        SELECT 'db_name', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'db_name'
        UNION ALL
        SELECT 'instance_name', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'instance_name'
        UNION ALL
        SELECT 'service_names', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'service_names'
        UNION ALL
        SELECT 'log_buffer', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'log_buffer'
        UNION ALL
        SELECT 'archive_lag_target', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'archive_lag_target'
        UNION ALL
        SELECT 'audit_trail', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'audit_trail'
        UNION ALL
        SELECT 'remote_login_passwordfile', VALUE
          FROM V$PARAMETER
         WHERE NAME = 'remote_login_passwordfile'
        UNION ALL
        SELECT 'log_mode', LOG_MODE
          FROM GV$DATABASE
        UNION ALL
        SELECT 'pasta DpDump', DIRECTORY_PATH AS VALUE
          FROM DBA_DIRECTORIES
         WHERE DIRECTORY_NAME = 'DATA_PUMP_DIR'
            OR DIRECTORY_NAME LIKE '%PUMP%'
        UNION ALL
        SELECT T.PARAMETER, T.VALUE
          FROM NLS_DATABASE_PARAMETERS T
        UNION ALL
        SELECT DIRECTORY_NAME AS PARAMETER, DIRECTORY_PATH
          FROM ALL_DIRECTORIES
        UNION ALL
        SELECT '0_INSTALL_ORACLE' AS PARAMETER,
               TO_CHAR(CREATED, 'DD/MM/YYYY HH24:MI:SS')
          FROM V$DATABASE
        UNION ALL
        SELECT '0_PLATAFORM' AS PARAMETER, PLATFORM_NAME
          FROM V$DATABASE
        UNION ALL
        SELECT NAME AS PARAMETER,
               VALUE / 1024 / 1024 / 1024 || ' GB' AS VALUE
          FROM V$PARAMETER
         WHERE NAME IN (
               'memory_max_target',
               'memory_target',
               'sga_max_size',
               'sga_target',
               'pga_aggregate_limit',
               'pga_aggregate_target'
         )
        ORDER BY 1
       )
 ORDER BY PARAMETER
"#;

type DbaUserRow = (
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

type CompanySummaryRow = (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

type CompanyFinancialMovementRow = (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

type DbaSessionRow = (
    u32,
    u32,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

type OracleInstanceInfoRow = (String, String, String, String);
type TablespaceSummaryRow = (String, String, String, String, String, String);
type OracleDatafileRow = (String, String, String, String, String);
type OracleParameterRow = (String, Option<String>);

fn map_session(row: DbaSessionRow) -> DbaSession {
    let (sid, serial, username, status, os_user, machine, terminal, program, module, logon_time) =
        row;

    DbaSession {
        sid,
        serial,
        username,
        status,
        os_user,
        machine,
        terminal,
        program,
        module,
        logon_time,
    }
}

/// Stateful, process-local Oracle connection pool.
///
/// The UI sends only connection settings; this adapter never accepts SQL from
/// the WebView. Credentials live in the driver pool's process memory only.
#[derive(Clone)]
pub struct OracleProductRepository {
    pool: Arc<RwLock<Option<Pool>>>,
    active_session: Arc<RwLock<Option<OracleSessionSnapshot>>>,
    connection_gate: Arc<Mutex<()>>,
    user_creation_gate: Arc<Mutex<()>>,
    movement_cleanup_gate: Arc<Mutex<()>>,
    audit_dir: Option<PathBuf>,
    /// Session-custom protected tables (legacy “Add Lista Protegida”):
    /// in memory only, cleared on every successful connect/disconnect.
    /// The fixed reserved list (`PROTECTED_MOVEMENT_TABLES`) is separate
    /// and can never be changed through this list.
    custom_protected_tables: Arc<RwLock<Vec<String>>>,
    /// Reserved tables whose protection the operator suspended for this
    /// session only (legacy protected-grid double-click). In memory only,
    /// cleared on every successful connect/disconnect, which restores the
    /// full fixed protection. Suspended tables are deletable; every other
    /// reserved table stays protected.
    suspended_reserved_tables: Arc<RwLock<Vec<String>>>,
}

impl OracleProductRepository {
    pub fn new() -> Self {
        Self {
            pool: Arc::new(RwLock::new(None)),
            active_session: Arc::new(RwLock::new(None)),
            connection_gate: Arc::new(Mutex::new(())),
            user_creation_gate: Arc::new(Mutex::new(())),
            movement_cleanup_gate: Arc::new(Mutex::new(())),
            audit_dir: None,
            custom_protected_tables: Arc::new(RwLock::new(Vec::new())),
            suspended_reserved_tables: Arc::new(RwLock::new(Vec::new())),
        }
    }

    async fn custom_protected_tables_snapshot(&self) -> Vec<String> {
        self.custom_protected_tables.read().await.clone()
    }

    async fn clear_custom_protected_tables(&self) {
        self.custom_protected_tables.write().await.clear();
    }

    async fn suspended_reserved_tables_snapshot(&self) -> Vec<String> {
        self.suspended_reserved_tables.read().await.clone()
    }

    async fn clear_suspended_reserved_tables(&self) {
        self.suspended_reserved_tables.write().await.clear();
    }

    async fn oracle_pool_is_connected(&self) -> bool {
        self.pool.read().await.is_some()
    }

    pub fn with_audit_dir(mut self, audit_dir: PathBuf) -> Self {
        self.audit_dir = Some(audit_dir);
        self
    }

    pub fn audit_dir(&self) -> Option<PathBuf> {
        self.audit_dir.clone()
    }

    fn append_financial_audit(
        &self,
        action: &str,
        company_id: &str,
        row_ids: &[&str],
        affected_count: usize,
        outcome: &str,
    ) {
        let Some(audit_dir) = &self.audit_dir else {
            return;
        };

        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let entry = serde_json::json!({
            "timestampUnix": timestamp,
            "action": action,
            "companyId": company_id,
            "targetCount": row_ids.len(),
            "affectedCount": affected_count,
            "outcome": outcome,
        });

        let write = (|| -> std::io::Result<()> {
            std::fs::create_dir_all(audit_dir)?;
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(audit_dir.join("financial-audit.jsonl"))?;
            use std::io::Write;
            writeln!(file, "{entry}")
        })();

        if let Err(error) = write {
            tracing::warn!(%error, "Could not append the financial audit entry");
        }
    }

    fn append_company_operations_audit(
        &self,
        action: &str,
        origin_company_id: &str,
        destination_company_id: Option<&str>,
        target_count: usize,
        affected_count: i64,
        outcome: &str,
    ) {
        let Some(audit_dir) = &self.audit_dir else {
            return;
        };

        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let mut entry = serde_json::json!({
            "timestampUnix": timestamp,
            "action": action,
            "originCompanyId": origin_company_id,
            "targetCount": target_count,
            "affectedCount": affected_count,
            "outcome": outcome,
        });
        if let Some(destination_company_id) = destination_company_id
            && let Some(object) = entry.as_object_mut()
        {
            object.insert(
                "destinationCompanyId".to_owned(),
                serde_json::Value::String(destination_company_id.to_owned()),
            );
        }

        let write = (|| -> std::io::Result<()> {
            std::fs::create_dir_all(audit_dir)?;
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(audit_dir.join("company-operations-audit.jsonl"))?;
            use std::io::Write;
            writeln!(file, "{entry}")
        })();

        if let Err(error) = write {
            tracing::warn!(%error, "Could not append the company operations audit entry");
        }
    }

    fn append_audit(&self, action: &str, target: &str, sids: &[u32], outcome: &str) {
        let Some(audit_dir) = &self.audit_dir else {
            return;
        };

        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let entry = serde_json::json!({
            "timestampUnix": timestamp,
            "action": action,
            "target": target,
            "sids": sids,
            "outcome": outcome,
        });

        let write = (|| -> std::io::Result<()> {
            std::fs::create_dir_all(audit_dir)?;
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(audit_dir.join("dba-audit.jsonl"))?;
            use std::io::Write;
            writeln!(file, "{entry}")
        })();

        if let Err(error) = write {
            tracing::warn!(%error, "Could not append the DBA audit entry");
        }
    }

    pub async fn list_backup_restore_schemas(&self) -> Result<Vec<String>, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(String,)>(BACKUP_RESTORE_SCHEMAS_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            rows.map(|row| {
                row.map(|(username,)| username).map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })
            })
            .collect()
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    pub async fn list_backup_restore_tables(
        &self,
        schema: &str,
    ) -> Result<Vec<String>, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let schema = schema.to_owned();

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(String,)>(BACKUP_RESTORE_TABLES_SQL, &[&schema])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            rows.map(|row| {
                row.map(|(table_name,)| table_name).map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })
            })
            .collect()
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    pub async fn list_backup_restore_directories(
        &self,
    ) -> Result<Vec<crate::application::backup_restore::OracleDirectoryOption>, OracleRepositoryError>
    {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(String, String)>(BACKUP_RESTORE_DIRECTORIES_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            rows.map(|row| {
                row.map(|(directory_name, directory_path)| {
                    crate::application::backup_restore::OracleDirectoryOption {
                        directory_name,
                        directory_path,
                    }
                })
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })
            })
            .collect()
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    fn append_user_creation_audit(
        &self,
        username: &str,
        step: Option<u32>,
        total_steps: u32,
        outcome: &str,
    ) -> std::io::Result<()> {
        let audit_dir = self.audit_dir.as_ref().ok_or_else(|| {
            std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "DBA audit directory is unavailable",
            )
        })?;
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let entry = serde_json::json!({
            "timestampUnix": timestamp,
            "action": "create_user",
            "target": username,
            "step": step,
            "totalSteps": total_steps,
            "outcome": outcome,
        });

        std::fs::create_dir_all(audit_dir)?;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(audit_dir.join("dba-audit.jsonl"))?;
        use std::io::Write;
        writeln!(file, "{entry}")
    }
}

impl Default for OracleProductRepository {
    fn default() -> Self {
        Self::new()
    }
}

impl OracleRepository for OracleProductRepository {
    async fn connect(
        &self,
        credentials: OracleCredentials,
    ) -> Result<OracleConnectionInfo, OracleRepositoryError> {
        let _connection_operation = self.connection_gate.lock().await;
        let (username, password, server_ip) = credentials.into_parts();
        let username_for_snapshot = username.clone();
        let server_ip_for_snapshot = server_ip.clone();
        let connect_result = tokio::task::spawn_blocking(move || {
            let connect_string = oracle_connect_string(&server_ip);
            let mut builder = PoolBuilder::new(username, password.to_string(), connect_string);
            builder.max_connections(ORACLE_POOL_MAX_CONNECTIONS);
            builder.get_mode(ORACLE_POOL_GET_MODE);

            let pool = builder.build().map_err(|error| {
                OracleRepositoryError::UnavailableWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::UnavailableWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT))
                .map_err(|error| {
                    OracleRepositoryError::UnavailableWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;
            let (version, _) = connection.server_version().map_err(|error| {
                OracleRepositoryError::UnavailableWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            let schema = connection
                .query_row_as::<String>(CURRENT_SCHEMA_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::UnavailableWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            drop(connection);
            Ok::<_, OracleRepositoryError>((pool, version.to_string(), schema))
        })
        .await
        .map_err(|_| OracleRepositoryError::Unavailable)?;
        let mut pool_state = self.pool.write().await;
        let mut active_session = self.active_session.write().await;
        let candidate = match connect_result {
            Ok((pool, server_version, schema)) => next_oracle_generation().map(|generation| {
                (
                    pool,
                    make_connection_snapshot(
                        username_for_snapshot,
                        schema,
                        server_ip_for_snapshot,
                        server_version,
                        generation,
                    ),
                )
            }),
            Err(error) => Err(error),
        };
        let (pool, snapshot) = replace_active_session(&mut active_session, candidate)?;
        let previous_pool = pool_state.replace(pool);
        drop(active_session);
        drop(pool_state);
        drop(previous_pool);
        // A new Oracle session starts with no custom protected tables and
        // no suspended reserved ones; a failed connect (early return
        // above) keeps the previous session state.
        self.clear_custom_protected_tables().await;
        self.clear_suspended_reserved_tables().await;

        Ok(snapshot)
    }

    async fn disconnect(&self) -> Result<(), OracleRepositoryError> {
        let _connection_operation = self.connection_gate.lock().await;
        let mut pool_state = self.pool.write().await;
        let mut active_session = self.active_session.write().await;
        clear_active_session(&mut active_session);
        self.clear_custom_protected_tables().await;
        self.clear_suspended_reserved_tables().await;
        let _ = next_oracle_generation();
        let pool = pool_state.take();
        drop(active_session);
        drop(pool_state);
        if let Some(pool) = pool {
            tokio::task::spawn_blocking(move || drop(pool))
                .await
                .map_err(|_| OracleRepositoryError::Unavailable)?;
        }

        Ok(())
    }

    async fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> Result<OracleSessionSnapshot, OracleSessionSnapshotError> {
        let _connection_operation = self.connection_gate.lock().await;
        let active_session = self.active_session.read().await;
        validate_session_snapshot(active_session.as_ref(), expected_generation)
    }

    async fn list_active_products(&self) -> Result<Vec<ActiveProduct>, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(
                    Option<String>,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                )>(ACTIVE_PRODUCTS_SQL, &[&ACTIVE_PRODUCTS_PREVIEW_LIMIT])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            rows.map(|row| {
                let (product_id, name, purchase_cost, price) = row.map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

                Ok(ActiveProduct {
                    product_id,
                    name,
                    purchase_cost,
                    price,
                })
            })
            .collect()
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    async fn list_companies(&self) -> Result<Vec<CompanySummary>, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<CompanySummaryRow>(COMPANIES_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            rows.map(|row| {
                let (
                    company_id,
                    legal_name,
                    trade_name,
                    active,
                    registration_count,
                    employee_count,
                    financial_count,
                    product_count,
                    stock_quantity,
                ) = row.map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

                Ok(CompanySummary {
                    company_id,
                    active,
                    legal_name,
                    trade_name,
                    employee_count,
                    registration_count,
                    financial_count,
                    product_count,
                    stock_quantity,
                })
            })
            .collect()
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    async fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> Result<CompanyFinancialMovementsPage, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let page = filter.page.unwrap_or(DEFAULT_COMPANY_FINANCIAL_PAGE);
            let page_size = filter
                .page_size
                .unwrap_or(DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE);

            let (count_sql, count_filter_binds) = company_financial_movements_count_query(&filter);
            let count_owned_text_binds = company_financial_owned_text_binds(&count_filter_binds);
            let count_binds = company_financial_movement_binds(
                &company_id,
                &count_filter_binds,
                &count_owned_text_binds,
            );
            let total_count = connection
                .query_row_as::<i64>(&count_sql, &count_binds[..])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let (sql, filter_binds) = company_financial_movements_query(&filter);
            let owned_text_binds = company_financial_owned_text_binds(&filter_binds);
            let binds =
                company_financial_movement_binds(&company_id, &filter_binds, &owned_text_binds);

            let rows = connection
                .query_as::<CompanyFinancialMovementRow>(&sql, &binds[..])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let items = rows
                .map(|row| {
                    let (
                        company_id,
                        account_type,
                        document_type,
                        registration_id,
                        complement_id,
                        client_name,
                        document_id,
                        order_id,
                        title_value,
                        status,
                        registration_date,
                        issue_date,
                        due_date,
                        settlement_date,
                        row_id,
                    ) = row.map_err(|error| {
                        OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                            &error,
                        ))
                    })?;

                    Ok(CompanyFinancialMovement {
                        company_id,
                        account_type,
                        document_type,
                        registration_id,
                        complement_id,
                        client_name,
                        document_id,
                        order_id,
                        title_value,
                        status,
                        registration_date,
                        issue_date,
                        due_date,
                        settlement_date,
                        row_id,
                    })
                })
                .collect::<Result<Vec<_>, _>>()?;

            Ok(CompanyFinancialMovementsPage {
                items,
                total_count,
                page,
                page_size,
            })
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    async fn delete_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
    ) -> Result<FinancialMovementWriteResult, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_company_id = company_id.clone();
        let audit_count = row_ids.len();
        let audit_row_ids: Vec<String> = row_ids.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let mut affected: i64 = 0;
            let write_result: Result<(), OracleRepositoryError> = (|| {
                for row_id in &row_ids {
                    let linked = connection
                        .query_row_as::<i64>(
                            FINANCEIRO_ROW_LINKED_COUNT_SQL,
                            &[row_id, &company_id],
                        )
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    if linked == 0 {
                        continue;
                    }
                    connection
                        .execute(
                            FINANCEIRO_FLUXO_DELETE_BY_FINANCEIRO_ROW_SQL,
                            &[&company_id, row_id],
                        )
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    let statement = connection
                        .execute(FINANCEIRO_DELETE_BY_ROW_SQL, &[row_id, &company_id])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    affected += statement.row_count().unwrap_or(0) as i64;
                }
                Ok(())
            })();

            match write_result {
                Ok(()) => connection.commit().map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?,
                Err(error) => {
                    let _ = connection.rollback();
                    return Err(error);
                }
            }
            Ok(affected)
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?;

        audit.append_financial_audit(
            "delete_financial_movements",
            &audit_company_id,
            &audit_row_ids.iter().map(String::as_str).collect::<Vec<_>>(),
            audit_count,
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|affected_rows| FinancialMovementWriteResult { affected_rows })
    }

    async fn alter_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
        alteration: FinancialMovementAlteration,
    ) -> Result<FinancialMovementWriteResult, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_company_id = company_id.clone();
        let audit_count = row_ids.len();
        let audit_row_ids: Vec<String> = row_ids.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let mut affected: i64 = 0;
            let write_result: Result<(), OracleRepositoryError> = (|| {
                for row_id in &row_ids {
                    if alteration.clear_order_id {
                        let statement = connection
                            .execute(FINANCEIRO_CLEAR_ORDER_ID_SQL, &[row_id, &company_id])
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        affected += statement.row_count().unwrap_or(0) as i64;
                    }
                    if alteration.clear_our_number {
                        let statement = connection
                            .execute(FINANCEIRO_CLEAR_OUR_NUMBER_SQL, &[row_id, &company_id])
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        affected += statement.row_count().unwrap_or(0) as i64;
                    }
                    if let Some(text) = &alteration.document_id_text {
                        let current = connection
                            .query_row_as::<Option<String>>(
                                FINANCEIRO_DOCUMENT_ID_BY_ROW_SQL,
                                &[row_id, &company_id],
                            )
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        let Some(current) = current else {
                            continue;
                        };
                        let next_document = match alteration.document_id_mode {
                            FinancialDocumentIdMode::Suffix => {
                                format!("{current} {text}")
                            }
                            FinancialDocumentIdMode::Prefix => {
                                format!("{text} {current}")
                            }
                        };
                        let statement = connection
                            .execute(
                                FINANCEIRO_SET_DOCUMENT_ID_BY_ROW_SQL,
                                &[&next_document, row_id, &company_id],
                            )
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        affected += statement.row_count().unwrap_or(0) as i64;
                    }
                }
                Ok(())
            })();

            match write_result {
                Ok(()) => connection.commit().map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?,
                Err(error) => {
                    let _ = connection.rollback();
                    return Err(error);
                }
            }
            Ok(affected)
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?;

        audit.append_financial_audit(
            "alter_financial_movements",
            &audit_company_id,
            &audit_row_ids.iter().map(String::as_str).collect::<Vec<_>>(),
            audit_count,
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|affected_rows| FinancialMovementWriteResult { affected_rows })
    }

    async fn delete_company_financial_credits(
        &self,
        company_id: String,
        period: Option<crate::application::oracle::FinancialPeriodFilter>,
    ) -> Result<FinancialCreditDeletionResult, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_company_id = company_id.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let deleted_credits: i64 = (|| {
                let count_sql = match &period {
                    Some(_) => CREDITOS_COUNT_BY_COMPANY_AND_PERIOD_SQL,
                    None => CREDITOS_COUNT_BY_COMPANY_SQL,
                };
                let total = match &period {
                    Some(period) => connection
                        .query_row_as::<i64>(
                            count_sql,
                            &[&company_id, &period.start_date, &period.end_date],
                        )
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?,
                    None => connection
                        .query_row_as::<i64>(count_sql, &[&company_id])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?,
                };
                if total == 0 {
                    return Ok(0);
                }

                let delete_cemetery_sql = match &period {
                    Some(_) => CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_AND_PERIOD_SQL,
                    None => CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_SQL,
                };
                let delete_movements_sql = match &period {
                    Some(_) => CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
                    None => CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_SQL,
                };
                let delete_credits_sql = match &period {
                    Some(_) => CREDITOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
                    None => CREDITOS_DELETE_BY_COMPANY_SQL,
                };

                match &period {
                    Some(period) => {
                        connection
                            .execute(
                                delete_cemetery_sql,
                                &[&company_id, &period.start_date, &period.end_date],
                            )
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        connection
                            .execute(
                                delete_movements_sql,
                                &[&company_id, &period.start_date, &period.end_date],
                            )
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        connection
                            .execute(
                                delete_credits_sql,
                                &[&company_id, &period.start_date, &period.end_date],
                            )
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                    }
                    None => {
                        connection
                            .execute(delete_cemetery_sql, &[&company_id])
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        connection
                            .execute(delete_movements_sql, &[&company_id])
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                        connection
                            .execute(delete_credits_sql, &[&company_id])
                            .map_err(|error| {
                                OracleRepositoryError::QueryFailedWithDiagnostic(
                                    oracle_error_diagnostic(&error),
                                )
                            })?;
                    }
                }
                Ok(total)
            })()
            .inspect_err(|_| {
                let _ = connection.rollback();
            })?;

            connection.commit().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            Ok(deleted_credits)
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?;

        audit.append_financial_audit(
            "delete_financial_credits",
            &audit_company_id,
            &[],
            result.as_ref().copied().unwrap_or(0) as usize,
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|deleted_credits| FinancialCreditDeletionResult { deleted_credits })
    }

    async fn analyze_movement_cleanup(
        &self,
    ) -> Result<MovementCleanupAnalysis, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let custom_protected_tables = self.custom_protected_tables_snapshot().await;
        let suspended_reserved_tables = self.suspended_reserved_tables_snapshot().await;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(String,)>(MOVEMENT_CLEANUP_ANALYSIS_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let mut tables = Vec::new();
            for row in rows {
                let (table_name,) = row.map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;
                let Some(table_name) = normalize_movement_table_name(&table_name) else {
                    continue;
                };
                let protected_table = is_effectively_protected_movement_table(
                    &table_name,
                    &custom_protected_tables,
                    &suspended_reserved_tables,
                );
                let row_count = if protected_table {
                    "0".to_owned()
                } else {
                    let count_sql = movement_cleanup_count_sql(&table_name)
                        .ok_or(OracleRepositoryError::QueryFailed)?;
                    connection
                        .query_row_as::<i64>(&count_sql, &[])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?
                        .to_string()
                };
                tables.push(MovementCleanupTable {
                    table_name,
                    row_count,
                    protected_table,
                });
            }

            let mut deletable_rows: i64 = 0;
            let mut deletable_count = 0usize;
            for table in &tables {
                if !table.protected_table {
                    deletable_count += 1;
                    deletable_rows += table.row_count.parse::<i64>().unwrap_or(0);
                }
            }

            let protected_tables = merged_movement_protected_tables(
                &custom_protected_tables,
                &suspended_reserved_tables,
            );
            Ok(MovementCleanupAnalysis {
                protected_count: protected_tables.len(),
                tables,
                protected_tables,
                custom_protected_tables,
                suspended_reserved_tables,
                deletable_count,
                deletable_row_count: deletable_rows.to_string(),
            })
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    async fn clean_movement_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleRepositoryError> {
        let _cleanup_guard = self
            .movement_cleanup_gate
            .try_lock()
            .map_err(|_| OracleRepositoryError::MovementCleanupBusy)?;
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_count = table_names.len();
        let custom_protected_tables = self.custom_protected_tables_snapshot().await;
        let suspended_reserved_tables = self.suspended_reserved_tables_snapshot().await;

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(movement_cleanup_call_timeout())
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let mut deleted_rows: i64 = 0;
            let mut cleaned_tables = 0usize;
            let write_result: Result<(), OracleRepositoryError> = (|| {
                for table_name in &table_names {
                    if is_effectively_protected_movement_table(
                        table_name,
                        &custom_protected_tables,
                        &suspended_reserved_tables,
                    ) {
                        return Err(OracleRepositoryError::QueryFailed);
                    }
                    let owned = connection
                        .query_row_as::<i64>(MOVEMENT_TABLE_OWNERSHIP_SQL, &[table_name])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    if owned == 0 {
                        return Err(OracleRepositoryError::QueryFailed);
                    }
                    let statement = connection
                        .execute(&format!("DELETE FROM \"{table_name}\" "), &[])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    deleted_rows += statement.row_count().unwrap_or(0) as i64;
                    cleaned_tables += 1;
                }
                connection.commit().map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })
            })();
            if write_result.is_err() {
                let _ = connection.rollback();
            }
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));

            write_result.map(|()| (deleted_rows, cleaned_tables))
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?;

        audit.append_financial_audit(
            "clean_movement_tables",
            "schema",
            &[],
            audit_count,
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|(deleted_rows, cleaned_tables)| MovementCleanupResult {
            deleted_rows,
            cleaned_tables,
        })
    }

    async fn analyze_movement_selection(
        &self,
    ) -> Result<MovementSelectionAnalysis, OracleRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let rows = connection
                .query_as::<(String,)>(MOVEMENT_CLEANUP_ANALYSIS_SQL, &[])
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;
            let mut tables = Vec::new();
            for row in rows {
                let (table_name,) = row.map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;
                let Some(table_name) = normalize_movement_table_name(&table_name) else {
                    continue;
                };
                let count_sql = movement_cleanup_count_sql(&table_name)
                    .ok_or(OracleRepositoryError::QueryFailed)?;
                let row_count = connection
                    .query_row_as::<i64>(&count_sql, &[])
                    .map_err(|error| {
                        OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                            &error,
                        ))
                    })?
                    .to_string();
                tables.push(MovementSelectionTable {
                    table_name,
                    row_count,
                });
            }

            let mut default_preserved_tables = Vec::new();
            let entities = MOVEMENT_SELECTION_ENTITIES
                .iter()
                .map(|definition| {
                    let entity_tables = definition
                        .tables
                        .iter()
                        .filter_map(|table_name| {
                            tables
                                .iter()
                                .find(|table| table.table_name == *table_name)
                                .cloned()
                        })
                        .collect::<Vec<_>>();
                    for table in &entity_tables {
                        if !default_preserved_tables.contains(&table.table_name) {
                            default_preserved_tables.push(table.table_name.clone());
                        }
                    }
                    let primary_tables = definition
                        .primary_tables
                        .iter()
                        .filter(|table_name| {
                            tables.iter().any(|table| table.table_name == **table_name)
                        })
                        .map(|table_name| (*table_name).to_owned())
                        .collect();
                    MovementSelectionEntity {
                        id: definition.id.to_owned(),
                        label: definition.label.to_owned(),
                        primary_tables,
                        tables: entity_tables,
                    }
                })
                .collect();

            Ok(MovementSelectionAnalysis {
                entities,
                default_preserved_tables,
                tables,
            })
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?
    }

    async fn clean_movement_selection(
        &self,
        preserved_tables: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleRepositoryError> {
        let _cleanup_guard = self
            .movement_cleanup_gate
            .try_lock()
            .map_err(|_| OracleRepositoryError::MovementCleanupBusy)?;
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleRepositoryError::NotConnected)?;
        let audit = self.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(movement_cleanup_call_timeout())
                .map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })?;

            let mut deleted_rows: i64 = 0;
            let mut cleaned_tables = 0usize;
            let mut target_count = 0usize;
            let write_result: Result<(), OracleRepositoryError> = (|| {
                let rows = connection
                    .query_as::<(String,)>(MOVEMENT_CLEANUP_ANALYSIS_SQL, &[])
                    .map_err(|error| {
                        OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                            &error,
                        ))
                    })?;
                let mut target_tables = Vec::new();
                for row in rows {
                    let (table_name,) = row.map_err(|error| {
                        OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                            &error,
                        ))
                    })?;
                    let Some(table_name) = normalize_movement_table_name(&table_name) else {
                        continue;
                    };
                    if !preserved_tables.contains(&table_name) {
                        target_tables.push(table_name);
                    }
                }
                target_count = target_tables.len();
                for table_name in &target_tables {
                    let statement = connection
                        .execute(&format!("DELETE FROM \"{table_name}\" "), &[])
                        .map_err(|error| {
                            OracleRepositoryError::QueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;
                    let affected = statement.row_count().unwrap_or(0) as i64;
                    deleted_rows += affected;
                    if affected > 0 {
                        cleaned_tables += 1;
                    }
                }
                connection.commit().map_err(|error| {
                    OracleRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                        &error,
                    ))
                })
            })();
            if write_result.is_err() {
                let _ = connection.rollback();
            }
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));
            write_result.map(|()| (deleted_rows, cleaned_tables, target_count))
        })
        .await
        .map_err(|_| OracleRepositoryError::QueryFailed)?;

        audit.append_financial_audit(
            "clean_movement_selection",
            "schema",
            &[],
            result
                .as_ref()
                .map_or(0, |(_, _, target_count)| *target_count),
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|(deleted_rows, cleaned_tables, _)| MovementCleanupResult {
            deleted_rows,
            cleaned_tables,
        })
    }

    async fn add_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleRepositoryError> {
        if !self.oracle_pool_is_connected().await {
            return Err(OracleRepositoryError::NotConnected);
        }

        let mut added_count = 0usize;
        let (custom_protected_tables, suspended_reserved_tables) = {
            let mut custom = self.custom_protected_tables.write().await;
            let mut suspended = self.suspended_reserved_tables.write().await;
            for table_name in &table_names {
                if suspended.contains(table_name) {
                    // Re-protect a reserved table suspended this session.
                    suspended.retain(|name| name != table_name);
                    added_count += 1;
                } else if is_protected_movement_table(table_name) || custom.contains(table_name) {
                    // Already effectively protected (fixed reserved never
                    // enters the custom list).
                    continue;
                } else {
                    custom.push(table_name.clone());
                    added_count += 1;
                }
            }
            (custom.clone(), suspended.clone())
        };

        self.append_financial_audit(
            "add_movement_protected_tables",
            "schema",
            &[],
            added_count,
            "success",
        );

        Ok(MovementProtectedTablesResult {
            custom_protected_tables,
            suspended_reserved_tables,
            added_count,
            removed_count: 0,
        })
    }

    async fn remove_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleRepositoryError> {
        if !self.oracle_pool_is_connected().await {
            return Err(OracleRepositoryError::NotConnected);
        }

        let (custom_protected_tables, suspended_reserved_tables, removed_count) = {
            let mut custom = self.custom_protected_tables.write().await;
            let mut suspended = self.suspended_reserved_tables.write().await;
            let mut removed_count = 0usize;
            for table_name in &table_names {
                if custom.contains(table_name) {
                    custom.retain(|name| name != table_name);
                    removed_count += 1;
                } else if is_protected_movement_table(table_name) && !suspended.contains(table_name)
                {
                    // Suspend this session only; reconnecting restores.
                    suspended.push(table_name.clone());
                    removed_count += 1;
                }
            }
            (custom.clone(), suspended.clone(), removed_count)
        };

        self.append_financial_audit(
            "remove_movement_protected_tables",
            "schema",
            &[],
            removed_count,
            "success",
        );

        Ok(MovementProtectedTablesResult {
            custom_protected_tables,
            suspended_reserved_tables,
            added_count: 0,
            removed_count,
        })
    }

    async fn movement_custom_protected_tables(&self) -> Result<Vec<String>, OracleRepositoryError> {
        Ok(self.custom_protected_tables_snapshot().await)
    }

    async fn movement_suspended_reserved_tables(
        &self,
    ) -> Result<Vec<String>, OracleRepositoryError> {
        Ok(self.suspended_reserved_tables_snapshot().await)
    }
}

fn dba_error_label(error: &DbaRepositoryError) -> &'static str {
    match error {
        DbaRepositoryError::NotConnected => "not-connected",
        DbaRepositoryError::QueryFailed | DbaRepositoryError::QueryFailedWithDiagnostic(_) => {
            "query-failed"
        }
        DbaRepositoryError::InvalidUsername => "invalid-username",
        DbaRepositoryError::ActiveSessions => "active-sessions",
        DbaRepositoryError::CannotKillCurrentSession => "cannot-kill-current-session",
        DbaRepositoryError::SessionNotFound => "session-not-found",
        DbaRepositoryError::DropFailed | DbaRepositoryError::DropFailedWithDiagnostic(_) => {
            "drop-failed"
        }
        DbaRepositoryError::CreateUserFailed { .. } => "create-user-failed",
        DbaRepositoryError::UserAlreadyExists => "user-already-exists",
        DbaRepositoryError::CreateUserTemplateInvalid => "create-user-template-invalid",
        DbaRepositoryError::KillFailed | DbaRepositoryError::KillFailedWithDiagnostic(_) => {
            "kill-failed"
        }
    }
}

impl DbaRepository for OracleProductRepository {
    async fn list_users(&self) -> Result<Vec<DbaUser>, DbaRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(DbaRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;

            let user_rows = connection
                .query_as::<DbaUserRow>(DBA_USERS_SQL, &[&DBA_USERS_LIMIT])
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
            let session_rows = connection
                .query_as::<DbaSessionRow>(DBA_SESSIONS_SQL, &[&DBA_SESSIONS_LIMIT])
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;

            let mut sessions_by_user: HashMap<String, Vec<DbaSession>> = HashMap::new();
            for row in session_rows {
                let session = row.map(map_session).map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
                if let Some(username) = session.username.clone() {
                    sessions_by_user
                        .entry(username.to_ascii_uppercase())
                        .or_default()
                        .push(session);
                }
            }

            user_rows
                .map(|row| {
                    let (username, creation_date, last_login, days_without_login, size_gb) = row
                        .map_err(|error| {
                            DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(
                                &error,
                            ))
                        })?;
                    let active_sessions = sessions_by_user
                        .get(&username.to_ascii_uppercase())
                        .cloned()
                        .unwrap_or_default();

                    Ok(DbaUser {
                        username,
                        creation_date,
                        last_login,
                        days_without_login,
                        size_gb,
                        active_sessions,
                    })
                })
                .collect()
        })
        .await
        .map_err(|_| DbaRepositoryError::QueryFailed)?
    }

    async fn drop_user(&self, request: DropOracleUserRequest) -> Result<(), DbaRepositoryError> {
        let username =
            normalize_username(&request.username).ok_or(DbaRepositoryError::InvalidUsername)?;
        let kill_sessions = request.kill_sessions;
        let username_for_audit = username.clone();
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(DbaRepositoryError::NotConnected)?;

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;

            let current_sid = connection
                .query_row_as::<u32>(DBA_CURRENT_SID_SQL, &[])
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
            let mut sessions = query_target_sessions(&connection, &username)?;

            if sessions.iter().any(|session| session.sid == current_sid) {
                return Err(DbaRepositoryError::CannotKillCurrentSession);
            }
            if !sessions.is_empty() && !kill_sessions {
                return Err(DbaRepositoryError::ActiveSessions);
            }

            let mut handled_sids = Vec::new();
            if kill_sessions {
                while !sessions.is_empty() {
                    for session in &sessions {
                        if session.sid == current_sid {
                            return Err(DbaRepositoryError::CannotKillCurrentSession);
                        }
                        if !handled_sids.contains(&session.sid) {
                            handled_sids.push(session.sid);
                        }
                        if session_is_marked_for_kill(session) {
                            continue;
                        }
                        if let Err(error) = connection
                            .execute(&disconnect_session_sql(session.sid, session.serial), &[])
                        {
                            let diagnostic = oracle_error_diagnostic(&error);
                            if !session_disconnect_is_already_handled(&diagnostic) {
                                return Err(DbaRepositoryError::DropFailedWithDiagnostic(
                                    diagnostic,
                                ));
                            }
                        }
                    }
                    std::thread::sleep(DBA_SESSION_CLEAR_POLL_INTERVAL);
                    sessions = query_target_sessions(&connection, &username)?;
                }
            }
            connection
                .set_call_timeout(drop_user_ddl_call_timeout())
                .map_err(|error| {
                    DbaRepositoryError::DropFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
            let drop_result = connection.execute(&drop_user_sql(&username), &[]);
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));
            drop_result.map_err(|error| {
                DbaRepositoryError::DropFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;

            Ok::<_, DbaRepositoryError>(handled_sids)
        })
        .await
        .map_err(|_| DbaRepositoryError::DropFailed)?;

        let sids = result.clone().unwrap_or_default();
        let outcome = result
            .as_ref()
            .map_or_else(|error| dba_error_label(error), |_| "success");
        self.append_audit("drop_user", &username_for_audit, &sids, outcome);
        result.map(|_| ())
    }

    async fn create_user(
        &self,
        request: CreateOracleUserRequest,
    ) -> Result<CreateOracleUserResult, DbaRepositoryError> {
        let username =
            normalize_username(&request.username).ok_or(DbaRepositoryError::InvalidUsername)?;
        let rendered = create_user_statements(&username)?;
        let total_steps = u32::try_from(
            split_sql_statements(&rendered)
                .map_err(|_| DbaRepositoryError::CreateUserTemplateInvalid)?
                .len(),
        )
        .map_err(|_| DbaRepositoryError::CreateUserTemplateInvalid)?;
        let _creation_gate = self.user_creation_gate.lock().await;
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(DbaRepositoryError::NotConnected)?;

        let progress = Arc::new(std::sync::Mutex::new(create_user_progress(
            0,
            total_steps,
            None,
            false,
            false,
        )));
        let progress_for_task = Arc::clone(&progress);
        let repository = self.clone();
        let username_for_task = username.clone();

        tokio::task::spawn_blocking(move || {
            let statements = split_sql_statements(&rendered)
                .map_err(|_| DbaRepositoryError::CreateUserTemplateInvalid)?;
            let connection = pool.get().map_err(|error| {
                create_user_failure(
                    Some(oracle_error_diagnostic(&error)),
                    read_create_user_progress(&progress_for_task, total_steps),
                )
            })?;
            connection
                .set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT))
                .map_err(|error| {
                    create_user_failure(
                        Some(oracle_error_diagnostic(&error)),
                        read_create_user_progress(&progress_for_task, total_steps),
                    )
                })?;

            let existing_users = connection
                .query_row_as::<i64>(CREATE_USER_EXISTS_SQL, &[&username_for_task])
                .map_err(|error| {
                    create_user_failure(
                        Some(oracle_error_diagnostic(&error)),
                        read_create_user_progress(&progress_for_task, total_steps),
                    )
                })?;
            if existing_users > 0 {
                return Err(DbaRepositoryError::UserAlreadyExists);
            }

            if repository
                .append_user_creation_audit(&username_for_task, None, total_steps, "started")
                .is_err()
            {
                let progress = create_user_progress(0, total_steps, None, false, true);
                update_create_user_progress(&progress_for_task, progress.clone());
                return Err(create_user_failure(None, progress));
            }

            let mut completed_steps = 0;
            for (index, statement) in statements.iter().enumerate() {
                let step = u32::try_from(index + 1)
                    .map_err(|_| DbaRepositoryError::CreateUserTemplateInvalid)?;
                if repository
                    .append_user_creation_audit(
                        &username_for_task,
                        Some(step),
                        total_steps,
                        "step_started",
                    )
                    .is_err()
                {
                    let progress =
                        create_user_progress(completed_steps, total_steps, Some(step), false, true);
                    update_create_user_progress(&progress_for_task, progress.clone());
                    return Err(create_user_failure(None, progress));
                }

                let running_progress =
                    create_user_progress(completed_steps, total_steps, Some(step), true, false);
                update_create_user_progress(&progress_for_task, running_progress);

                if let Err(error) = connection.execute(statement, &[]) {
                    let diagnostic = oracle_error_diagnostic(&error);
                    let _ = connection.close_with_mode(oracle::conn::CloseMode::Drop);

                    let audit_failed = repository
                        .append_user_creation_audit(
                            &username_for_task,
                            Some(step),
                            total_steps,
                            "step_outcome_unconfirmed",
                        )
                        .is_err();
                    let progress = create_user_progress(
                        completed_steps,
                        total_steps,
                        Some(step),
                        true,
                        audit_failed,
                    );
                    update_create_user_progress(&progress_for_task, progress.clone());
                    return Err(create_user_failure(Some(diagnostic), progress));
                }

                completed_steps = step;
                let completed_progress =
                    create_user_progress(completed_steps, total_steps, None, false, false);
                update_create_user_progress(&progress_for_task, completed_progress);

                if repository
                    .append_user_creation_audit(
                        &username_for_task,
                        Some(step),
                        total_steps,
                        "step_completed",
                    )
                    .is_err()
                {
                    let progress =
                        create_user_progress(completed_steps, total_steps, None, false, true);
                    update_create_user_progress(&progress_for_task, progress);
                    if completed_steps < total_steps {
                        return Err(create_user_failure(
                            None,
                            read_create_user_progress(&progress_for_task, total_steps),
                        ));
                    }

                    return Ok(CreateOracleUserResult {
                        username: username_for_task,
                        completed_steps,
                        total_steps,
                        audit_warning: true,
                    });
                }
            }

            Ok(CreateOracleUserResult {
                username: username_for_task,
                completed_steps,
                total_steps,
                audit_warning: false,
            })
        })
        .await
        .map_err(|_| create_user_failure(None, read_create_user_progress(&progress, total_steps)))?
    }

    async fn kill_session(
        &self,
        request: KillOracleSessionRequest,
    ) -> Result<(), DbaRepositoryError> {
        let username =
            normalize_username(&request.username).ok_or(DbaRepositoryError::InvalidUsername)?;
        let sid = request.sid;
        let serial = request.serial;
        let username_for_audit = username.clone();
        let pool = match self.pool.read().await.as_ref().cloned() {
            Some(pool) => pool,
            None => {
                return Err(DbaRepositoryError::NotConnected);
            }
        };

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;

            let mut session_rows = connection
                .query_as::<(u32, u32, String)>(
                    DBA_SESSION_TO_KILL_SQL,
                    &[&sid, &serial, &username],
                )
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
            let active_session = session_rows.next().transpose().map_err(|error| {
                DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
            })?;
            drop(session_rows);
            validate_live_session(
                sid,
                serial,
                &username,
                active_session
                    .as_ref()
                    .map(|(sid, serial, username)| (*sid, *serial, username.as_str())),
            )?;

            let current_sid = connection
                .query_row_as::<u32>(DBA_CURRENT_SID_SQL, &[])
                .map_err(|error| {
                    DbaRepositoryError::QueryFailedWithDiagnostic(oracle_error_diagnostic(&error))
                })?;
            ensure_not_current_session(sid, current_sid)?;

            match connection.execute(&kill_session_sql(sid, serial), &[]) {
                Ok(_) => {}
                Err(error) => {
                    return Err(DbaRepositoryError::KillFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    ));
                }
            }

            Ok::<_, DbaRepositoryError>(sid)
        })
        .await
        .map_err(|_| DbaRepositoryError::KillFailed)?;

        let outcome = result
            .as_ref()
            .map_or_else(|error| dba_error_label(error), |_| "success");
        self.append_audit("kill_session", &username_for_audit, &[sid], outcome);
        result.map(|_| ())
    }
}

impl OracleInfoRepository for OracleProductRepository {
    async fn get_instance_info(&self) -> Result<OracleInstanceInfo, OracleInfoRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleInfoRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleInfoRepositoryError::InstanceQueryFailedWithDiagnostic(
                    oracle_error_diagnostic(&error),
                )
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleInfoRepositoryError::InstanceQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?;
            let (version_banner, global_name, startup_time, days_online) = connection
                .query_row_as::<OracleInstanceInfoRow>(ORACLE_INSTANCE_INFO_SQL, &[])
                .map_err(|error| {
                    OracleInfoRepositoryError::InstanceQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?;

            Ok(OracleInstanceInfo {
                version_banner,
                global_name,
                startup_time,
                days_online,
            })
        })
        .await
        .map_err(|_| OracleInfoRepositoryError::InstanceQueryFailed)?
    }

    async fn get_tablespace_summary(
        &self,
    ) -> Result<Vec<TablespaceSummary>, OracleInfoRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleInfoRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(
                    oracle_error_diagnostic(&error),
                )
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?;
            connection
                .query_as::<TablespaceSummaryRow>(ORACLE_TABLESPACE_SUMMARY_SQL, &[])
                .map_err(|error| {
                    OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?
                .map(|row| {
                    let (tablespace_name, total_mb, used_mb, free_mb, used_percent, free_percent) =
                        row.map_err(|error| {
                            OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;

                    Ok(TablespaceSummary {
                        tablespace_name,
                        total_mb,
                        used_mb,
                        free_mb,
                        used_percent,
                        free_percent,
                    })
                })
                .collect::<Result<Vec<_>, OracleInfoRepositoryError>>()
        })
        .await
        .map_err(|_| OracleInfoRepositoryError::TablespaceQueryFailed)?
    }

    async fn get_datafiles(&self) -> Result<Vec<OracleDatafile>, OracleInfoRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleInfoRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleInfoRepositoryError::DatafilesQueryFailedWithDiagnostic(
                    oracle_error_diagnostic(&error),
                )
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleInfoRepositoryError::DatafilesQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?;
            connection
                .query_as::<OracleDatafileRow>(ORACLE_DATAFILES_SQL, &[])
                .map_err(|error| {
                    OracleInfoRepositoryError::DatafilesQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?
                .map(|row| {
                    let (tablespace_name, file_name, size_gb, online_status, auto_extensible) = row
                        .map_err(|error| {
                            OracleInfoRepositoryError::DatafilesQueryFailedWithDiagnostic(
                                oracle_error_diagnostic(&error),
                            )
                        })?;

                    Ok(OracleDatafile {
                        tablespace_name,
                        file_name,
                        size_gb,
                        online_status,
                        auto_extensible,
                    })
                })
                .collect::<Result<Vec<_>, OracleInfoRepositoryError>>()
        })
        .await
        .map_err(|_| OracleInfoRepositoryError::DatafilesQueryFailed)?
    }

    async fn get_parameters(&self) -> Result<Vec<OracleParameter>, OracleInfoRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(OracleInfoRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool.get().map_err(|error| {
                OracleInfoRepositoryError::ParametersQueryFailedWithDiagnostic(
                    oracle_error_diagnostic(&error),
                )
            })?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| {
                    OracleInfoRepositoryError::ParametersQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?;
            connection
                .query_as::<OracleParameterRow>(ORACLE_PARAMETERS_SQL, &[])
                .map_err(|error| {
                    OracleInfoRepositoryError::ParametersQueryFailedWithDiagnostic(
                        oracle_error_diagnostic(&error),
                    )
                })?
                .map(|row| {
                    let (parameter, value) = row.map_err(|error| {
                        OracleInfoRepositoryError::ParametersQueryFailedWithDiagnostic(
                            oracle_error_diagnostic(&error),
                        )
                    })?;

                    Ok(OracleParameter {
                        parameter,
                        value: value.unwrap_or_default(),
                    })
                })
                .collect::<Result<Vec<_>, OracleInfoRepositoryError>>()
        })
        .await
        .map_err(|_| OracleInfoRepositoryError::ParametersQueryFailed)?
    }
}

impl CompanyOperationsRepository for OracleProductRepository {
    async fn preview_company_cnpj_change(
        &self,
        company_id: String,
        new_company_id: String,
    ) -> Result<CompanyCnpjChangePreview, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_query_failed(&error))?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| company_operations_query_failed(&error))?;

            if company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )? == 0
            {
                return Err(CompanyOperationsRepositoryError::OriginNotFound);
            }
            let destination_exists = company_operation_count(
                &connection,
                COMPANY_CNPJ_EXISTS_SQL,
                &digits_only(&new_company_id),
                company_operations_query_failed_owned,
            )? > 0;
            let rows = discover_company_operation_rows(
                &connection,
                company_operations_query_failed_owned,
            )?;
            let targets = cnpj_change_targets(rows);

            Ok(CompanyCnpjChangePreview {
                target_count: targets.len(),
                company_id,
                new_company_id,
                targets,
                destination_exists,
            })
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::QueryFailed)?
    }

    async fn change_company_cnpj(
        &self,
        company_id: String,
        new_company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> Result<CompanyCnpjChangeResult, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_origin = company_id.clone();
        let audit_destination = new_company_id.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_write_failed(&error))?;
            connection
                .set_call_timeout(company_operation_write_call_timeout())
                .map_err(|error| company_operations_write_failed(&error))?;

            let result = (|| -> Result<(usize, i64), CompanyOperationsRepositoryError> {
                let mut progress =
                    CompanyOperationProgress::new(COMPANY_OPERATION_CHANGE_CNPJ, "validating", 0);
                on_progress(progress.clone());

                if company_operation_count(
                    &connection,
                    COMPANY_EXISTS_SQL,
                    &company_id,
                    company_operations_write_failed_owned,
                )? == 0
                {
                    return Err(CompanyOperationsRepositoryError::OriginNotFound);
                }
                if company_operation_count(
                    &connection,
                    COMPANY_CNPJ_EXISTS_SQL,
                    &digits_only(&new_company_id),
                    company_operations_write_failed_owned,
                )? > 0
                {
                    return Err(CompanyOperationsRepositoryError::DestinationAlreadyExists);
                }

                progress.stage = "discovering".to_owned();
                on_progress(progress.clone());

                let rows = discover_company_operation_rows(
                    &connection,
                    company_operations_write_failed_owned,
                )?;
                let targets = cnpj_change_targets(rows);
                if targets.is_empty() {
                    return Err(CompanyOperationsRepositoryError::NoTargets);
                }

                let total = targets.len();
                let tables_total = count_distinct_company_tables(&targets);
                progress.stage = "updating".to_owned();
                progress.total = total;
                progress.tables_total = tables_total;
                on_progress(progress.clone());

                let mut affected_rows: i64 = 0;
                let mut tables_completed = 0usize;
                let mut previous_table: Option<&str> = None;
                let mut write_error: Option<CompanyOperationsRepositoryError> = None;

                for (index, target) in targets.iter().enumerate() {
                    if let Some(previous) = previous_table
                        && previous != target.table_name.as_str()
                    {
                        tables_completed += 1;
                    }
                    previous_table = Some(target.table_name.as_str());

                    progress.processed = index;
                    progress.tables_completed = tables_completed;
                    progress.current_table = Some(target.table_name.clone());
                    progress.current_column = Some(target.column_name.clone());
                    progress.affected_rows = affected_rows;
                    on_progress(progress.clone());

                    if company_operation_identifier(&target.table_name).is_none() {
                        write_error = Some(CompanyOperationsRepositoryError::WriteFailed);
                        break;
                    }
                    match connection.execute(
                        &cnpj_change_update_sql(target),
                        &[&new_company_id, &company_id],
                    ) {
                        Ok(statement) => {
                            affected_rows += statement.row_count().unwrap_or(0) as i64;
                        }
                        Err(error) => {
                            write_error = Some(company_operations_write_failed(&error));
                            break;
                        }
                    }
                }

                if let Some(error) = write_error {
                    progress.stage = "rolling_back".to_owned();
                    progress.current_table = None;
                    progress.current_column = None;
                    on_progress(progress.clone());
                    let _ = connection.rollback();
                    return Err(error);
                }

                progress.stage = "committing".to_owned();
                progress.processed = total;
                progress.tables_completed = tables_total;
                progress.current_table = None;
                progress.current_column = None;
                progress.affected_rows = affected_rows;
                on_progress(progress.clone());

                if let Err(error) = connection.commit() {
                    progress.stage = "rolling_back".to_owned();
                    on_progress(progress.clone());
                    let _ = connection.rollback();
                    return Err(company_operations_write_failed(&error));
                }

                Ok((targets.len(), affected_rows))
            })();
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));
            result
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::WriteFailed)?;
        let audit_targets = result
            .as_ref()
            .map_or(0, |(updated_tables, _)| *updated_tables);

        audit.append_company_operations_audit(
            "change_company_cnpj",
            &audit_origin,
            Some(&audit_destination),
            audit_targets,
            result.as_ref().map_or(0, |(_, affected)| *affected),
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(|(updated_tables, affected_rows)| CompanyCnpjChangeResult {
            updated_tables,
            affected_rows,
        })
    }

    async fn validate_company_deletion(
        &self,
        company_id: String,
    ) -> Result<CompanyDeletionValidation, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_query_failed(&error))?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| company_operations_query_failed(&error))?;

            if company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )? == 0
            {
                return Err(CompanyOperationsRepositoryError::OriginNotFound);
            }
            let registrations_count = company_operation_count(
                &connection,
                COMPANY_REGISTRATIONS_COUNT_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )?;
            let employees_count = company_operation_count(
                &connection,
                COMPANY_EMPLOYEES_COUNT_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )?;
            let stock_transfer_references_count = company_operation_count(
                &connection,
                COMPANY_STOCK_TRANSFER_REFERENCES_COUNT_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )?;
            let is_default_company = company_operation_count(
                &connection,
                COMPANY_DEFAULT_SQL,
                &company_id,
                company_operations_query_failed_owned,
            )? > 0;
            let default_replacement_company_id = if is_default_company {
                let replacement_rows = connection
                    .query_as::<(String,)>(COMPANY_DEFAULT_REPLACEMENT_SQL, &[&company_id])
                    .map_err(|error| company_operations_query_failed(&error))?;
                let mut replacement_rows = replacement_rows;
                match replacement_rows.next() {
                    Some(row) => Some(
                        row.map_err(|error| company_operations_query_failed(&error))?
                            .0,
                    ),
                    None => None,
                }
            } else {
                None
            };
            let can_delete = can_delete_company(
                registrations_count,
                employees_count,
                is_default_company,
                default_replacement_company_id.as_deref(),
            );

            Ok(CompanyDeletionValidation {
                company_id,
                registrations_count,
                employees_count,
                stock_transfer_references_count,
                is_default_company,
                default_replacement_company_id,
                can_delete,
            })
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::QueryFailed)?
    }

    async fn delete_company(
        &self,
        company_id: String,
        on_progress: CompanyOperationProgressCallback,
    ) -> Result<CompanyDeletionResult, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_origin = company_id.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_write_failed(&error))?;
            connection
                .set_call_timeout(company_operation_write_call_timeout())
                .map_err(|error| company_operations_write_failed(&error))?;

            let result =
                (|| -> Result<(usize, i64, Option<String>), CompanyOperationsRepositoryError> {
                    let mut progress = CompanyOperationProgress::new(
                        COMPANY_OPERATION_DELETE_COMPANY,
                        "validating",
                        0,
                    );
                    on_progress(progress.clone());

                    if company_operation_count(
                        &connection,
                        COMPANY_EXISTS_SQL,
                        &company_id,
                        company_operations_write_failed_owned,
                    )? == 0
                    {
                        return Err(CompanyOperationsRepositoryError::OriginNotFound);
                    }

                    let registrations_count = company_operation_count(
                        &connection,
                        COMPANY_REGISTRATIONS_COUNT_SQL,
                        &company_id,
                        company_operations_write_failed_owned,
                    )?;
                    let employees_count = company_operation_count(
                        &connection,
                        COMPANY_EMPLOYEES_COUNT_SQL,
                        &company_id,
                        company_operations_write_failed_owned,
                    )?;
                    if company_has_linked_records(registrations_count, employees_count) {
                        return Err(CompanyOperationsRepositoryError::CompanyHasDependents);
                    }

                    progress.stage = "discovering".to_owned();
                    on_progress(progress.clone());

                    let rows = discover_company_operation_rows(
                        &connection,
                        company_operations_write_failed_owned,
                    )?;
                    let targets = company_deletion_targets(rows);
                    if targets.is_empty() {
                        return Err(CompanyOperationsRepositoryError::NoTargets);
                    }

                    let total = targets.len();
                    let tables_total = count_distinct_company_tables(&targets);
                    progress.stage = "updating".to_owned();
                    progress.total = total;
                    progress.tables_total = tables_total;
                    on_progress(progress.clone());

                    let mut default_reassigned_to: Option<String> = None;
                    let is_default_company = company_operation_count(
                        &connection,
                        COMPANY_DEFAULT_SQL,
                        &company_id,
                        company_operations_write_failed_owned,
                    )? > 0;
                    if is_default_company {
                        let replacement_rows = connection
                            .query_as::<(String,)>(COMPANY_DEFAULT_REPLACEMENT_SQL, &[&company_id])
                            .map_err(|error| company_operations_write_failed(&error))?;
                        let mut replacement_rows = replacement_rows;
                        let replacement = match replacement_rows.next() {
                            Some(row) => Some(
                                row.map_err(|error| company_operations_write_failed(&error))?
                                    .0,
                            ),
                            None => None,
                        };
                        let replacement = replacement.ok_or(
                            CompanyOperationsRepositoryError::DefaultCompanyWithoutReplacement,
                        )?;
                        progress.current_table = Some("EMPRESA_PADRAO".to_owned());
                        progress.current_column = Some("EMPRESA_ID".to_owned());
                        on_progress(progress.clone());
                        if let Err(error) = connection
                            .execute(COMPANY_DEFAULT_REASSIGN_SQL, &[&replacement, &company_id])
                        {
                            progress.stage = "rolling_back".to_owned();
                            progress.current_table = None;
                            progress.current_column = None;
                            on_progress(progress.clone());
                            let _ = connection.rollback();
                            return Err(company_operations_write_failed(&error));
                        }
                        default_reassigned_to = Some(replacement);
                        progress.current_table = None;
                        progress.current_column = None;
                    }

                    let mut deleted_rows: i64 = 0;
                    let mut tables_completed = 0usize;
                    let mut previous_table: Option<&str> = None;
                    let mut write_error: Option<CompanyOperationsRepositoryError> = None;

                    for (index, target) in targets.iter().enumerate() {
                        if let Some(previous) = previous_table
                            && previous != target.table_name.as_str()
                        {
                            tables_completed += 1;
                        }
                        previous_table = Some(target.table_name.as_str());

                        progress.processed = index;
                        progress.tables_completed = tables_completed;
                        progress.current_table = Some(target.table_name.clone());
                        progress.current_column = Some(target.column_name.clone());
                        progress.affected_rows = deleted_rows;
                        on_progress(progress.clone());

                        if company_operation_identifier(&target.table_name).is_none() {
                            write_error = Some(CompanyOperationsRepositoryError::WriteFailed);
                            break;
                        }
                        match connection.execute(&company_delete_sql(target), &[&company_id]) {
                            Ok(statement) => {
                                deleted_rows += statement.row_count().unwrap_or(0) as i64;
                            }
                            Err(error) => {
                                write_error = Some(company_operations_write_failed(&error));
                                break;
                            }
                        }
                    }

                    if let Some(error) = write_error {
                        progress.stage = "rolling_back".to_owned();
                        progress.current_table = None;
                        progress.current_column = None;
                        on_progress(progress.clone());
                        let _ = connection.rollback();
                        return Err(error);
                    }

                    progress.stage = "committing".to_owned();
                    progress.processed = total;
                    progress.tables_completed = tables_total;
                    progress.current_table = None;
                    progress.current_column = None;
                    progress.affected_rows = deleted_rows;
                    on_progress(progress.clone());

                    if let Err(error) = connection.commit() {
                        progress.stage = "rolling_back".to_owned();
                        on_progress(progress.clone());
                        let _ = connection.rollback();
                        return Err(company_operations_write_failed(&error));
                    }

                    Ok((targets.len(), deleted_rows, default_reassigned_to))
                })();
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));
            result
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::WriteFailed)?;
        let audit_targets = result
            .as_ref()
            .map_or(0, |(deleted_tables, _, _)| *deleted_tables);

        audit.append_company_operations_audit(
            "delete_company",
            &audit_origin,
            None,
            audit_targets,
            result.as_ref().map_or(0, |(_, deleted, _)| *deleted),
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(
            |(deleted_tables, deleted_rows, default_reassigned_to)| CompanyDeletionResult {
                deleted_tables,
                deleted_rows,
                default_reassigned_to,
            },
        )
    }

    async fn preview_company_transfer(
        &self,
        request: CompanyTransferRequest,
    ) -> Result<CompanyTransferPreview, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_query_failed(&error))?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| company_operations_query_failed(&error))?;

            if company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &request.origin_company_id,
                company_operations_query_failed_owned,
            )? == 0
            {
                return Err(CompanyOperationsRepositoryError::OriginNotFound);
            }
            let destination_exists = company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &request.destination_company_id,
                company_operations_query_failed_owned,
            )? > 0;
            let registrations_count = company_operation_count(
                &connection,
                COMPANY_REGISTRATIONS_COUNT_SQL,
                &request.origin_company_id,
                company_operations_query_failed_owned,
            )?;
            let employees_count = company_operation_count(
                &connection,
                COMPANY_EMPLOYEES_COUNT_SQL,
                &request.origin_company_id,
                company_operations_query_failed_owned,
            )?;

            Ok(CompanyTransferPreview {
                origin_company_id: request.origin_company_id,
                destination_company_id: request.destination_company_id,
                destination_exists,
                registrations_count,
                employees_count,
            })
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::QueryFailed)?
    }

    async fn transfer_company_registrations(
        &self,
        request: CompanyTransferRequest,
    ) -> Result<CompanyTransferResult, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;
        let audit = self.clone();
        let audit_origin = request.origin_company_id.clone();
        let audit_destination = request.destination_company_id.clone();
        let audit_targets =
            usize::from(request.transfer_registrations) + usize::from(request.transfer_employees);

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_write_failed(&error))?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| company_operations_write_failed(&error))?;

            if company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &request.origin_company_id,
                company_operations_write_failed_owned,
            )? == 0
            {
                return Err(CompanyOperationsRepositoryError::OriginNotFound);
            }
            if company_operation_count(
                &connection,
                COMPANY_EXISTS_SQL,
                &request.destination_company_id,
                company_operations_write_failed_owned,
            )? == 0
            {
                return Err(CompanyOperationsRepositoryError::DestinationNotFound);
            }

            let write_result: Result<(i64, i64), CompanyOperationsRepositoryError> = (|| {
                let mut registrations_affected: i64 = 0;
                let mut employees_affected: i64 = 0;
                if request.transfer_registrations {
                    let statement = connection
                        .execute(
                            transfer_registrations_sql(request.deactivate_registrations),
                            &[&request.destination_company_id, &request.origin_company_id],
                        )
                        .map_err(|error| company_operations_write_failed(&error))?;
                    registrations_affected = statement.row_count().unwrap_or(0) as i64;
                }
                if request.transfer_employees {
                    let statement = connection
                        .execute(
                            transfer_employees_sql(request.deactivate_employees),
                            &[&request.destination_company_id, &request.origin_company_id],
                        )
                        .map_err(|error| company_operations_write_failed(&error))?;
                    employees_affected = statement.row_count().unwrap_or(0) as i64;
                }
                Ok((registrations_affected, employees_affected))
            })(
            );

            match write_result {
                Ok(value) => {
                    connection
                        .commit()
                        .map_err(|error| company_operations_write_failed(&error))?;
                    Ok(value)
                }
                Err(error) => {
                    let _ = connection.rollback();
                    Err(error)
                }
            }
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::WriteFailed)?;

        audit.append_company_operations_audit(
            "transfer_company_registrations",
            &audit_origin,
            Some(&audit_destination),
            audit_targets,
            result
                .as_ref()
                .map_or(0, |(registrations, employees)| registrations + employees),
            result.as_ref().map_or("failed", |_| "success"),
        );
        result.map(
            |(registrations_affected, employees_affected)| CompanyTransferResult {
                registrations_affected,
                employees_affected,
            },
        )
    }

    async fn preview_database_objects(
        &self,
    ) -> Result<DatabaseObjectsPreview, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;

        tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_query_failed(&error))?;
            connection
                .set_call_timeout(Some(Duration::from_secs(30)))
                .map_err(|error| company_operations_query_failed(&error))?;

            load_database_objects(&connection, company_operations_query_failed_owned)
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::QueryFailed)?
    }

    async fn set_database_objects_enabled(
        &self,
        enabled: bool,
        on_progress: DatabaseObjectsProgressCallback,
    ) -> Result<DatabaseObjectsSetResult, CompanyOperationsRepositoryError> {
        let pool = self
            .pool
            .read()
            .await
            .as_ref()
            .cloned()
            .ok_or(CompanyOperationsRepositoryError::NotConnected)?;
        let audit = self.clone();

        let result = tokio::task::spawn_blocking(move || {
            let connection = pool
                .get()
                .map_err(|error| company_operations_write_failed(&error))?;
            connection
                .set_call_timeout(database_objects_call_timeout())
                .map_err(|error| company_operations_write_failed(&error))?;

            let result =
                (|| -> Result<DatabaseObjectsSetResult, CompanyOperationsRepositoryError> {
                    let objects =
                        load_database_objects(&connection, company_operations_write_failed_owned)?;
                    let desired_status = if enabled { "ENABLED" } else { "DISABLED" };
                    let ordered_constraints =
                        ordered_constraints_for_transition(&objects.constraints, enabled);
                    let total = objects
                        .triggers
                        .iter()
                        .filter(|trigger| trigger.status != desired_status)
                        .count()
                        + ordered_constraints
                            .iter()
                            .filter(|constraint| constraint.status != desired_status)
                            .count();
                    let mut items: Vec<DatabaseObjectOperationOutcome> = Vec::new();
                    let mut processed = 0usize;
                    let mut succeeded_count = 0usize;
                    let mut failed_count = 0usize;
                    let mut last_progress_emit = Instant::now();
                    let report_progress =
                        |processed: usize, succeeded_count: usize, failed_count: usize| {
                            on_progress(DatabaseObjectsProgress {
                                enabled,
                                total,
                                processed,
                                succeeded_count,
                                failed_count,
                            });
                        };
                    report_progress(0, 0, 0);

                    for trigger in &objects.triggers {
                        if trigger.status == desired_status {
                            continue;
                        }
                        let outcome = connection
                            .execute(&trigger_set_sql(&trigger.name, enabled), &[])
                            .map(|_| ())
                            .map_err(|error| oracle_error_diagnostic(&error));
                        let item = database_object_operation_outcome(
                            "trigger",
                            &trigger.name,
                            None,
                            outcome,
                        );
                        if item.success {
                            succeeded_count += 1;
                        } else {
                            failed_count += 1;
                        }
                        items.push(item);
                        processed += 1;
                        if processed == total
                            || last_progress_emit.elapsed() >= DATABASE_OBJECTS_PROGRESS_INTERVAL
                        {
                            report_progress(processed, succeeded_count, failed_count);
                            last_progress_emit = Instant::now();
                        }
                    }

                    for constraint in ordered_constraints {
                        if constraint.status == desired_status {
                            continue;
                        }
                        let outcome = connection
                            .execute(
                                &constraint_set_sql(
                                    &constraint.table_name,
                                    &constraint.name,
                                    enabled,
                                ),
                                &[],
                            )
                            .map(|_| ())
                            .map_err(|error| oracle_error_diagnostic(&error));
                        let item = database_object_operation_outcome(
                            "constraint",
                            &constraint.name,
                            Some(&constraint.table_name),
                            outcome,
                        );
                        if item.success {
                            succeeded_count += 1;
                        } else {
                            failed_count += 1;
                        }
                        items.push(item);
                        processed += 1;
                        if processed == total
                            || last_progress_emit.elapsed() >= DATABASE_OBJECTS_PROGRESS_INTERVAL
                        {
                            report_progress(processed, succeeded_count, failed_count);
                            last_progress_emit = Instant::now();
                        }
                    }

                    Ok(DatabaseObjectsSetResult {
                        enabled,
                        items,
                        succeeded_count,
                        failed_count,
                    })
                })();
            let _ = connection.set_call_timeout(Some(ORACLE_OPERATION_TIMEOUT));
            result
        })
        .await
        .map_err(|_| CompanyOperationsRepositoryError::WriteFailed)?;

        audit.append_company_operations_audit(
            if enabled {
                "enable_database_objects"
            } else {
                "disable_database_objects"
            },
            "schema",
            None,
            result.as_ref().map_or(0, |value| value.items.len()),
            result
                .as_ref()
                .map_or(0, |value| value.succeeded_count as i64),
            result.as_ref().map_or("failed", |value| {
                if value.failed_count == 0 {
                    "success"
                } else {
                    "partial"
                }
            }),
        );
        result
    }
}

#[cfg(test)]
mod tests {
    use super::{
        COMPANIES_SQL, CREDITOS_COUNT_BY_COMPANY_AND_PERIOD_SQL, CREDITOS_COUNT_BY_COMPANY_SQL,
        CREDITOS_DELETE_BY_COMPANY_AND_PERIOD_SQL, CREDITOS_DELETE_BY_COMPANY_SQL,
        CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_AND_PERIOD_SQL,
        CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_SQL,
        CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
        CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_SQL, CompanyFinancialMovementBind,
        DBA_SESSION_TO_KILL_SQL, DBA_USERS_SQL, FINANCEIRO_CLEAR_ORDER_ID_SQL,
        FINANCEIRO_CLEAR_OUR_NUMBER_SQL, FINANCEIRO_DELETE_BY_ROW_SQL,
        FINANCEIRO_DOCUMENT_ID_BY_ROW_SQL, FINANCEIRO_FLUXO_DELETE_BY_FINANCEIRO_ROW_SQL,
        FINANCEIRO_ROW_LINKED_COUNT_SQL, FINANCEIRO_SET_DOCUMENT_ID_BY_ROW_SQL,
        MOVEMENT_CLEANUP_ANALYSIS_SQL, MOVEMENT_TABLE_OWNERSHIP_SQL, ORACLE_DATAFILES_SQL,
        ORACLE_INSTANCE_INFO_SQL, ORACLE_PARAMETERS_SQL, ORACLE_POOL_GET_MODE,
        ORACLE_POOL_MAX_CONNECTIONS, ORACLE_TABLESPACE_SUMMARY_SQL, OracleProductRepository,
        clear_active_session, company_financial_movements_count_query,
        company_financial_movements_query, create_user_statements, disconnect_session_sql,
        drop_user_ddl_call_timeout, drop_user_sql, ensure_not_current_session, kill_session_sql,
        make_connection_snapshot, movement_cleanup_call_timeout, movement_cleanup_count_sql,
        next_oracle_generation, oracle_connect_string, oracle_error_diagnostic,
        replace_active_session, session_disconnect_is_already_handled, session_is_marked_for_kill,
        split_sql_statements, validate_live_session,
    };
    use crate::application::dba::{DbaRepositoryError, DbaSession};
    use crate::application::oracle::{
        CompanyFinancialMovementsFilter, FinancialAccountTypeFilter, FinancialPeriodDateType,
        FinancialPeriodFilter, FinancialStatusFilter, OracleDiagnostic,
    };
    use crate::application::oracle::{
        OracleRepository, OracleRepositoryError, OracleSessionSnapshot, OracleSessionSnapshotError,
        validate_session_snapshot,
    };
    use oracle::pool::GetMode;

    #[test]
    fn successful_connection_snapshot_generations_increase_and_use_fixed_endpoint_metadata() {
        let mut active_session = None;
        let (_, first) = replace_active_session(
            &mut active_session,
            Ok((
                (),
                make_connection_snapshot(
                    "ADMIN".to_owned(),
                    "ADMIN".to_owned(),
                    "192.168.0.206".to_owned(),
                    "19.3.0.0.0".to_owned(),
                    next_oracle_generation().unwrap(),
                ),
            )),
        )
        .unwrap();
        let (_, second) = replace_active_session(
            &mut active_session,
            Ok((
                (),
                make_connection_snapshot(
                    "REPORT".to_owned(),
                    "REPORT".to_owned(),
                    "192.168.0.207".to_owned(),
                    "19.3.0.0.0".to_owned(),
                    next_oracle_generation().unwrap(),
                ),
            )),
        )
        .unwrap();

        assert!(second.generation > first.generation);
        assert_eq!(first.port, 1521);
        assert_eq!(first.service, "ORCL");
        assert_eq!(first.schema, "ADMIN");
        assert_eq!(active_session, Some(second));
    }

    #[test]
    fn failed_connection_attempt_keeps_the_previous_session_snapshot() {
        let previous = make_connection_snapshot(
            "ADMIN".to_owned(),
            "ADMIN".to_owned(),
            "192.168.0.206".to_owned(),
            "19.3.0.0.0".to_owned(),
            next_oracle_generation().unwrap(),
        );
        let mut active_session = Some(previous.clone());
        let failed_attempt: Result<((), OracleSessionSnapshot), OracleRepositoryError> =
            Err(OracleRepositoryError::Unavailable);

        assert_eq!(
            replace_active_session(&mut active_session, failed_attempt),
            Err(OracleRepositoryError::Unavailable)
        );
        assert_eq!(active_session, Some(previous));
    }

    #[test]
    fn disconnect_clears_the_session_snapshot_and_invalidates_reads() {
        let previous = make_connection_snapshot(
            "ADMIN".to_owned(),
            "ADMIN".to_owned(),
            "192.168.0.206".to_owned(),
            "19.3.0.0.0".to_owned(),
            next_oracle_generation().unwrap(),
        );
        let mut active_session = Some(previous.clone());

        clear_active_session(&mut active_session);

        assert_eq!(active_session, None);
        assert_eq!(
            validate_session_snapshot(active_session.as_ref(), Some(previous.generation)),
            Err(OracleSessionSnapshotError::NotConnected)
        );
    }

    #[test]
    fn shared_oracle_pool_has_one_connection_and_a_finite_acquisition_timeout() {
        assert_eq!(ORACLE_POOL_MAX_CONNECTIONS, 1);
        assert_eq!(
            ORACLE_POOL_GET_MODE,
            GetMode::TimedWait(std::time::Duration::from_secs(30))
        );
    }

    #[test]
    fn driver_errors_without_oracle_diagnostics_use_safe_fallback_text() {
        let error = oracle::Error::new(
            oracle::ErrorKind::InternalError,
            "private SQL and bind values must not be forwarded",
        );

        let diagnostic = oracle_error_diagnostic(&error);

        assert_eq!(diagnostic.code, None);
        assert_eq!(diagnostic.message, "Oracle client operation failed.");
    }

    #[test]
    #[allow(deprecated)]
    fn driver_oracle_error_preserves_its_original_code_and_message() {
        let error = oracle::Error::OciError(oracle::DbError::new(
            942,
            0,
            "ORA-00942: table or view does not exist",
            "dpiConn_prepareStmt",
            "",
        ));

        assert_eq!(
            oracle_error_diagnostic(&error),
            crate::application::oracle::OracleDiagnostic::new(
                Some("ORA-00942".to_owned()),
                "ORA-00942: table or view does not exist",
            )
        );
    }

    #[test]
    fn builds_easy_connect_string_with_the_fixed_oracle_endpoint() {
        assert_eq!(
            oracle_connect_string("192.168.0.206"),
            "//192.168.0.206:1521/ORCL?connect_timeout=30sec&transport_connect_timeout=10sec&retry_count=0"
        );
    }

    #[test]
    fn builds_users_query_with_the_legacy_tablespace_filter() {
        assert!(DBA_USERS_SQL.contains("DEFAULT_TABLESPACE = 'DADOS'"));
        assert!(DBA_USERS_SQL.contains("DBA_USERS"));
        assert!(DBA_USERS_SQL.contains("DBA_SEGMENTS"));
    }

    #[test]
    fn movement_cleanup_analysis_lists_tables_for_real_row_counts() {
        // Regression: USER_TABLES.NUM_ROWS is only an optimizer estimate
        // (NULL/0 for tables without gathered statistics); using it hid
        // every deletable table. The analysis lists only table names and
        // counts real rows per deletable table afterwards.
        assert!(MOVEMENT_CLEANUP_ANALYSIS_SQL.contains("TABLE_NAME"));
        assert!(MOVEMENT_CLEANUP_ANALYSIS_SQL.contains("FROM USER_TABLES"));
        assert!(!MOVEMENT_CLEANUP_ANALYSIS_SQL.contains("NUM_ROWS"));
        assert!(MOVEMENT_CLEANUP_ANALYSIS_SQL.starts_with("SELECT "));
    }

    #[test]
    fn movement_cleanup_count_sql_quotes_validated_table_names_and_rejects_invalid_ones() {
        assert_eq!(
            movement_cleanup_count_sql(" movimentos "),
            Some("SELECT COUNT(*) FROM \"MOVIMENTOS\"".to_owned())
        );
        assert_eq!(
            movement_cleanup_count_sql("ITENS_MOVIMENTO"),
            Some("SELECT COUNT(*) FROM \"ITENS_MOVIMENTO\"".to_owned())
        );
        for invalid in [
            "",
            "MOVIMENTOS; DROP TABLE X",
            "MOVIMENTOS\"",
            "TABELA COM ESPACO",
            "1_TABELA",
        ] {
            assert_eq!(movement_cleanup_count_sql(invalid), None, "{invalid}");
        }
    }

    #[test]
    fn movement_cleanup_waits_for_oracle_without_a_call_timeout() {
        assert_eq!(movement_cleanup_call_timeout(), None);
    }

    #[tokio::test]
    async fn movement_cleanup_gate_blocks_concurrent_personalizada_and_selection_cleanups() {
        let repository = OracleProductRepository::new();
        let _guard = repository
            .movement_cleanup_gate
            .try_lock()
            .expect("gate starts free");

        assert_eq!(
            repository
                .clean_movement_tables(vec!["MOVIMENTO".to_owned()])
                .await,
            Err(OracleRepositoryError::MovementCleanupBusy)
        );
        assert_eq!(
            repository
                .clean_movement_selection(vec!["CADASTROS".to_owned()])
                .await,
            Err(OracleRepositoryError::MovementCleanupBusy)
        );
    }

    #[test]
    fn movement_cleanup_queries_are_scoped_to_the_logged_in_user() {
        // Listing and ownership checks must never widen to other schemas:
        // USER_TABLES only sees tables owned by the session user, unlike
        // ALL_TABLES/DBA_TABLES (used solely by the Backup module with an
        // explicitly chosen OWNER).
        for sql in [MOVEMENT_CLEANUP_ANALYSIS_SQL, MOVEMENT_TABLE_OWNERSHIP_SQL] {
            assert!(sql.contains("USER_TABLES"), "{sql}");
            assert!(!sql.contains("ALL_TABLES"), "{sql}");
            assert!(!sql.contains("DBA_TABLES"), "{sql}");
        }
        assert!(MOVEMENT_TABLE_OWNERSHIP_SQL.contains("TABLE_NAME = :1"));
    }

    #[test]
    fn company_summary_query_is_read_only_and_preserves_the_legacy_columns() {
        let normalized = COMPANIES_SQL.to_ascii_uppercase();

        for expected in [
            "FROM EMPRESAS E",
            "FROM CADASTROS C",
            "FROM FUNCIONARIOS C",
            "FROM FINANCEIRO F",
            "PRODUTOS_EMPRESAS PE WHERE",
            "FROM ESTOQUES ET",
            "QTD_FINANCEIRO_EMPRESA",
            "QTD_PRODUTOS_EMPRESA",
            "QTD_ESTOQUE_EMPRESA",
            "ORDER BY RAZAO_SOCIAL",
            "TRUNC(SUM(ESTOQUE_ATUAL),4)",
        ] {
            assert!(normalized.contains(expected), "query is missing {expected}");
        }

        assert!(!normalized.contains("INSERT "));
        assert!(!normalized.contains("UPDATE "));
        assert!(!normalized.contains("DELETE "));
        assert!(!normalized.contains("DROP "));
    }

    #[test]
    fn company_financial_movements_query_is_read_only_bounded_and_scoped_by_company() {
        let (sql, binds) =
            company_financial_movements_query(&CompanyFinancialMovementsFilter::default());
        let normalized = sql.to_ascii_uppercase();

        for expected in [
            "FROM FINANCEIRO F",
            "LEFT JOIN CADASTROS C",
            "WHERE F.EMPRESA_ID = :1",
            "AND F.TIPO_CONTA IN ('CR','CP')",
            "ORDER BY F.DT_VENCTO, F.ROWID",
            "ROWNUM AS RN",
            "RN > :2 AND RN <= :3",
            "CADASTRO NÃO ENCONTRADO",
        ] {
            assert!(normalized.contains(expected), "query is missing {expected}");
        }

        assert_eq!(
            binds,
            vec![
                CompanyFinancialMovementBind::Limit(0),
                CompanyFinancialMovementBind::Limit(50),
            ]
        );
        assert!(!normalized.contains("INSERT "));
        assert!(!normalized.contains("UPDATE "));
        assert!(!normalized.contains("DELETE "));
        assert!(!normalized.contains("DROP "));
        assert!(!normalized.contains("TRUNCATE "));
    }

    #[test]
    fn financial_write_queries_bind_empresa_id_as_text() {
        // Regression for ORA-01722: EMPRESA_ID is VARCHAR2(18) (company id
        // with CNPJ mask). Comparing it with TO_NUMBER(:n) makes Oracle try
        // to convert the identifier/value to a number and fail.
        for sql in [
            FINANCEIRO_ROW_LINKED_COUNT_SQL,
            FINANCEIRO_FLUXO_DELETE_BY_FINANCEIRO_ROW_SQL,
            FINANCEIRO_DELETE_BY_ROW_SQL,
            FINANCEIRO_CLEAR_ORDER_ID_SQL,
            FINANCEIRO_CLEAR_OUR_NUMBER_SQL,
            FINANCEIRO_DOCUMENT_ID_BY_ROW_SQL,
            FINANCEIRO_SET_DOCUMENT_ID_BY_ROW_SQL,
            CREDITOS_COUNT_BY_COMPANY_SQL,
            CREDITOS_COUNT_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_SQL,
            CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_SQL,
            CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_DELETE_BY_COMPANY_SQL,
            CREDITOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
        ] {
            assert!(sql.contains("EMPRESA_ID = :"), "missing text bind: {sql}");
            assert!(!sql.to_ascii_uppercase().contains("TO_NUMBER"), "{sql}");
            assert!(!sql.to_ascii_uppercase().contains("TRUNCATE"), "{sql}");
        }

        for sql in [
            CREDITOS_COUNT_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_MOVIMENTOS_CEMITERIO_DELETE_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_MOVIMENTOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
            CREDITOS_DELETE_BY_COMPANY_AND_PERIOD_SQL,
        ] {
            assert!(
                sql.contains("TRUNC(C.DATA_CADASTRO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD')"),
                "period cutoff is missing: {sql}"
            );
        }
    }

    #[test]
    fn company_financial_movements_query_derives_legacy_predicates_from_typed_filters() {
        let (sql, binds) = company_financial_movements_query(&CompanyFinancialMovementsFilter {
            account_type: FinancialAccountTypeFilter::Receivable,
            status: FinancialStatusFilter::SettledOrCancelled,
            period: Some(FinancialPeriodFilter {
                date_type: FinancialPeriodDateType::Due,
                start_date: "2026-01-01".to_owned(),
                end_date: "2026-12-31".to_owned(),
            }),
            page: Some(2),
            page_size: Some(50),
        });
        let normalized = sql.to_ascii_uppercase();

        for expected in [
            "AND F.TIPO_CONTA = 'CR'",
            "AND F.STATUS IN ('B','C')",
            "AND TRUNC(F.DT_VENCTO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD')",
            "RN > :4 AND RN <= :5",
        ] {
            assert!(normalized.contains(expected), "query is missing {expected}");
        }

        assert_eq!(
            binds,
            vec![
                CompanyFinancialMovementBind::Text("2026-01-01".to_owned()),
                CompanyFinancialMovementBind::Text("2026-12-31".to_owned()),
                CompanyFinancialMovementBind::Limit(50),
                CompanyFinancialMovementBind::Limit(100),
            ]
        );
        assert!(!normalized.contains("INSERT "));
        assert!(!normalized.contains("UPDATE "));
        assert!(!normalized.contains("DELETE "));
        assert!(!normalized.contains("DROP "));
    }

    #[test]
    fn company_financial_movements_count_query_reuses_the_same_predicates() {
        let (sql, binds) =
            company_financial_movements_count_query(&CompanyFinancialMovementsFilter {
                account_type: FinancialAccountTypeFilter::Receivable,
                status: FinancialStatusFilter::SettledOrCancelled,
                period: Some(FinancialPeriodFilter {
                    date_type: FinancialPeriodDateType::Due,
                    start_date: "2026-01-01".to_owned(),
                    end_date: "2026-12-31".to_owned(),
                }),
                page: Some(2),
                page_size: Some(50),
            });
        let normalized = sql.to_ascii_uppercase();

        for expected in [
            "SELECT COUNT(*) AS TOTAL_COUNT",
            "FROM FINANCEIRO F",
            "LEFT JOIN CADASTROS C",
            "WHERE F.EMPRESA_ID = :1",
            "AND F.TIPO_CONTA = 'CR'",
            "AND F.STATUS IN ('B','C')",
            "AND TRUNC(F.DT_VENCTO) BETWEEN TO_DATE(:2, 'YYYY-MM-DD') AND TO_DATE(:3, 'YYYY-MM-DD')",
        ] {
            assert!(normalized.contains(expected), "query is missing {expected}");
        }

        assert_eq!(
            binds,
            vec![
                CompanyFinancialMovementBind::Text("2026-01-01".to_owned()),
                CompanyFinancialMovementBind::Text("2026-12-31".to_owned()),
            ]
        );
        assert!(!normalized.contains("ORDER BY"));
        assert!(!normalized.contains("RN >"));
        assert!(!normalized.contains("INSERT "));
        assert!(!normalized.contains("UPDATE "));
        assert!(!normalized.contains("DELETE "));
        assert!(!normalized.contains("DROP "));
    }

    #[test]
    fn instance_info_query_covers_version_global_name_and_startup_time() {
        let query = ORACLE_INSTANCE_INFO_SQL.to_ascii_uppercase();

        for expected in [
            "V$VERSION",
            "BANNER_FULL",
            "GLOBAL_NAME",
            "V$INSTANCE",
            "STARTUP_TIME",
        ] {
            assert!(query.contains(expected), "query is missing {expected}");
        }
        assert!(!query.contains("UPDATE "));
        assert!(!query.contains("DELETE "));
        assert!(!query.contains("DROP "));
    }

    #[test]
    fn tablespace_summary_preserves_tablespaces_with_zero_free_space() {
        let query = ORACLE_TABLESPACE_SUMMARY_SQL.to_ascii_uppercase();

        for expected in [
            "DBA_DATA_FILES",
            "DBA_FREE_SPACE",
            "LEFT JOIN",
            "NVL(",
            "TOTAL_MB",
            "USED_MB",
            "FREE_MB",
            "USED_PERCENT",
            "FREE_PERCENT",
        ] {
            assert!(query.contains(expected), "query is missing {expected}");
        }
    }

    #[test]
    fn datafiles_query_returns_legacy_metadata_without_a_row_filter() {
        let query = ORACLE_DATAFILES_SQL.to_ascii_uppercase();

        for expected in [
            "DBA_DATA_FILES",
            "TABLESPACE_NAME",
            "FILE_NAME",
            "ONLINE_STATUS",
            "AUTOEXTENSIBLE",
            "SIZE_GB",
            "ORDER BY TABLESPACE_NAME",
        ] {
            assert!(query.contains(expected), "query is missing {expected}");
        }
        assert!(!query.contains("ROWNUM"));
        assert!(!query.contains("FETCH FIRST"));
    }

    #[test]
    fn oracle_parameters_query_covers_the_legacy_views_and_settings() {
        let query = ORACLE_PARAMETERS_SQL.to_ascii_uppercase();

        for expected in [
            "V$PARAMETER",
            "OPEN_CURSORS",
            "PROCESSES",
            "FILESYSTEMIO_OPTIONS",
            "DISK_ASYNCH_IO",
            "GV$DATABASE",
            "DBA_DIRECTORIES",
            "DATA_PUMP_DIR",
            "ALL_DIRECTORIES",
            "NLS_DATABASE_PARAMETERS",
            "0_INSTALL_ORACLE",
            "0_PLATAFORM",
            "PGA_AGGREGATE_TARGET",
            "ORDER BY PARAMETER",
        ] {
            assert!(query.contains(expected), "query is missing {expected}");
        }

        assert!(!query.contains("INSERT "));
        assert!(!query.contains("UPDATE "));
        assert!(!query.contains("DELETE "));
        assert!(!query.contains("DROP "));
    }

    #[test]
    fn builds_drop_statement_from_a_validated_username() {
        assert_eq!(drop_user_sql("admin"), "DROP USER ADMIN CASCADE");
    }

    #[test]
    fn drop_user_ddl_waits_for_oracle_without_a_call_timeout() {
        assert_eq!(drop_user_ddl_call_timeout(), None);
    }

    fn dba_session(status: Option<&str>) -> DbaSession {
        DbaSession {
            sid: 13,
            serial: 5039,
            username: Some("ADMIN".to_owned()),
            status: status.map(str::to_owned),
            os_user: None,
            machine: None,
            terminal: None,
            program: None,
            module: None,
            logon_time: None,
        }
    }

    #[test]
    fn skips_disconnect_for_sessions_already_marked_for_kill() {
        assert!(session_is_marked_for_kill(&dba_session(Some("KILLED"))));
        assert!(session_is_marked_for_kill(&dba_session(Some("killed"))));
        assert!(!session_is_marked_for_kill(&dba_session(Some("INACTIVE"))));
        assert!(!session_is_marked_for_kill(&dba_session(None)));
    }

    #[test]
    fn ignores_only_missing_or_already_marked_session_errors_when_disconnecting() {
        for code in ["ORA-00030", "ORA-00031"] {
            assert!(session_disconnect_is_already_handled(
                &OracleDiagnostic::new(Some(code.to_owned()), "session already gone")
            ));
        }

        assert!(!session_disconnect_is_already_handled(
            &OracleDiagnostic::new(
                Some("ORA-01031".to_owned()),
                "ORA-01031: insufficient privileges"
            )
        ));
        assert!(!session_disconnect_is_already_handled(
            &OracleDiagnostic::new(None, "driver error")
        ));
    }

    #[test]
    fn renders_the_embedded_user_template_with_every_username_placeholder_replaced() {
        let rendered = create_user_statements("NEW_USER").unwrap();
        let statements = split_sql_statements(&rendered)
            .unwrap()
            .into_iter()
            .map(str::to_ascii_uppercase)
            .collect::<Vec<_>>();

        assert!(statements.len() > 5);
        assert!(statements[0].contains("CREATE USER NEW_USER"));
        assert!(
            statements
                .iter()
                .any(|statement| statement.contains("GRANT CONNECT TO NEW_USER"))
        );
        assert!(
            statements
                .iter()
                .any(|statement| { statement.starts_with("BEGIN") && statement.contains("END;") })
        );
        assert!(
            statements
                .iter()
                .all(|statement| !statement.contains(":VUSUARIO"))
        );
    }

    #[test]
    fn refuses_to_render_a_user_template_with_an_invalid_identifier() {
        assert!(create_user_statements("NEW_USER; DROP USER ADMIN").is_err());
    }

    #[test]
    fn user_creation_audit_requires_a_configured_log_directory() {
        let repository = OracleProductRepository::new();

        assert!(
            repository
                .append_user_creation_audit("NEW_USER", None, 5, "started")
                .is_err()
        );
    }

    #[test]
    fn builds_disconnect_statement_from_numeric_identifiers() {
        assert_eq!(
            disconnect_session_sql(13, 5039),
            "ALTER SYSTEM DISCONNECT SESSION '13,5039' IMMEDIATE"
        );
    }

    #[test]
    fn builds_kill_statement_from_numeric_identifiers() {
        assert_eq!(
            kill_session_sql(13, 5039),
            "ALTER SYSTEM KILL SESSION '13,5039' IMMEDIATE"
        );
    }

    #[test]
    fn session_kill_uses_a_fixed_query_bound_to_the_selected_identity() {
        assert!(DBA_SESSION_TO_KILL_SQL.contains("FROM V$SESSION"));
        assert!(DBA_SESSION_TO_KILL_SQL.contains("SID = :1"));
        assert!(DBA_SESSION_TO_KILL_SQL.contains("SERIAL# = :2"));
        assert!(DBA_SESSION_TO_KILL_SQL.contains("USERNAME = :3"));
        assert!(!DBA_SESSION_TO_KILL_SQL.contains("DISCONNECT SESSION"));
    }

    #[test]
    fn validates_the_live_session_identity_before_killing() {
        assert_eq!(
            validate_live_session(13, 5039, "EMILIOR", Some((13, 5039, "EMILIOR"))),
            Ok(())
        );
        assert_eq!(
            validate_live_session(13, 5039, "EMILIOR", Some((13, 5040, "EMILIOR"))),
            Err(DbaRepositoryError::SessionNotFound)
        );
        assert_eq!(
            validate_live_session(13, 5039, "EMILIOR", None),
            Err(DbaRepositoryError::SessionNotFound)
        );
    }

    #[test]
    fn refuses_to_kill_the_current_oracle_session() {
        assert_eq!(
            ensure_not_current_session(13, 13),
            Err(DbaRepositoryError::CannotKillCurrentSession)
        );
        assert_eq!(ensure_not_current_session(14, 13), Ok(()));
    }

    #[test]
    fn company_operation_statements_use_quoted_identifiers_and_positional_binds() {
        let target = crate::application::company_operations::CompanyOperationTarget {
            table_name: "FINANCEIRO".to_owned(),
            column_name: "EMPRESA_ID".to_owned(),
        };

        assert_eq!(
            super::cnpj_change_update_sql(&target),
            "UPDATE \"FINANCEIRO\" SET \"EMPRESA_ID\" = :1 WHERE \"EMPRESA_ID\" = :2"
        );
        let empresa_uso = crate::application::company_operations::CompanyOperationTarget {
            table_name: "EMPRESAS".to_owned(),
            column_name: "EMPRESA_USO".to_owned(),
        };
        assert_eq!(
            super::cnpj_change_update_sql(&empresa_uso),
            "UPDATE \"EMPRESAS\" E SET \"EMPRESA_USO\" = :1 WHERE E.\"EMPRESA_USO\" = :2 OR (E.\"EMPRESA_USO\" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM \"EMPRESAS\" P WHERE P.\"EMPRESA_ID\" = E.\"EMPRESA_USO\"))"
        );
        assert_eq!(
            super::company_delete_sql(&target),
            "DELETE FROM \"FINANCEIRO\" WHERE \"EMPRESA_ID\" = :1"
        );
        assert_eq!(
            super::trigger_set_sql("TRG_X", false),
            "ALTER TRIGGER \"TRG_X\" DISABLE"
        );
        assert_eq!(
            super::constraint_set_sql("TAB_A", "FK_X", true),
            "ALTER TABLE \"TAB_A\" ENABLE CONSTRAINT \"FK_X\""
        );
    }

    #[test]
    fn constraint_transition_orders_foreign_keys_around_parent_keys() {
        use crate::application::company_operations::DatabaseConstraintInfo;

        let constraints = vec![
            DatabaseConstraintInfo {
                name: "PK_A".to_owned(),
                table_name: "A".to_owned(),
                constraint_type: "P".to_owned(),
                status: "ENABLED".to_owned(),
            },
            DatabaseConstraintInfo {
                name: "FK_B_A".to_owned(),
                table_name: "B".to_owned(),
                constraint_type: "R".to_owned(),
                status: "ENABLED".to_owned(),
            },
            DatabaseConstraintInfo {
                name: "CK_A".to_owned(),
                table_name: "A".to_owned(),
                constraint_type: "C".to_owned(),
                status: "ENABLED".to_owned(),
            },
            DatabaseConstraintInfo {
                name: "U_A2".to_owned(),
                table_name: "A".to_owned(),
                constraint_type: "U".to_owned(),
                status: "ENABLED".to_owned(),
            },
            DatabaseConstraintInfo {
                name: "FK_C_A".to_owned(),
                table_name: "C".to_owned(),
                constraint_type: "R".to_owned(),
                status: "ENABLED".to_owned(),
            },
        ];

        let disable_order = super::ordered_constraints_for_transition(&constraints, false)
            .into_iter()
            .map(|constraint| constraint.name.as_str())
            .collect::<Vec<_>>();
        assert_eq!(
            disable_order,
            vec!["FK_B_A", "FK_C_A", "PK_A", "CK_A", "U_A2"]
        );

        let enable_order = super::ordered_constraints_for_transition(&constraints, true)
            .into_iter()
            .map(|constraint| constraint.name.as_str())
            .collect::<Vec<_>>();
        assert_eq!(
            enable_order,
            vec!["PK_A", "CK_A", "U_A2", "FK_B_A", "FK_C_A"]
        );
    }

    #[test]
    fn database_objects_progress_serializes_camel_case_counts() {
        let progress = crate::application::company_operations::DatabaseObjectsProgress {
            enabled: false,
            total: 10,
            processed: 4,
            succeeded_count: 3,
            failed_count: 1,
        };

        let value = serde_json::to_value(&progress).unwrap();

        assert_eq!(value["enabled"], false);
        assert_eq!(value["total"], 10);
        assert_eq!(value["processed"], 4);
        assert_eq!(value["succeededCount"], 3);
        assert_eq!(value["failedCount"], 1);
    }

    #[test]
    fn company_deletion_validation_counts_are_scoped_by_empresa_id() {
        for sql in [
            super::COMPANY_REGISTRATIONS_COUNT_SQL,
            super::COMPANY_EMPLOYEES_COUNT_SQL,
            super::COMPANY_STOCK_TRANSFER_REFERENCES_COUNT_SQL,
        ] {
            let normalized = sql.to_ascii_uppercase();
            assert!(normalized.starts_with("SELECT COUNT(*) FROM "));
            assert!(normalized.contains(":1"));
        }
        assert!(super::COMPANY_REGISTRATIONS_COUNT_SQL.contains("FROM CADASTROS"));
        assert!(super::COMPANY_EMPLOYEES_COUNT_SQL.contains("FROM FUNCIONARIOS"));
        let transfers = super::COMPANY_STOCK_TRANSFER_REFERENCES_COUNT_SQL.to_ascii_uppercase();
        assert!(transfers.contains("FROM TRANSFERENCIA_ESTOQUE"));
        assert!(transfers.contains(":1 IN (T.EMPRESA_ORIGEM, T.EMPRESA_DESTINO)"));
        assert!(transfers.contains("NOT EXISTS (SELECT 1 FROM EMPRESAS"));
        assert!(!transfers.contains("DELETE"));
        assert!(!transfers.contains("UPDATE"));
    }

    #[test]
    fn company_operation_discovery_is_scoped_to_the_connected_schema() {
        let normalized = super::COMPANY_OPERATION_DISCOVERY_SQL.to_ascii_uppercase();

        assert!(normalized.contains("USER_TAB_COLUMNS"));
        assert!(!normalized.contains("USER_COLS"));
        assert!(normalized.contains("USER_TABLES"));
        assert!(normalized.contains("'EMPRESA_ID'"));
        assert!(normalized.contains("'SIAC_EMPRESA_ID'"));
        assert!(normalized.contains("'EMPRESA_ALTERACAO'"));
        assert!(normalized.contains("'EMPRESA_USO'"));
        assert!(super::DATABASE_TRIGGERS_SQL.contains("USER_TRIGGERS"));
        assert!(super::DATABASE_CONSTRAINTS_SQL.contains("USER_CONSTRAINTS"));
    }

    #[test]
    fn company_operation_writes_wait_for_oracle_without_a_call_timeout() {
        assert_eq!(super::company_operation_write_call_timeout(), None);
    }

    #[test]
    fn database_objects_operations_wait_for_oracle_without_a_call_timeout() {
        assert_eq!(super::database_objects_call_timeout(), None);
    }

    #[test]
    fn company_operation_table_count_is_distinct() {
        let targets = vec![
            super::CompanyOperationTarget {
                table_name: "FINANCEIRO".to_owned(),
                column_name: "EMPRESA_ID".to_owned(),
            },
            super::CompanyOperationTarget {
                table_name: "FINANCEIRO".to_owned(),
                column_name: "EMPRESA_ALTERACAO".to_owned(),
            },
            super::CompanyOperationTarget {
                table_name: "EMPRESAS".to_owned(),
                column_name: "EMPRESA_ID".to_owned(),
            },
        ];

        assert_eq!(super::count_distinct_company_tables(&targets), 2);
    }
}
