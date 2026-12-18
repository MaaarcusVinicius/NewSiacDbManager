use std::{
    future::Future,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

use new_siac_db_manager_lib::application::oracle::{
    ActiveProduct, CompanyFinancialMovement, CompanyFinancialMovementsFilter,
    CompanyFinancialMovementsPage, CompanySummary, FinancialAccountTypeFilter,
    FinancialCreditDeletionResult, FinancialDocumentIdMode, FinancialMovementAlteration,
    FinancialMovementWriteResult, FinancialPeriodDateType, FinancialPeriodFilter,
    FinancialStatusFilter, MovementCleanupAnalysis, MovementCleanupResult,
    MovementProtectedTablesResult, MovementSelectionAnalysis, OracleApplicationError,
    OracleConnectionInfo, OracleCredentials, OracleRepository, OracleRepositoryError,
    OracleService, OracleSessionSnapshot, OracleSessionSnapshotError, is_protected_movement_table,
    validate_session_snapshot,
};

fn session_snapshot_fixture() -> OracleSessionSnapshot {
    OracleSessionSnapshot {
        username: "ADMIN".to_owned(),
        schema: "ADMIN".to_owned(),
        server_ip: "192.0.2.10".to_owned(),
        port: 1521,
        service: "ORCL".to_owned(),
        generation: 1,
        server_version: "19.3.0.0.0".to_owned(),
    }
}

#[derive(Clone)]
struct FakeOracleRepository {
    connect_result: Result<OracleConnectionInfo, OracleRepositoryError>,
    products_result: Result<Vec<ActiveProduct>, OracleRepositoryError>,
    companies_result: Result<Vec<CompanySummary>, OracleRepositoryError>,
    financial_movements_result: Result<CompanyFinancialMovementsPage, OracleRepositoryError>,
    connect_calls: Arc<AtomicUsize>,
    financial_company_ids: Arc<Mutex<Vec<String>>>,
    financial_filters: Arc<Mutex<Vec<CompanyFinancialMovementsFilter>>>,
    custom_protected_tables: Arc<Mutex<Vec<String>>>,
    suspended_reserved_tables: Arc<Mutex<Vec<String>>>,
}

impl OracleRepository for FakeOracleRepository {
    fn connect(
        &self,
        _credentials: OracleCredentials,
    ) -> impl Future<Output = Result<OracleConnectionInfo, OracleRepositoryError>> + Send + '_ {
        let result = self.connect_result.clone();
        let calls = Arc::clone(&self.connect_calls);

        async move {
            calls.fetch_add(1, Ordering::SeqCst);
            result
        }
    }

    async fn disconnect(&self) -> Result<(), OracleRepositoryError> {
        Ok(())
    }

    fn session_snapshot(
        &self,
        expected_generation: Option<u64>,
    ) -> impl Future<Output = Result<OracleSessionSnapshot, OracleSessionSnapshotError>> + Send + '_
    {
        let snapshot = session_snapshot_fixture();
        async move { validate_session_snapshot(Some(&snapshot), expected_generation) }
    }

    fn list_active_products(
        &self,
    ) -> impl Future<Output = Result<Vec<ActiveProduct>, OracleRepositoryError>> + Send + '_ {
        let result = self.products_result.clone();
        async move { result }
    }

    fn list_companies(
        &self,
    ) -> impl Future<Output = Result<Vec<CompanySummary>, OracleRepositoryError>> + Send + '_ {
        let result = self.companies_result.clone();
        async move { result }
    }

    fn list_company_financial_movements(
        &self,
        company_id: String,
        filter: CompanyFinancialMovementsFilter,
    ) -> impl Future<Output = Result<CompanyFinancialMovementsPage, OracleRepositoryError>> + Send + '_
    {
        let result = self.financial_movements_result.clone();
        let company_ids = Arc::clone(&self.financial_company_ids);
        let filters = Arc::clone(&self.financial_filters);
        async move {
            company_ids
                .lock()
                .expect("financial company ids lock")
                .push(company_id);
            filters.lock().expect("financial filters lock").push(filter);
            result
        }
    }

    async fn delete_company_financial_movements(
        &self,
        _company_id: String,
        row_ids: Vec<String>,
    ) -> Result<FinancialMovementWriteResult, OracleRepositoryError> {
        Ok(FinancialMovementWriteResult {
            affected_rows: row_ids.len() as i64,
        })
    }

    async fn alter_company_financial_movements(
        &self,
        _company_id: String,
        row_ids: Vec<String>,
        _alteration: FinancialMovementAlteration,
    ) -> Result<FinancialMovementWriteResult, OracleRepositoryError> {
        Ok(FinancialMovementWriteResult {
            affected_rows: row_ids.len() as i64,
        })
    }

    async fn delete_company_financial_credits(
        &self,
        _company_id: String,
        _period: Option<FinancialPeriodFilter>,
    ) -> Result<FinancialCreditDeletionResult, OracleRepositoryError> {
        Ok(FinancialCreditDeletionResult { deleted_credits: 0 })
    }

    async fn analyze_movement_cleanup(
        &self,
    ) -> Result<MovementCleanupAnalysis, OracleRepositoryError> {
        Ok(MovementCleanupAnalysis {
            tables: vec![],
            protected_tables: vec!["EMPRESAS".to_owned()],
            custom_protected_tables: self
                .custom_protected_tables
                .lock()
                .expect("custom protected tables lock")
                .clone(),
            suspended_reserved_tables: self
                .suspended_reserved_tables
                .lock()
                .expect("suspended reserved tables lock")
                .clone(),
            protected_count: 1,
            deletable_count: 0,
            deletable_row_count: "0".to_owned(),
        })
    }

    async fn clean_movement_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleRepositoryError> {
        Ok(MovementCleanupResult {
            deleted_rows: 0,
            cleaned_tables: table_names.len(),
        })
    }

    async fn analyze_movement_selection(
        &self,
    ) -> Result<MovementSelectionAnalysis, OracleRepositoryError> {
        Ok(MovementSelectionAnalysis {
            entities: vec![],
            default_preserved_tables: vec!["CADASTROS".to_owned()],
            tables: vec![],
        })
    }

    async fn clean_movement_selection(
        &self,
        _preserved_tables: Vec<String>,
    ) -> Result<MovementCleanupResult, OracleRepositoryError> {
        Ok(MovementCleanupResult {
            deleted_rows: 0,
            cleaned_tables: 0,
        })
    }

    async fn add_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleRepositoryError> {
        let mut custom = self
            .custom_protected_tables
            .lock()
            .expect("custom protected tables lock");
        let mut suspended = self
            .suspended_reserved_tables
            .lock()
            .expect("suspended reserved tables lock");
        let mut added_count = 0usize;
        for table_name in &table_names {
            if suspended.contains(table_name) {
                suspended.retain(|name| name != table_name);
                added_count += 1;
            } else if is_protected_movement_table(table_name) || custom.contains(table_name) {
                continue;
            } else {
                custom.push(table_name.clone());
                added_count += 1;
            }
        }
        Ok(MovementProtectedTablesResult {
            suspended_reserved_tables: suspended.clone(),
            custom_protected_tables: custom.clone(),
            added_count,
            removed_count: 0,
        })
    }

    async fn remove_movement_protected_tables(
        &self,
        table_names: Vec<String>,
    ) -> Result<MovementProtectedTablesResult, OracleRepositoryError> {
        let mut custom = self
            .custom_protected_tables
            .lock()
            .expect("custom protected tables lock");
        let mut suspended = self
            .suspended_reserved_tables
            .lock()
            .expect("suspended reserved tables lock");
        let mut removed_count = 0usize;
        for table_name in &table_names {
            if custom.contains(table_name) {
                custom.retain(|name| name != table_name);
                removed_count += 1;
            } else if is_protected_movement_table(table_name) && !suspended.contains(table_name) {
                suspended.push(table_name.clone());
                removed_count += 1;
            }
        }
        Ok(MovementProtectedTablesResult {
            removed_count,
            suspended_reserved_tables: suspended.clone(),
            custom_protected_tables: custom.clone(),
            added_count: 0,
        })
    }

    async fn movement_custom_protected_tables(&self) -> Result<Vec<String>, OracleRepositoryError> {
        Ok(self
            .custom_protected_tables
            .lock()
            .expect("custom protected tables lock")
            .clone())
    }

    async fn movement_suspended_reserved_tables(
        &self,
    ) -> Result<Vec<String>, OracleRepositoryError> {
        Ok(self
            .suspended_reserved_tables
            .lock()
            .expect("suspended reserved tables lock")
            .clone())
    }
}

fn financial_movement_fixture() -> CompanyFinancialMovement {
    CompanyFinancialMovement {
        company_id: Some("TEST-COMPANY-001".to_owned()),
        account_type: Some("CR".to_owned()),
        document_type: Some("NF".to_owned()),
        registration_id: Some("42".to_owned()),
        complement_id: Some("1".to_owned()),
        client_name: Some("CLIENTE FICTICIO".to_owned()),
        document_id: Some("DOC-1".to_owned()),
        order_id: Some("7".to_owned()),
        title_value: Some("1250.50".to_owned()),
        status: Some("A".to_owned()),
        registration_date: Some("01/12/2026".to_owned()),
        issue_date: Some("02/12/2026".to_owned()),
        due_date: Some("10/01/2027".to_owned()),
        settlement_date: None,
        row_id: Some("AAABBB".to_owned()),
    }
}

type FinancialFilters = Arc<Mutex<Vec<CompanyFinancialMovementsFilter>>>;
type FinancialCompanyIds = Arc<Mutex<Vec<String>>>;

fn service() -> (
    OracleService<FakeOracleRepository>,
    Arc<AtomicUsize>,
    FinancialCompanyIds,
    FinancialFilters,
) {
    let connect_calls = Arc::new(AtomicUsize::new(0));
    let financial_company_ids = Arc::new(Mutex::new(Vec::new()));
    let financial_filters = Arc::new(Mutex::new(Vec::new()));
    let repository = FakeOracleRepository {
        connect_result: Ok(OracleConnectionInfo {
            username: "ADMIN".to_owned(),
            schema: "ADMIN".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
            port: 1521,
            service: "ORCL".to_owned(),
            generation: 1,
            server_version: "19.3.0.0.0".to_owned(),
        }),
        products_result: Ok(vec![ActiveProduct {
            product_id: Some("1".to_owned()),
            name: Some("Produto ficticio de teste".to_owned()),
            purchase_cost: Some("1.25".to_owned()),
            price: Some("2.50".to_owned()),
        }]),
        companies_result: Ok(vec![CompanySummary {
            company_id: Some("TEST-COMPANY-001".to_owned()),
            active: Some("S".to_owned()),
            legal_name: Some("EMPRESA FICTICIA DE TESTE".to_owned()),
            trade_name: Some("TESTE".to_owned()),
            employee_count: Some("2".to_owned()),
            registration_count: Some("3".to_owned()),
            financial_count: Some("4".to_owned()),
            product_count: Some("5".to_owned()),
            stock_quantity: Some("6.0000".to_owned()),
        }]),
        financial_movements_result: Ok(CompanyFinancialMovementsPage {
            items: vec![financial_movement_fixture()],
            total_count: 1,
            page: 1,
            page_size: 50,
        }),
        connect_calls: Arc::clone(&connect_calls),
        financial_company_ids: Arc::clone(&financial_company_ids),
        financial_filters: Arc::clone(&financial_filters),
        custom_protected_tables: Arc::new(Mutex::new(Vec::new())),
        suspended_reserved_tables: Arc::new(Mutex::new(Vec::new())),
    };

    (
        OracleService::new(repository),
        connect_calls,
        financial_company_ids,
        financial_filters,
    )
}

#[tokio::test]
async fn rejects_incomplete_connection_details_before_opening_a_session() {
    let (service, connect_calls, _, _) = service();
    let credentials = OracleCredentials::new(
        " ".to_owned(),
        "temporary-test-secret".to_owned(),
        "192.0.2.10".to_owned(),
    );

    let result = service.connect(credentials).await;

    assert!(matches!(
        result,
        Err(OracleApplicationError::InvalidConnectionDetails)
    ));
    assert_eq!(connect_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn rejects_invalid_server_ip_before_opening_a_session() {
    let (service, connect_calls, _, _) = service();
    let credentials = OracleCredentials::new(
        "ADMIN".to_owned(),
        "temporary-test-secret".to_owned(),
        "999.999.999.999".to_owned(),
    );

    let result = service.connect(credentials).await;

    assert!(matches!(
        result,
        Err(OracleApplicationError::InvalidConnectionDetails)
    ));
    assert_eq!(connect_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn connects_and_returns_only_non_secret_server_metadata() {
    let (service, connect_calls, _, _) = service();
    let credentials = OracleCredentials::new(
        "ADMIN".to_owned(),
        "temporary-test-secret".to_owned(),
        "192.0.2.10".to_owned(),
    );

    let result = service.connect(credentials).await;

    assert_eq!(
        result.expect("valid credentials are delegated to the repository"),
        OracleConnectionInfo {
            username: "ADMIN".to_owned(),
            schema: "ADMIN".to_owned(),
            server_ip: "192.0.2.10".to_owned(),
            port: 1521,
            service: "ORCL".to_owned(),
            generation: 1,
            server_version: "19.3.0.0.0".to_owned(),
        }
    );
    assert_eq!(connect_calls.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn returns_typed_active_products_with_decimal_values_as_strings() {
    let (service, _, _, _) = service();

    let result = service.list_active_products().await;

    assert_eq!(
        result.expect("active products are returned"),
        vec![ActiveProduct {
            product_id: Some("1".to_owned()),
            name: Some("Produto ficticio de teste".to_owned()),
            purchase_cost: Some("1.25".to_owned()),
            price: Some("2.50".to_owned()),
        }]
    );
}

#[tokio::test]
async fn returns_company_summary_with_counts_and_stock_values_as_strings() {
    let (service, _, _, _) = service();

    let result = service.list_companies().await;

    assert_eq!(
        result.expect("company summaries are returned"),
        vec![CompanySummary {
            company_id: Some("TEST-COMPANY-001".to_owned()),
            active: Some("S".to_owned()),
            legal_name: Some("EMPRESA FICTICIA DE TESTE".to_owned()),
            trade_name: Some("TESTE".to_owned()),
            employee_count: Some("2".to_owned()),
            registration_count: Some("3".to_owned()),
            financial_count: Some("4".to_owned()),
            product_count: Some("5".to_owned()),
            stock_quantity: Some("6.0000".to_owned()),
        }]
    );
}

#[tokio::test]
async fn maps_a_missing_oracle_session_to_a_typed_application_error() {
    let repository = FakeOracleRepository {
        connect_result: Err(OracleRepositoryError::Unavailable),
        products_result: Err(OracleRepositoryError::NotConnected),
        companies_result: Err(OracleRepositoryError::NotConnected),
        financial_movements_result: Err(OracleRepositoryError::NotConnected),
        connect_calls: Arc::new(AtomicUsize::new(0)),
        financial_company_ids: Arc::new(Mutex::new(Vec::new())),
        financial_filters: Arc::new(Mutex::new(Vec::new())),
        custom_protected_tables: Arc::new(Mutex::new(Vec::new())),
        suspended_reserved_tables: Arc::new(Mutex::new(Vec::new())),
    };
    let service = OracleService::new(repository);

    let result = service.list_active_products().await;

    assert!(matches!(result, Err(OracleApplicationError::NotConnected)));
}

#[tokio::test]
async fn maps_a_missing_oracle_session_for_companies_to_a_typed_error() {
    let repository = FakeOracleRepository {
        connect_result: Err(OracleRepositoryError::Unavailable),
        products_result: Err(OracleRepositoryError::NotConnected),
        companies_result: Err(OracleRepositoryError::NotConnected),
        financial_movements_result: Err(OracleRepositoryError::NotConnected),
        connect_calls: Arc::new(AtomicUsize::new(0)),
        financial_company_ids: Arc::new(Mutex::new(Vec::new())),
        financial_filters: Arc::new(Mutex::new(Vec::new())),
        custom_protected_tables: Arc::new(Mutex::new(Vec::new())),
        suspended_reserved_tables: Arc::new(Mutex::new(Vec::new())),
    };
    let service = OracleService::new(repository);

    let result = service.list_companies().await;

    assert!(matches!(result, Err(OracleApplicationError::NotConnected)));
}

#[tokio::test]
async fn returns_financial_movements_for_the_trimmed_company_id() {
    let (service, _, financial_company_ids, financial_filters) = service();

    let result = service
        .list_company_financial_movements(
            "  TEST-COMPANY-001  ".to_owned(),
            CompanyFinancialMovementsFilter::default(),
        )
        .await;

    assert_eq!(
        result.expect("financial movements are returned"),
        CompanyFinancialMovementsPage {
            items: vec![financial_movement_fixture()],
            total_count: 1,
            page: 1,
            page_size: 50,
        }
    );
    assert_eq!(
        financial_company_ids
            .lock()
            .expect("financial company ids lock")
            .as_slice(),
        ["TEST-COMPANY-001"]
    );
    assert_eq!(
        financial_filters
            .lock()
            .expect("financial filters lock")
            .as_slice(),
        [CompanyFinancialMovementsFilter {
            page: Some(1),
            page_size: Some(50),
            ..Default::default()
        }]
    );
}

#[tokio::test]
async fn forwards_typed_financial_filters_to_the_repository() {
    let (service, _, _, financial_filters) = service();
    let filter = CompanyFinancialMovementsFilter {
        account_type: FinancialAccountTypeFilter::Receivable,
        status: FinancialStatusFilter::SettledOrCancelled,
        period: Some(FinancialPeriodFilter {
            date_type: FinancialPeriodDateType::Due,
            start_date: "2026-01-01".to_owned(),
            end_date: "2026-12-31".to_owned(),
        }),
        page: None,
        page_size: None,
    };

    let result = service
        .list_company_financial_movements("TEST-COMPANY-001".to_owned(), filter.clone())
        .await;

    assert!(result.is_ok());
    assert_eq!(
        financial_filters
            .lock()
            .expect("financial filters lock")
            .as_slice(),
        [CompanyFinancialMovementsFilter {
            page: Some(1),
            page_size: Some(50),
            ..filter
        }]
    );
}

#[tokio::test]
async fn normalizes_financial_pagination_before_calling_the_repository() {
    let (service, _, _, financial_filters) = service();

    for filter in [
        CompanyFinancialMovementsFilter {
            page: Some(3),
            page_size: Some(5_000),
            ..Default::default()
        },
        CompanyFinancialMovementsFilter {
            page: Some(-2),
            page_size: Some(0),
            ..Default::default()
        },
    ] {
        let result = service
            .list_company_financial_movements("TEST-COMPANY-001".to_owned(), filter)
            .await;
        assert!(result.is_ok());
    }

    assert_eq!(
        financial_filters
            .lock()
            .expect("financial filters lock")
            .as_slice(),
        [
            CompanyFinancialMovementsFilter {
                page: Some(3),
                page_size: Some(50),
                ..Default::default()
            },
            CompanyFinancialMovementsFilter {
                page: Some(1),
                page_size: Some(50),
                ..Default::default()
            },
        ]
    );
}

#[tokio::test]
async fn rejects_an_invalid_period_before_calling_the_repository() {
    let (service, _, financial_company_ids, _) = service();

    let result = service
        .list_company_financial_movements(
            "TEST-COMPANY-001".to_owned(),
            CompanyFinancialMovementsFilter {
                period: Some(FinancialPeriodFilter {
                    date_type: FinancialPeriodDateType::Due,
                    start_date: "2026-12-31".to_owned(),
                    end_date: "2026-01-01".to_owned(),
                }),
                ..Default::default()
            },
        )
        .await;

    assert!(matches!(result, Err(OracleApplicationError::InvalidPeriod)));
    assert!(
        financial_company_ids
            .lock()
            .expect("financial company ids lock")
            .is_empty()
    );
}

#[tokio::test]
async fn forwards_financial_writes_and_rejects_protected_cleanup_tables() {
    let (service, _, _, _) = service();

    let deleted = service
        .delete_company_financial_movements(
            "TEST-COMPANY-001".to_owned(),
            vec!["AAABBB".to_owned()],
        )
        .await
        .expect("delete delegates to the repository");
    assert_eq!(deleted.affected_rows, 1);

    let altered = service
        .alter_company_financial_movements(
            "TEST-COMPANY-001".to_owned(),
            vec!["AAABBB".to_owned()],
            FinancialMovementAlteration {
                clear_order_id: true,
                clear_our_number: false,
                document_id_text: None,
                document_id_mode: FinancialDocumentIdMode::Suffix,
            },
        )
        .await
        .expect("alter delegates to the repository");
    assert_eq!(altered.affected_rows, 1);

    let credits = service
        .delete_company_financial_credits("TEST-COMPANY-001".to_owned(), None)
        .await
        .expect("credit deletion delegates to the repository");
    assert_eq!(credits.deleted_credits, 0);

    let analysis = service
        .analyze_movement_cleanup()
        .await
        .expect("analysis delegates to the repository");
    assert_eq!(analysis.protected_tables, ["EMPRESAS"]);

    let rejected = service
        .clean_movement_tables(vec!["EMPRESAS".to_owned()])
        .await;
    assert!(matches!(
        rejected,
        Err(OracleApplicationError::InvalidFilter)
    ));
}

fn service_with_custom_protected_tables(
    custom_protected_tables: Vec<String>,
) -> (OracleService<FakeOracleRepository>, Arc<Mutex<Vec<String>>>) {
    let custom = Arc::new(Mutex::new(custom_protected_tables));
    let repository = FakeOracleRepository {
        connect_result: Err(OracleRepositoryError::Unavailable),
        products_result: Err(OracleRepositoryError::NotConnected),
        companies_result: Err(OracleRepositoryError::NotConnected),
        financial_movements_result: Err(OracleRepositoryError::NotConnected),
        connect_calls: Arc::new(AtomicUsize::new(0)),
        financial_company_ids: Arc::new(Mutex::new(Vec::new())),
        financial_filters: Arc::new(Mutex::new(Vec::new())),
        custom_protected_tables: Arc::clone(&custom),
        suspended_reserved_tables: Arc::new(Mutex::new(Vec::new())),
    };
    (OracleService::new(repository), custom)
}

type ProtectionStateService = (
    OracleService<FakeOracleRepository>,
    Arc<Mutex<Vec<String>>>,
    Arc<Mutex<Vec<String>>>,
);

fn service_with_protection_state(
    custom_protected_tables: Vec<String>,
    suspended_reserved_tables: Vec<String>,
) -> ProtectionStateService {
    let custom = Arc::new(Mutex::new(custom_protected_tables));
    let suspended = Arc::new(Mutex::new(suspended_reserved_tables));
    let repository = FakeOracleRepository {
        connect_result: Err(OracleRepositoryError::Unavailable),
        products_result: Err(OracleRepositoryError::NotConnected),
        companies_result: Err(OracleRepositoryError::NotConnected),
        financial_movements_result: Err(OracleRepositoryError::NotConnected),
        connect_calls: Arc::new(AtomicUsize::new(0)),
        financial_company_ids: Arc::new(Mutex::new(Vec::new())),
        financial_filters: Arc::new(Mutex::new(Vec::new())),
        custom_protected_tables: Arc::clone(&custom),
        suspended_reserved_tables: Arc::clone(&suspended),
    };
    (OracleService::new(repository), custom, suspended)
}

#[tokio::test]
async fn add_movement_protected_tables_normalizes_dedups_and_ignores_reserved() {
    let (service, custom) = service_with_custom_protected_tables(vec![]);

    let result = service
        .add_movement_protected_tables(vec![
            "  custom_a  ".to_owned(),
            "CUSTOM_A".to_owned(),
            "EMPRESAS".to_owned(),
            "custom_b".to_owned(),
        ])
        .await
        .expect("valid names are added as custom protected tables");

    assert_eq!(result.added_count, 2);
    assert_eq!(result.removed_count, 0);
    assert_eq!(
        result.custom_protected_tables,
        ["CUSTOM_A".to_owned(), "CUSTOM_B".to_owned()]
    );
    assert_eq!(
        custom.lock().expect("custom protected tables lock").clone(),
        result.custom_protected_tables
    );
}

#[tokio::test]
async fn add_movement_protected_tables_rejects_invalid_identifier_without_side_effects() {
    let (service, custom) = service_with_custom_protected_tables(vec!["KEEP_ME".to_owned()]);

    let result = service
        .add_movement_protected_tables(vec!["VALID_NAME".to_owned(), "BAD;TABLE".to_owned()])
        .await;

    assert!(matches!(result, Err(OracleApplicationError::InvalidFilter)));
    assert_eq!(
        custom.lock().expect("custom protected tables lock").clone(),
        ["KEEP_ME".to_owned()]
    );
}

#[tokio::test]
async fn remove_movement_protected_tables_removes_custom_and_suspends_reserved() {
    let (service, custom, suspended) =
        service_with_protection_state(vec!["CUSTOM_A".to_owned(), "CUSTOM_B".to_owned()], vec![]);

    let result = service
        .remove_movement_protected_tables(vec!["custom_a".to_owned(), "EMPRESAS".to_owned()])
        .await
        .expect("custom entries can be removed and reserved suspended");

    assert_eq!(result.removed_count, 2);
    assert_eq!(result.added_count, 0);
    assert_eq!(result.custom_protected_tables, ["CUSTOM_B".to_owned()]);
    assert_eq!(result.suspended_reserved_tables, ["EMPRESAS".to_owned()]);
    assert_eq!(
        custom.lock().expect("custom protected tables lock").clone(),
        ["CUSTOM_B".to_owned()]
    );
    assert_eq!(
        suspended
            .lock()
            .expect("suspended reserved tables lock")
            .clone(),
        ["EMPRESAS".to_owned()]
    );
}

#[tokio::test]
async fn clean_allows_suspended_reserved_but_rejects_active_protected() {
    let (service, _, _) = service_with_protection_state(
        vec!["CUSTOM_A".to_owned()],
        vec!["TIPOS_FORNECEDORES".to_owned()],
    );

    let suspended = service
        .clean_movement_tables(vec!["TIPOS_FORNECEDORES".to_owned()])
        .await
        .expect("session-suspended reserved tables are deletable");
    assert_eq!(suspended.cleaned_tables, 1);

    for protected in ["PARAMETROS", "CUSTOM_A"] {
        let rejected = service
            .clean_movement_tables(vec![protected.to_owned()])
            .await;
        assert!(
            matches!(rejected, Err(OracleApplicationError::InvalidFilter)),
            "{protected} must stay rejected"
        );
    }
}

#[tokio::test]
async fn add_movement_protected_tables_unsuspends_reserved() {
    let (service, _, suspended) =
        service_with_protection_state(vec![], vec!["EMPRESAS".to_owned()]);

    let result = service
        .add_movement_protected_tables(vec!["EMPRESAS".to_owned()])
        .await
        .expect("suspended reserved tables can be re-protected");

    assert_eq!(result.added_count, 1);
    assert!(result.suspended_reserved_tables.is_empty());
    assert!(result.custom_protected_tables.is_empty());
    assert!(
        suspended
            .lock()
            .expect("suspended reserved tables lock")
            .is_empty()
    );

    let rejected = service
        .clean_movement_tables(vec!["EMPRESAS".to_owned()])
        .await;
    assert!(matches!(
        rejected,
        Err(OracleApplicationError::InvalidFilter)
    ));
}

#[tokio::test]
async fn clean_movement_tables_rejects_session_custom_protected_tables() {
    let (service, _) = service_with_custom_protected_tables(vec!["CUSTOM_A".to_owned()]);

    let rejected = service
        .clean_movement_tables(vec!["CUSTOM_A".to_owned()])
        .await;
    assert!(matches!(
        rejected,
        Err(OracleApplicationError::InvalidFilter)
    ));

    let accepted = service
        .clean_movement_tables(vec!["OTHER_TABLE".to_owned()])
        .await
        .expect("non-protected tables still delegate to the repository");
    assert_eq!(accepted.cleaned_tables, 1);
}

#[tokio::test]
async fn clean_movement_selection_uses_its_own_rules_and_validates_names() {
    let (service, _, _, _) = service();

    let empty = service
        .clean_movement_selection(vec![])
        .await
        .expect("empty preserved list is valid and targets all user tables");
    assert_eq!(empty.cleaned_tables, 0);

    let accepted = service
        .clean_movement_selection(vec![
            " cadastros ".to_owned(),
            "CADASTROS".to_owned(),
            "EMPRESAS".to_owned(),
        ])
        .await
        .expect("Selection has its own rules and accepts names protected in Personalizada");
    assert_eq!(accepted.cleaned_tables, 0);

    let rejected = service
        .clean_movement_selection(vec!["BAD;TABLE".to_owned()])
        .await;
    assert!(matches!(
        rejected,
        Err(OracleApplicationError::InvalidFilter)
    ));
}

#[tokio::test]
async fn rejects_a_blank_company_id_before_calling_the_repository() {
    let (service, _, financial_company_ids, _) = service();

    let result = service
        .list_company_financial_movements(
            "   ".to_owned(),
            CompanyFinancialMovementsFilter::default(),
        )
        .await;

    assert!(matches!(
        result,
        Err(OracleApplicationError::InvalidCompanyId)
    ));
    assert!(
        financial_company_ids
            .lock()
            .expect("financial company ids lock")
            .is_empty()
    );
}
