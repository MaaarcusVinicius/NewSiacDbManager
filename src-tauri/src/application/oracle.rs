use std::{future::Future, net::Ipv4Addr};

use serde::Serialize;
use thiserror::Error;
use zeroize::Zeroizing;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleDiagnostic {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    pub message: String,
}

impl OracleDiagnostic {
    pub fn new(code: Option<String>, message: &str) -> Self {
        Self {
            code,
            message: message.to_owned(),
        }
    }
}

pub struct OracleCredentials {
    username: String,
    password: Zeroizing<String>,
    server_ip: String,
}

impl OracleCredentials {
    pub fn new(username: String, password: String, server_ip: String) -> Self {
        Self {
            username,
            password: Zeroizing::new(password),
            server_ip,
        }
    }

    fn is_valid(&self) -> bool {
        !self.username.trim().is_empty()
            && !self.password.is_empty()
            && self.server_ip.parse::<Ipv4Addr>().is_ok()
    }

    pub fn into_parts(self) -> (String, Zeroizing<String>, String) {
        (self.username, self.password, self.server_ip)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleSessionSnapshot {
    pub username: String,
    pub schema: String,
    pub server_ip: String,
    pub port: u16,
    pub service: String,
    pub generation: u64,
    pub server_version: String,
}

pub type OracleConnectionInfo = OracleSessionSnapshot;

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleSessionSnapshotError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle session generation is stale")]
    StaleGeneration { expected: u64, actual: u64 },
}

pub fn validate_session_snapshot(
    snapshot: Option<&OracleSessionSnapshot>,
    expected_generation: Option<u64>,
) -> Result<OracleSessionSnapshot, OracleSessionSnapshotError> {
    let snapshot = snapshot.ok_or(OracleSessionSnapshotError::NotConnected)?;

    if let Some(expected) = expected_generation
        && expected != snapshot.generation
    {
        return Err(OracleSessionSnapshotError::StaleGeneration {
            expected,
            actual: snapshot.generation,
        });
    }

    Ok(snapshot.clone())
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveProduct {
    pub product_id: Option<String>,
    pub name: Option<String>,
    pub purchase_cost: Option<String>,
    pub price: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanySummary {
    pub company_id: Option<String>,
    pub active: Option<String>,
    pub legal_name: Option<String>,
    pub trade_name: Option<String>,
    pub employee_count: Option<String>,
    pub registration_count: Option<String>,
    pub financial_count: Option<String>,
    pub product_count: Option<String>,
    pub stock_quantity: Option<String>,
}

/// Read-only preview row of `FINANCEIRO` for one selected company.
/// Dates and the title value are serialized as strings (formatted in SQL)
/// to preserve the same representation shown by the adapter.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyFinancialMovement {
    pub company_id: Option<String>,
    pub account_type: Option<String>,
    pub document_type: Option<String>,
    pub registration_id: Option<String>,
    pub complement_id: Option<String>,
    pub client_name: Option<String>,
    pub document_id: Option<String>,
    pub order_id: Option<String>,
    pub title_value: Option<String>,
    pub status: Option<String>,
    pub registration_date: Option<String>,
    pub issue_date: Option<String>,
    pub due_date: Option<String>,
    pub settlement_date: Option<String>,
    pub row_id: Option<String>,
}

/// One page of financial titles plus the real total for the same filters
/// (from the adapter's Oracle `COUNT`), so the UI can compute its pages
/// without ever loading every matching row.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyFinancialMovementsPage {
    pub items: Vec<CompanyFinancialMovement>,
    pub total_count: i64,
    pub page: i32,
    pub page_size: i32,
}

/// Legacy financial filters (FUNC 000014) — typed contract from the frontend.
/// The adapter derives fixed predicates from these enums only; no free text
/// or SQL ever crosses the boundary (spec:
/// `docs/plans/2026-12-09-financial-legacy-filters-spec.md`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum FinancialAccountTypeFilter {
    #[default]
    All,
    Receivable,
    Payable,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum FinancialStatusFilter {
    #[default]
    All,
    Open,
    SettledOrCancelled,
    Discounted,
    Extended,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FinancialPeriodDateType {
    Registration,
    Issue,
    Due,
    Settlement,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FinancialPeriodFilter {
    pub date_type: FinancialPeriodDateType,
    pub start_date: String,
    pub end_date: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CompanyFinancialMovementsFilter {
    pub account_type: FinancialAccountTypeFilter,
    pub status: FinancialStatusFilter,
    pub period: Option<FinancialPeriodFilter>,
    /// 1-based page requested by the UI. `None`/non-positive normalizes to
    /// the first page; the application clamps absurd values defensively.
    pub page: Option<i32>,
    /// Titles per page. The product contract is a fixed 50; the application
    /// clamps any requested size to that maximum so no unbounded scan ever
    /// reaches the adapter.
    pub page_size: Option<i32>,
}

/// Fixed page size of the financial titles preview (50 by 50, navigated
/// with the total returned by the Oracle `COUNT` of the same filters).
pub const DEFAULT_COMPANY_FINANCIAL_PAGE: i32 = 1;
pub const DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE: i32 = 50;
pub const MAX_COMPANY_FINANCIAL_PAGE_SIZE: i32 = 50;
/// Defensive page ceiling so `(page - 1) * page_size` stays well inside
/// `i32` binds; the UI only ever asks for pages up to its computed total.
pub const MAX_COMPANY_FINANCIAL_PAGE: i32 = 1_000_000;
/// Batch writes still accept at most this many ROWIDs per call (the page
/// being written holds at most one page of 50 today).
pub const MAX_FINANCIAL_MOVEMENT_ROW_IDS: usize = 5_000;

/// Batch alteration options mirroring the legacy "Opções para Alterações"
/// group (`Classe.MovimentoFinanceiro.pas:410-455`): clear `PEDIDO_ID`,
/// clear `NOSSO_NUMERO`, and/or rewrite `DOCUMENTO_ID` by prefix/suffix.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FinancialMovementAlteration {
    pub clear_order_id: bool,
    pub clear_our_number: bool,
    pub document_id_text: Option<String>,
    pub document_id_mode: FinancialDocumentIdMode,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum FinancialDocumentIdMode {
    #[default]
    Suffix,
    Prefix,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinancialMovementWriteResult {
    pub affected_rows: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinancialCreditDeletionResult {
    pub deleted_credits: i64,
}

/// One row of the legacy movement-cleanup analysis: a table of the connected
/// schema, its row count and whether the fixed protected list covers it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementCleanupTable {
    pub table_name: String,
    pub row_count: String,
    pub protected_table: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementCleanupAnalysis {
    pub tables: Vec<MovementCleanupTable>,
    pub protected_tables: Vec<String>,
    pub custom_protected_tables: Vec<String>,
    /// Reserved (fixed) tables whose protection the operator suspended
    /// for this session only (legacy protected-grid double-click). They
    /// are deletable now; reconnecting restores their protection.
    pub suspended_reserved_tables: Vec<String>,
    pub protected_count: usize,
    pub deletable_count: usize,
    pub deletable_row_count: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementCleanupResult {
    pub deleted_rows: i64,
    pub cleaned_tables: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementSelectionTable {
    pub table_name: String,
    pub row_count: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementSelectionEntity {
    pub id: String,
    pub label: String,
    pub primary_tables: Vec<String>,
    pub tables: Vec<MovementSelectionTable>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementSelectionAnalysis {
    pub entities: Vec<MovementSelectionEntity>,
    pub default_preserved_tables: Vec<String>,
    pub tables: Vec<MovementSelectionTable>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MovementSelectionEntityDefinition {
    pub id: &'static str,
    pub label: &'static str,
    pub primary_tables: &'static [&'static str],
    pub tables: &'static [&'static str],
}

/// Pre-defined groups shown in the “Seleção” tab. Checked tables are preserved;
/// unchecked tables are excluded from preservation and become delete targets
/// together with the other tables of the connected schema.
///
/// Inside each entity, tables follow the PK/FK reference order: primary tables
/// first, then history/audit, direct satellites, dependent modules (SIAI),
/// price/commercial links and the stock/lot/serial chain. A table that depends
/// on an intermediate table appears after it.
pub const MOVEMENT_SELECTION_ENTITIES: &[MovementSelectionEntityDefinition] = &[
    MovementSelectionEntityDefinition {
        id: "cadastros",
        label: "Entidade Cadastros",
        primary_tables: &["CADASTROS", "CADASTROS1"],
        tables: &[
            // Matrizes (PK própria; referência central)
            "CADASTROS",
            "CADASTROS1",
            // Extensões e auditoria das matrizes
            "CADASTROS_COMPL",
            "CADASTROS_EMPRESAS",
            "CADASTROS_HIST",
            "CADASTROS_AUD_JN",
            // Satélites e relacionamentos por CADASTRO_ID
            "CONVENIADOS",
            "DEPENDENTES",
            "BLOQUEIOS",
            "CLIENTES_AUTORIZACAO_NFE",
            "CLIENTES_VENDEDORES",
            "CLIENTE_OBSERVACAO",
            "CONTATOS_CLIENTES",
            "IMAGENS_CLIENTES",
            "ITENS_GRUPO_CLIENTES",
            "LISTA_NEGRA",
            "MOB_FREQ_VISITAS",
            "RELACIONA_CLIENTE_AVALISTA",
            "RELACIONAMENTOS",
            "REPRESENTACOES",
            "SIAC_CLIENTE_OCORRENCIAS",
            "SIAC_FORNECEDORES_EMPRESA",
            "UTILIZACOES_CADASTROS",
        ],
    },
    MovementSelectionEntityDefinition {
        id: "produtos",
        label: "Entidade Produtos/Serviços",
        primary_tables: &["PRODUTOS", "PRODUTOS_EMPRESAS"],
        tables: &[
            // Matriz do produto/serviço (PK PRODUTO_ID)
            "PRODUTOS",
            // Extensão por empresa (PK PRODUTO_ID + EMPRESA_ID; FK PRODUTOS)
            "PRODUTOS_EMPRESAS",
            // Histórico e auditoria (FK/journal de PRODUTOS e PRODUTOS_EMPRESAS)
            "PRODUTOS_HIST",
            "PRODUTOS_AUD_JN",
            "PRODUTOS_EMPRESAS_AUD_JN",
            "ALT_PRECO_PRODUTOS",
            // Satélites cadastrais diretos (FK/PRODUTO_ID)
            "CODIGO_BARRAS",
            "CODIGO_ORIGINAIS",
            "PRODUTOS_NVE",
            "SIAC_CLASSEPRODUTO",
            "CARACTERISTICAS_PRODUTO",
            "IMAGENS",
            "IMAGENS_PRODUTOS",
            "FATORES_CONVERSAO",
            "PRODUTOS_SEGURADORAS",
            "TRIBUTACAO_PROD_ESTADOS",
            "RELACIONAMENTOS_APLICACAO",
            "RELACIONAMENTOS_UTILIZACAO",
            "SIMILARES",
            "PRODUTOS_CULTURAS",
            "SIAC_PRODUTOS_FORNECEDORES",
            "SIAC_PRODUTOS_UND_FORN",
            // Kits: ITENS_KITS depende de CAPA_KITS (FK PRODUTO_PAI)
            "CAPA_KITS",
            "ITENS_KITS",
            // Modelo de decomposição (FK PRODUTO_MODELO_ID -> PRODUTOS)
            "DECOMPOSICAO_PRODUTO_MODELO",
            // Extensões SIAI/PCP
            "SIAI_PRODUTOS",
            "SIAI_ITENS_FICHA_TECNICA",
            "SIAI_ITENS_FICHA_DECOMPOSICAO",
            "SIAI_ORDENS_MATERIAIS",
            // Preço e vínculos comerciais (FK/PRODUTO_ID)
            "TABELA_PRODUTOS_PRECOS",
            "ITENS_TABELA_PRECO",
            "PRODUTOS_CLIENTES",
            "ITENS_GRUPO_PRODUTOS",
            "SIAC_COTA_PRODUTO_VENDEDOR",
            // Estoque, endereço, lote e série (FK/PRODUTO_ID; LOTE_PRODUTO antes de ESTOQUES_LOTE)
            "ESTOQUES",
            "DEPOSITOS_PRODUTOS",
            "ENDERECOS_ESTOQUE",
            "ESTOQUES_ENDERECOS",
            "LOTE_PRODUTO",
            "ESTOQUES_LOTE",
            "SERIAIS",
            "ESTOQUES_SERIAL",
            "IDENTIFICADORES_LOTES",
        ],
    },
];

/// Outcome of adding/removing protection (legacy protected/deletable
/// double-click and “Add Lista Protegida”): the effective custom and
/// suspended-reserved lists after the change plus how many tables changed
/// protection state in the requested direction. Adding unsuspends a
/// reserved table or customizes a new one; removing deletes a custom
/// entry or suspends a reserved table for this session only.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementProtectedTablesResult {
    pub custom_protected_tables: Vec<String>,
    pub suspended_reserved_tables: Vec<String>,
    pub added_count: usize,
    pub removed_count: usize,
}

/// Validates a `YYYY-MM-DD` calendar date (strict shape + real day/month).
fn is_valid_iso_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !value
        .chars()
        .enumerate()
        .all(|(index, ch)| index == 4 || index == 7 || ch.is_ascii_digit())
    {
        return false;
    }
    let year: i64 = match value[0..4].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    let month: u32 = match value[5..7].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    let day: u32 = match value[8..10].parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    if !(1..=12).contains(&month) {
        return false;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        _ => 28,
    };
    (1..=days_in_month).contains(&day)
}

impl CompanyFinancialMovementsFilter {
    /// Normalizes/validates the period at the application boundary — before
    /// any Oracle call. Mirrors the legacy `MessageDlg` guards
    /// (`Classe.MovimentoFinanceiro.pas:259,288`) with typed errors.
    pub fn normalized(mut self) -> Result<Self, OracleApplicationError> {
        if let Some(period) = &self.period
            && (!is_valid_iso_date(&period.start_date)
                || !is_valid_iso_date(&period.end_date)
                || period.end_date < period.start_date)
        {
            return Err(OracleApplicationError::InvalidPeriod);
        }
        self.page = Some(match self.page {
            None => DEFAULT_COMPANY_FINANCIAL_PAGE,
            Some(page) if page <= 0 => DEFAULT_COMPANY_FINANCIAL_PAGE,
            Some(page) => page.min(MAX_COMPANY_FINANCIAL_PAGE),
        });
        self.page_size = Some(match self.page_size {
            None => DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE,
            Some(page_size) if page_size <= 0 => DEFAULT_COMPANY_FINANCIAL_PAGE_SIZE,
            Some(page_size) => page_size.min(MAX_COMPANY_FINANCIAL_PAGE_SIZE),
        });
        Ok(self)
    }
}

/// Fixed protected-table list ported from the legacy
/// `TClasseLimparMovimento.GerarListaTabelasProtegidas`
/// (`Classe.LimparMovimento.pas:104-174`), trimmed/uppercased/deduplicated.
/// These tables are never offered for cleanup, exactly as in the legacy.
pub const PROTECTED_MOVEMENT_TABLES: &[&str] = &[
    "ACESSO_EMPRESA",
    "AUTORIZACAO",
    "AUTORIZACAO_RELACAO_VENDAS",
    "BAN_CENTRO_CUSTOS",
    "BAN_CONFIGURACOES",
    "BAN_CONTAS_CORRENTES",
    "BAN_PARAMETROS",
    "BAN_PLANO_CENTRO",
    "BAN_PLANO_CONTAS",
    "CADASTROS",
    "CADASTROS_AUD_JN",
    "CADASTROS_COMPL",
    "CADASTROS_EMPRESAS",
    "CADASTROS_HIST",
    "CADASTROS1",
    "CAPA_GRADE",
    "CAPA_KITS",
    "CARACTERISTICAS_GRADE",
    "CARACTERISTICAS_PRODUTO",
    "CARTAO",
    "CARTAO_ITENS_TAXAS",
    "CIDADES",
    "CLASSIFICACAO_PRODUTOS",
    "CLIENTE_OBSERVACAO",
    "CLIENTES_AUTORIZACAO_NFE",
    "CLIENTES_VENDEDORES",
    "CODIGO_BARRAS",
    "CODIGO_ORIGINAIS",
    "CODIGOS_CEST",
    "CODIGOS_FISCAIS",
    "CONDICOES",
    "CONDICOES_EMPRESAS",
    "CONDICOES_FLUXO",
    "CONFIG_LISTAPRECO",
    "CONTAS_BOLETOS",
    "CONTATOS_CLIENTES",
    "CORES",
    "EMPRESA_PADRAO",
    "EMPRESAS",
    "ENDERECO_ESTOQUE_EMPRESA",
    "ESTADOS",
    "ESTOQUES",
    "ESTOQUES_LOTE",
    "ESTOQUES_SERIAL",
    "FATORES_CONVERSAO",
    "FATORES_CONVERSAO_GRADES",
    "FILTROS_GER_REL_GRAF",
    "FUNCIONARIOS",
    "GRUPO_CLIENTES",
    "GRUPO_IBSCBS",
    "GRUPO_ICMS",
    "GRUPO_IPI",
    "GRUPO_IS",
    "GRUPO_ISSQN",
    "GRUPOS",
    "IMAGENS_CLIENTES",
    "IMAGENS_PRODUTOS",
    "ITENS_GRADE",
    "ITENS_GRUPO_CLIENTES",
    "ITENS_GRUPO_IBSCBS",
    "ITENS_GRUPO_ICMS",
    "ITENS_GRUPO_IPI",
    "ITENS_GRUPO_IS",
    "ITENS_GRUPO_ISSQN",
    "ITENS_KITS",
    "LINHAS",
    "LOTE_PRODUTO",
    "MARCAS",
    "MOTIVOS_RETIRADA",
    "NEW_GRUPO_PISCOFINS",
    "NEW_ITENS_GRUPO_PISCOFINS",
    "PAISES",
    "PARAMETROS",
    "PARAMETROS_ECOMMERCE",
    "PARAMETROS1",
    "PARAMETROS2",
    "PARAMETROS3",
    "PORTADORES",
    "PRODUTOS",
    "PRODUTOS_CLIENTES",
    "PRODUTOS_EMPRESAS",
    "PRODUTOS_FAMILIAS",
    "REGIOES",
    "REGRAS_DESCONTOS",
    "REL_AUTORIZACAO",
    "REL_GRUPOS",
    "REL_PESQUISAS",
    "REL_RELATORIOS",
    "RELACIONA_CLIENTE_AVALISTA",
    "RELACIONAMENTO_NIVEIS",
    "RELACIONAMENTOS",
    "RELACIONAMENTOS_APLICACAO",
    "RELACIONAMENTOS_UTILIZACAO",
    "RETENCOES_FEDERAIS",
    "ROTAS",
    "SEGMENTOS",
    "SERIAIS",
    "SIAC_AGENDAMENTO_CLIENTE",
    "SIAC_AUTORIZACAO_REL_DINAMICOS",
    "SIAC_CFO",
    "SIAC_CFO_EMPRESA",
    "SIAC_CLIENTE_OCORRENCIAS",
    "SIAC_CONFIG_BLOQUEIO",
    "SIAC_INDICACOES",
    "SIAC_LEMBRETES",
    "SIAC_LOG_SENHAS",
    "SIAC_PRODUTOS_FORNECEDORES",
    "SIAC_RELATORIOS_COMANDOS",
    "SIAC_RELATORIOS_DINAMICOS",
    "SIAI_PROD_TERC_RELACIONA",
    "SIAI_RELACIONA_DECOMPOSICAO",
    "SIAI_RELACIONAMENTO_ITENS",
    "SIAI_RELACIONAMENTO_PRODUTO",
    "SIMILARES",
    "SITUACAO_ESPECIAL",
    "TABELA_PRECOS",
    "TIPOS_FORNECEDORES",
    "TIPOS_FUNCIONARIOS",
    "UNIDADES",
    "UTILIZACOES",
    "UTILIZACOES_CADASTROS",
    "VENDEDORES",
];

/// Normalizes a table name coming back from the analysis (or echoed by the
/// frontend for cleanup): Oracle identifier allowlist, uppercased, bounded.
pub fn normalize_movement_table_name(value: &str) -> Option<String> {
    let trimmed = value.trim().to_ascii_uppercase();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .chars()
            .next()
            .is_some_and(|ch| ch.is_ascii_alphabetic() || ch == '_')
        || !trimmed
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '$' || ch == '#')
    {
        return None;
    }
    Some(trimmed)
}

pub fn is_protected_movement_table(table_name: &str) -> bool {
    PROTECTED_MOVEMENT_TABLES.contains(&table_name)
}

/// Effective protected set for the movement cleanup: the fixed reserved
/// list minus the session-suspended reserved tables, plus the
/// session-custom tables, deduplicated (reserved first, in their fixed
/// order, then custom tables in insertion order).
pub fn merged_movement_protected_tables(
    custom_protected_tables: &[String],
    suspended_reserved_tables: &[String],
) -> Vec<String> {
    let mut merged: Vec<String> = PROTECTED_MOVEMENT_TABLES
        .iter()
        .filter(|name| !suspended_reserved_tables.contains(&name.to_string()))
        .map(|name| (*name).to_owned())
        .collect();
    for table_name in custom_protected_tables {
        if !merged.contains(table_name) {
            merged.push(table_name.clone());
        }
    }
    merged
}

/// Whether a table is effectively protected right now: custom-protected,
/// or reserved and not suspended for this session.
pub fn is_effectively_protected_movement_table(
    table_name: &str,
    custom_protected_tables: &[String],
    suspended_reserved_tables: &[String],
) -> bool {
    custom_protected_tables
        .iter()
        .any(|name| name == table_name)
        || (is_protected_movement_table(table_name)
            && !suspended_reserved_tables
                .iter()
                .any(|name| name == table_name))
}

/// Validates/normalizes operator-supplied protected-table names for the
/// add/remove use cases: same identifier allowlist as the cleanup,
/// deduplicated, bounded. Any invalid entry rejects the whole request.
fn normalize_movement_protected_names(
    table_names: &[String],
) -> Result<Vec<String>, OracleApplicationError> {
    if table_names.is_empty() || table_names.len() > 500 {
        return Err(OracleApplicationError::InvalidFilter);
    }
    let mut normalized: Vec<String> = Vec::with_capacity(table_names.len());
    for table_name in table_names {
        let normalized_name = normalize_movement_table_name(table_name)
            .ok_or(OracleApplicationError::InvalidFilter)?;
        if !normalized.contains(&normalized_name) {
            normalized.push(normalized_name);
        }
    }
    Ok(normalized)
}

/// Validates/normalizes one Oracle `ROWID` returned by our own preview.
/// The WebView may echo it back for a batch write, so it is treated as an
/// opaque identifier: trimmed, non-empty, bounded and control-free.
pub fn normalize_financial_row_id(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.chars().count() > 64
        || trimmed
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return None;
    }
    Some(trimmed.to_owned())
}

/// Normalizes a batch write target list: every row must carry a valid
/// ROWID (and, for deletion, the company/document used to clean the linked
/// `FINANCEIRO_FLUXO` rows, exactly as the legacy batch delete does).
pub fn normalize_financial_row_ids(
    row_ids: &[String],
) -> Result<Vec<String>, OracleApplicationError> {
    if row_ids.is_empty() || row_ids.len() > MAX_FINANCIAL_MOVEMENT_ROW_IDS {
        return Err(OracleApplicationError::InvalidFilter);
    }
    let mut normalized = Vec::with_capacity(row_ids.len());
    for row_id in row_ids {
        normalized
            .push(normalize_financial_row_id(row_id).ok_or(OracleApplicationError::InvalidFilter)?);
    }
    Ok(normalized)
}

impl FinancialMovementAlteration {
    pub fn normalized(self) -> Result<Self, OracleApplicationError> {
        let document_id_text = self
            .document_id_text
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(ToOwned::to_owned);
        if !self.clear_order_id && !self.clear_our_number && document_id_text.is_none() {
            return Err(OracleApplicationError::InvalidFilter);
        }
        if document_id_text
            .as_deref()
            .is_some_and(|text| text.chars().count() > 100 || text.chars().any(char::is_control))
        {
            return Err(OracleApplicationError::InvalidFilter);
        }
        Ok(Self {
            document_id_text,
            ..self
        })
    }
}

/// The frontend sends only the selected company identifier; the adapter
/// binds it to a fixed query. Reject blank/oversized/control-bearing values
/// at the application boundary before any Oracle call.
pub fn normalize_company_id(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.chars().count() > 64
        || trimmed
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return None;
    }
    Some(trimmed.to_owned())
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleRepositoryError {
    #[error("Oracle is unavailable")]
    Unavailable,
    #[error("Oracle is unavailable")]
    UnavailableWithDiagnostic(OracleDiagnostic),
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle query failed")]
    QueryFailed,
    #[error("Oracle query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("movement cleanup is already in progress")]
    MovementCleanupBusy,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleApplicationError {
    #[error("connection details are incomplete")]
    InvalidConnectionDetails,
    #[error("company identifier is invalid")]
    InvalidCompanyId,
    #[error("financial filter is invalid")]
    InvalidFilter,
    #[error("financial period is invalid")]
    InvalidPeriod,
    #[error("financial movement write failed")]
    FinancialWriteFailed,
    #[error("financial movement write failed")]
    FinancialWriteFailedWithDiagnostic(OracleDiagnostic),
    #[error("financial credit deletion failed")]
    FinancialCreditDeleteFailed,
    #[error("financial credit deletion failed")]
    FinancialCreditDeleteFailedWithDiagnostic(OracleDiagnostic),
    #[error("movement cleanup failed")]
    MovementCleanupFailed,
    #[error("movement cleanup failed")]
    MovementCleanupFailedWithDiagnostic(OracleDiagnostic),
    #[error("movement cleanup is already in progress")]
    MovementCleanupBusy,
    #[error("Oracle is unavailable")]
    Unavailable,
    #[error("Oracle is unavailable")]
    UnavailableWithDiagnostic(OracleDiagnostic),
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle query failed")]
    QueryFailed,
    #[error("Oracle query failed")]
    QueryFailedWithDiagnostic(OracleDiagnostic),
}

pub trait OracleRepository: Send + Sync {
    fn connect(
        &self,
        credentials: OracleCredentials,
    ) -> impl Future<Output = Result<OracleConnectionInfo, OracleRepositoryError>> + Send + '_;

    fn disconnect(&self) -> impl Future<Output = Result<(), OracleRepositoryError>> + Send + '_;

    fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> impl Future<Output = Result<OracleSessionSnapshot, OracleSessionSnapshotError>> + Send + '_;

    fn list_active_products(
        &self,
    ) -> impl Future<Output = Result<Vec<ActiveProduct>, OracleRepositoryError>> + Send + '_;

    fn list_companies(
        &self,
    ) -> impl Future<Output = Result<Vec<CompanySummary>, OracleRepositoryError>> + Send + '_;

    fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> impl Future<Output = Result<CompanyFinancialMovementsPage, OracleRepositoryError>> + Send + '_;

    fn delete_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
    ) -> impl Future<Output = Result<FinancialMovementWriteResult, OracleRepositoryError>> + Send + '_;

    fn alter_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
        alteration: FinancialMovementAlteration,
    ) -> impl Future<Output = Result<FinancialMovementWriteResult, OracleRepositoryError>> + Send + '_;

    fn delete_company_financial_credits(
        &self,
        company_id: String,
        period: Option<FinancialPeriodFilter>,
    ) -> impl Future<Output = Result<FinancialCreditDeletionResult, OracleRepositoryError>> + Send + '_;

    fn analyze_movement_cleanup(
        &self,
    ) -> impl Future<Output = Result<MovementCleanupAnalysis, OracleRepositoryError>> + Send + '_;

    fn clean_movement_tables(
        &self,
        table_names: Vec<String>,
    ) -> impl Future<Output = Result<MovementCleanupResult, OracleRepositoryError>> + Send + '_;
    fn analyze_movement_selection(
        &self,
    ) -> impl Future<Output = Result<MovementSelectionAnalysis, OracleRepositoryError>> + Send + '_;
    fn clean_movement_selection(
        &self,
        preserved_tables: Vec<String>,
    ) -> impl Future<Output = Result<MovementCleanupResult, OracleRepositoryError>> + Send + '_;
    /// Session-custom protected tables (legacy “Add Lista Protegida” list);
    /// in memory only, cleared on disconnect/connect. Names are already
    /// normalized by the application boundary.
    fn add_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> impl Future<Output = Result<MovementProtectedTablesResult, OracleRepositoryError>> + Send + '_;
    fn remove_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> impl Future<Output = Result<MovementProtectedTablesResult, OracleRepositoryError>> + Send + '_;
    fn movement_custom_protected_tables(
        &self,
    ) -> impl Future<Output = Result<Vec<String>, OracleRepositoryError>> + Send + '_;
    /// Reserved tables whose protection is suspended for this session
    /// only (normalized names); cleared on connect/disconnect.
    fn movement_suspended_reserved_tables(
        &self,
    ) -> impl Future<Output = Result<Vec<String>, OracleRepositoryError>> + Send + '_;
}

#[derive(Clone)]
pub struct OracleService<R> {
    repository: R,
}

impl<R> OracleService<R>
where
    R: OracleRepository,
{
    pub fn new(repository: R) -> Self {
        Self { repository }
    }

    pub async fn connect(
        &self,
        credentials: OracleCredentials,
    ) -> Result<OracleConnectionInfo, OracleApplicationError> {
        if !credentials.is_valid() {
            return Err(OracleApplicationError::InvalidConnectionDetails);
        }

        self.repository
            .connect(credentials)
            .await
            .map_err(map_repository_error)
    }

    pub async fn disconnect(&self) -> Result<(), OracleApplicationError> {
        self.repository
            .disconnect()
            .await
            .map_err(map_repository_error)
    }

    pub async fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> Result<OracleSessionSnapshot, OracleSessionSnapshotError> {
        self.repository.session_snapshot(expected_generation).await
    }

    pub async fn list_active_products(&self) -> Result<Vec<ActiveProduct>, OracleApplicationError> {
        self.repository
            .list_active_products()
            .await
            .map_err(map_repository_error)
    }

    pub async fn list_companies(&self) -> Result<Vec<CompanySummary>, OracleApplicationError> {
        self.repository
            .list_companies()
            .await
            .map_err(map_repository_error)
    }

    pub async fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> Result<CompanyFinancialMovementsPage, OracleApplicationError> {
        let company_id =
            normalize_company_id(&company_id).ok_or(OracleApplicationError::InvalidCompanyId)?;
        let filter = filter.normalized()?;

        self.repository
            .list_company_financial_movements(company_id, filter)
            .await
            .map_err(map_write_repository_error)
    }

    /// Batch delete of the displayed financial titles (legacy
    /// `ExcluirRegistrosFinanceiro`). The adapter removes linked
    /// `FINANCEIRO_FLUXO` rows and the `FINANCEIRO` rows in one transaction.
    pub async fn delete_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
    ) -> Result<FinancialMovementWriteResult, OracleApplicationError> {
        let company_id =
            normalize_company_id(&company_id).ok_or(OracleApplicationError::InvalidCompanyId)?;
        let row_ids = normalize_financial_row_ids(&row_ids)?;

        self.repository
            .delete_company_financial_movements(company_id, row_ids)
            .await
            .map_err(map_write_repository_error)
    }

    /// Batch alteration of the displayed financial titles (legacy
    /// `AplicarAlteracoesEmLote`): clear order/our-number and/or rewrite the
    /// document id by prefix/suffix, in one transaction.
    pub async fn alter_company_financial_movements(
        &self,
        company_id: String,
        row_ids: Vec<String>,
        alteration: FinancialMovementAlteration,
    ) -> Result<FinancialMovementWriteResult, OracleApplicationError> {
        let company_id =
            normalize_company_id(&company_id).ok_or(OracleApplicationError::InvalidCompanyId)?;
        let row_ids = normalize_financial_row_ids(&row_ids)?;
        let alteration = alteration.normalized()?;

        self.repository
            .alter_company_financial_movements(company_id, row_ids, alteration)
            .await
            .map_err(map_write_repository_error)
    }

    /// Credit deletion scoped to one company. Unlike the legacy total
    /// truncate, the new implementation always deletes with binds (period
    /// optional) — never `TRUNCATE` — and preserves Oracle diagnostics.
    pub async fn delete_company_financial_credits(
        &self,
        company_id: String,
        period: Option<FinancialPeriodFilter>,
    ) -> Result<FinancialCreditDeletionResult, OracleApplicationError> {
        let company_id =
            normalize_company_id(&company_id).ok_or(OracleApplicationError::InvalidCompanyId)?;
        let period = match period {
            None => None,
            Some(period) => {
                let filter = CompanyFinancialMovementsFilter {
                    period: Some(period),
                    ..CompanyFinancialMovementsFilter::default()
                }
                .normalized()?;
                filter.period
            }
        };

        self.repository
            .delete_company_financial_credits(company_id, period)
            .await
            .map_err(map_write_repository_error)
    }

    /// Read-only movement-cleanup analysis (legacy `ExecutarAnaliseTabelas` +
    /// `CarregarTabelasComDados`): every table of the connected schema with
    /// its row count, the fixed protected list and the deletable summary.
    pub async fn analyze_movement_cleanup(
        &self,
    ) -> Result<MovementCleanupAnalysis, OracleApplicationError> {
        self.repository
            .analyze_movement_cleanup()
            .await
            .map_err(map_cleanup_repository_error)
    }

    /// Cleanup of movement tables selected by the operator. Protected
    /// tables are rejected at this boundary even if the frontend sends
    /// them; the adapter deletes rows with binds in one transaction —
    /// never the legacy `TRUNCATE`.
    pub async fn clean_movement_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleApplicationError> {
        if table_names.is_empty() || table_names.len() > 500 {
            return Err(OracleApplicationError::InvalidFilter);
        }
        let mut normalized = Vec::with_capacity(table_names.len());
        for table_name in &table_names {
            let normalized_name = normalize_movement_table_name(table_name)
                .ok_or(OracleApplicationError::InvalidFilter)?;
            if !normalized.contains(&normalized_name) {
                normalized.push(normalized_name);
            }
        }
        let custom_protected_tables = self
            .repository
            .movement_custom_protected_tables()
            .await
            .map_err(map_cleanup_repository_error)?;
        let suspended_reserved_tables = self
            .repository
            .movement_suspended_reserved_tables()
            .await
            .map_err(map_cleanup_repository_error)?;
        if normalized.iter().any(|name| {
            is_effectively_protected_movement_table(
                name,
                &custom_protected_tables,
                &suspended_reserved_tables,
            )
        }) {
            return Err(OracleApplicationError::InvalidFilter);
        }

        self.repository
            .clean_movement_tables(normalized)
            .await
            .map_err(map_cleanup_repository_error)
    }

    /// Read-only analysis for the “Seleção” tab: pre-defined entities and
    /// every table of the connected schema with its real row count. The
    /// Selection tab has its own preservation rules and does not reuse the
    /// reserved/custom protected list from Personalizada.
    pub async fn analyze_movement_selection(
        &self,
    ) -> Result<MovementSelectionAnalysis, OracleApplicationError> {
        self.repository
            .analyze_movement_selection()
            .await
            .map_err(map_cleanup_repository_error)
    }

    /// Cleanup of the “Seleção” tab: every table not present in
    /// `preserved_tables` (marked in the UI) is deleted in one transaction.
    /// The repository re-reads USER_TABLES so the delete target list is always
    /// recalculated from the connected schema. An empty preserved list is
    /// valid and targets all user tables.
    pub async fn clean_movement_selection(
        &self,
        preserved_tables: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleApplicationError> {
        if preserved_tables.len() > 500 {
            return Err(OracleApplicationError::InvalidFilter);
        }
        let mut normalized = Vec::with_capacity(preserved_tables.len());
        for table_name in &preserved_tables {
            let normalized_name = normalize_movement_table_name(table_name)
                .ok_or(OracleApplicationError::InvalidFilter)?;
            if !normalized.contains(&normalized_name) {
                normalized.push(normalized_name);
            }
        }
        self.repository
            .clean_movement_selection(normalized)
            .await
            .map_err(map_cleanup_repository_error)
    }

    /// Adds protection (legacy “Add Lista Protegida” / deletable-grid
    /// double-click): customizes new tables and unsuspends reserved ones
    /// suspended this session. Identifiers are validated at this boundary;
    /// already-effectively-protected names are ignored by the repository.
    pub async fn add_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleApplicationError> {
        let normalized = normalize_movement_protected_names(&table_names)?;
        self.repository
            .add_movement_protected_tables(normalized)
            .await
            .map_err(map_cleanup_repository_error)
    }

    /// Removes protection (legacy protected-grid double-click): custom
    /// entries are deleted and reserved tables are suspended for this
    /// session only (reconnecting restores their protection).
    pub async fn remove_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleApplicationError> {
        let normalized = normalize_movement_protected_names(&table_names)?;
        self.repository
            .remove_movement_protected_tables(normalized)
            .await
            .map_err(map_cleanup_repository_error)
    }
}

fn map_cleanup_repository_error(error: OracleRepositoryError) -> OracleApplicationError {
    match error {
        OracleRepositoryError::Unavailable => OracleApplicationError::Unavailable,
        OracleRepositoryError::UnavailableWithDiagnostic(diagnostic) => {
            OracleApplicationError::UnavailableWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::NotConnected => OracleApplicationError::NotConnected,
        OracleRepositoryError::QueryFailed => OracleApplicationError::MovementCleanupFailed,
        OracleRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            OracleApplicationError::MovementCleanupFailedWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::MovementCleanupBusy => OracleApplicationError::MovementCleanupBusy,
    }
}

fn map_write_repository_error(error: OracleRepositoryError) -> OracleApplicationError {
    match error {
        OracleRepositoryError::Unavailable => OracleApplicationError::Unavailable,
        OracleRepositoryError::UnavailableWithDiagnostic(diagnostic) => {
            OracleApplicationError::UnavailableWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::NotConnected => OracleApplicationError::NotConnected,
        OracleRepositoryError::QueryFailed => OracleApplicationError::FinancialWriteFailed,
        OracleRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            OracleApplicationError::FinancialWriteFailedWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::MovementCleanupBusy => OracleApplicationError::MovementCleanupBusy,
    }
}

fn map_repository_error(error: OracleRepositoryError) -> OracleApplicationError {
    match error {
        OracleRepositoryError::Unavailable => OracleApplicationError::Unavailable,
        OracleRepositoryError::UnavailableWithDiagnostic(diagnostic) => {
            OracleApplicationError::UnavailableWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::NotConnected => OracleApplicationError::NotConnected,
        OracleRepositoryError::QueryFailed => OracleApplicationError::QueryFailed,
        OracleRepositoryError::QueryFailedWithDiagnostic(diagnostic) => {
            OracleApplicationError::QueryFailedWithDiagnostic(diagnostic)
        }
        OracleRepositoryError::MovementCleanupBusy => OracleApplicationError::MovementCleanupBusy,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        MOVEMENT_SELECTION_ENTITIES, OracleApplicationError, OracleDiagnostic,
        OracleRepositoryError, OracleSessionSnapshot, OracleSessionSnapshotError,
        is_effectively_protected_movement_table, map_cleanup_repository_error,
        map_repository_error, merged_movement_protected_tables, normalize_company_id,
        normalize_movement_table_name, validate_session_snapshot,
    };

    #[test]
    fn merged_protected_tables_excludes_suspended_reserved_and_adds_custom() {
        let custom = vec!["CUSTOM_A".to_owned()];
        let suspended = vec!["EMPRESAS".to_owned(), "TIPOS_FORNECEDORES".to_owned()];

        let merged = merged_movement_protected_tables(&custom, &suspended);

        assert!(!merged.contains(&"EMPRESAS".to_owned()));
        assert!(!merged.contains(&"TIPOS_FORNECEDORES".to_owned()));
        assert!(merged.contains(&"PARAMETROS".to_owned()));
        assert!(merged.contains(&"CUSTOM_A".to_owned()));
        assert!(is_effectively_protected_movement_table(
            "CUSTOM_A", &custom, &suspended
        ));
        assert!(is_effectively_protected_movement_table(
            "PARAMETROS",
            &custom,
            &suspended
        ));
        assert!(!is_effectively_protected_movement_table(
            "EMPRESAS", &custom, &suspended
        ));
        assert!(!is_effectively_protected_movement_table(
            "OTHER_TABLE",
            &custom,
            &suspended
        ));
    }

    fn snapshot(generation: u64) -> OracleSessionSnapshot {
        OracleSessionSnapshot {
            username: "ADMIN".to_owned(),
            schema: "ADMIN".to_owned(),
            server_ip: "192.168.0.206".to_owned(),
            port: 1521,
            service: "ORCL".to_owned(),
            generation,
            server_version: "19.3.0.0.0".to_owned(),
        }
    }

    #[test]
    fn oracle_session_snapshot_serializes_only_safe_connection_metadata() {
        let snapshot = snapshot(7);

        assert_eq!(
            serde_json::to_string(&snapshot).unwrap(),
            r#"{"username":"ADMIN","schema":"ADMIN","serverIp":"192.168.0.206","port":1521,"service":"ORCL","generation":7,"serverVersion":"19.3.0.0.0"}"#
        );
        assert_eq!(
            format!("{snapshot:?}"),
            r#"OracleSessionSnapshot { username: "ADMIN", schema: "ADMIN", server_ip: "192.168.0.206", port: 1521, service: "ORCL", generation: 7, server_version: "19.3.0.0.0" }"#
        );
    }

    #[test]
    fn disconnected_session_snapshot_returns_a_typed_error() {
        assert_eq!(
            validate_session_snapshot(None, None),
            Err(OracleSessionSnapshotError::NotConnected)
        );
    }

    #[test]
    fn stale_session_generation_returns_a_typed_error() {
        assert_eq!(
            validate_session_snapshot(Some(&snapshot(7)), Some(6)),
            Err(OracleSessionSnapshotError::StaleGeneration {
                expected: 6,
                actual: 7,
            })
        );
    }

    #[test]
    fn oracle_diagnostic_preserves_the_original_code_and_message() {
        let original_message =
            "ORA-00942: table or view does not exist\r\nadditional driver detail";
        let diagnostic = OracleDiagnostic::new(Some("ORA-00942".to_owned()), original_message);

        assert_eq!(diagnostic.code.as_deref(), Some("ORA-00942"));
        assert_eq!(diagnostic.message, original_message);
    }

    #[test]
    fn oracle_diagnostic_does_not_truncate_the_original_message() {
        let original_message = "x".repeat(600);
        let diagnostic = OracleDiagnostic::new(None, &original_message);

        assert_eq!(diagnostic.message, original_message);
    }

    #[test]
    fn company_id_is_trimmed_and_rejects_blank_control_or_oversized_values() {
        assert_eq!(
            normalize_company_id(" 01.368.970/0001-07 "),
            Some("01.368.970/0001-07".to_owned())
        );
        assert_eq!(normalize_company_id(""), None);
        assert_eq!(normalize_company_id("   "), None);
        assert_eq!(normalize_company_id("EMPRESA\n001"), None);
        assert_eq!(normalize_company_id("EMPRESA 001"), None);
        assert_eq!(normalize_company_id(&"x".repeat(65)), None);
        assert_eq!(
            normalize_company_id(&"x".repeat(64)).map(|value| value.len()),
            Some(64)
        );
    }

    #[test]
    fn oracle_repository_failure_keeps_its_diagnostic_in_the_application_error() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-00942".to_owned()),
            "ORA-00942: table or view does not exist",
        );

        assert_eq!(
            map_repository_error(OracleRepositoryError::QueryFailedWithDiagnostic(
                diagnostic.clone(),
            )),
            OracleApplicationError::QueryFailedWithDiagnostic(diagnostic)
        );
    }

    #[test]
    fn movement_cleanup_busy_maps_to_typed_error() {
        assert_eq!(
            map_cleanup_repository_error(OracleRepositoryError::MovementCleanupBusy),
            OracleApplicationError::MovementCleanupBusy
        );
    }

    #[test]
    fn movement_selection_catalog_contains_valid_deduplicated_table_names() {
        let cadastros = MOVEMENT_SELECTION_ENTITIES
            .iter()
            .find(|entity| entity.id == "cadastros")
            .expect("cadastros entity must exist");
        assert_eq!(cadastros.label, "Entidade Cadastros");
        assert_eq!(cadastros.primary_tables, ["CADASTROS", "CADASTROS1"]);
        assert_eq!(
            cadastros.tables,
            [
                "CADASTROS",
                "CADASTROS1",
                "CADASTROS_COMPL",
                "CADASTROS_EMPRESAS",
                "CADASTROS_HIST",
                "CADASTROS_AUD_JN",
                "CONVENIADOS",
                "DEPENDENTES",
                "BLOQUEIOS",
                "CLIENTES_AUTORIZACAO_NFE",
                "CLIENTES_VENDEDORES",
                "CLIENTE_OBSERVACAO",
                "CONTATOS_CLIENTES",
                "IMAGENS_CLIENTES",
                "ITENS_GRUPO_CLIENTES",
                "LISTA_NEGRA",
                "MOB_FREQ_VISITAS",
                "RELACIONA_CLIENTE_AVALISTA",
                "RELACIONAMENTOS",
                "REPRESENTACOES",
                "SIAC_CLIENTE_OCORRENCIAS",
                "SIAC_FORNECEDORES_EMPRESA",
                "UTILIZACOES_CADASTROS",
            ]
        );
        assert!(!cadastros.tables.contains(&"SITUACAO"));

        let produtos = MOVEMENT_SELECTION_ENTITIES
            .iter()
            .find(|entity| entity.id == "produtos")
            .expect("produtos entity must exist");
        assert_eq!(produtos.label, "Entidade Produtos/Serviços");
        assert_eq!(produtos.primary_tables, ["PRODUTOS", "PRODUTOS_EMPRESAS"]);
        assert_eq!(
            produtos.tables,
            [
                "PRODUTOS",
                "PRODUTOS_EMPRESAS",
                "PRODUTOS_HIST",
                "PRODUTOS_AUD_JN",
                "PRODUTOS_EMPRESAS_AUD_JN",
                "ALT_PRECO_PRODUTOS",
                "CODIGO_BARRAS",
                "CODIGO_ORIGINAIS",
                "PRODUTOS_NVE",
                "SIAC_CLASSEPRODUTO",
                "CARACTERISTICAS_PRODUTO",
                "IMAGENS",
                "IMAGENS_PRODUTOS",
                "FATORES_CONVERSAO",
                "PRODUTOS_SEGURADORAS",
                "TRIBUTACAO_PROD_ESTADOS",
                "RELACIONAMENTOS_APLICACAO",
                "RELACIONAMENTOS_UTILIZACAO",
                "SIMILARES",
                "PRODUTOS_CULTURAS",
                "SIAC_PRODUTOS_FORNECEDORES",
                "SIAC_PRODUTOS_UND_FORN",
                "CAPA_KITS",
                "ITENS_KITS",
                "DECOMPOSICAO_PRODUTO_MODELO",
                "SIAI_PRODUTOS",
                "SIAI_ITENS_FICHA_TECNICA",
                "SIAI_ITENS_FICHA_DECOMPOSICAO",
                "SIAI_ORDENS_MATERIAIS",
                "TABELA_PRODUTOS_PRECOS",
                "ITENS_TABELA_PRECO",
                "PRODUTOS_CLIENTES",
                "ITENS_GRUPO_PRODUTOS",
                "SIAC_COTA_PRODUTO_VENDEDOR",
                "ESTOQUES",
                "DEPOSITOS_PRODUTOS",
                "ENDERECOS_ESTOQUE",
                "ESTOQUES_ENDERECOS",
                "LOTE_PRODUTO",
                "ESTOQUES_LOTE",
                "SERIAIS",
                "ESTOQUES_SERIAL",
                "IDENTIFICADORES_LOTES",
            ]
        );

        let mut seen = Vec::new();
        for entity in MOVEMENT_SELECTION_ENTITIES {
            for table_name in entity.primary_tables {
                assert!(
                    entity.tables.contains(table_name),
                    "primary table {table_name} must belong to the entity"
                );
            }
            for table_name in entity.tables {
                assert_eq!(
                    normalize_movement_table_name(table_name).as_deref(),
                    Some(*table_name),
                    "{table_name} must be a valid normalized Oracle identifier"
                );
                assert!(
                    !seen.contains(table_name),
                    "duplicate catalog table {table_name}"
                );
                seen.push(*table_name);
            }
        }
    }
}
