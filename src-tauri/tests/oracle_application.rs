use std::{
    future::Future,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};

use new_siac_db_manager_lib::application::oracle::{
    ActiveProduct, CompanySummary, OracleApplicationError, OracleConnectionInfo, OracleCredentials,
    OracleRepository, OracleRepositoryError, OracleService, OracleSessionSnapshot,
    OracleSessionSnapshotError, validate_session_snapshot,
};

fn session_snapshot_fixture() -> OracleSessionSnapshot {
    OracleSessionSnapshot {
        username: "ADMIN".to_owned(),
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
    connect_calls: Arc<AtomicUsize>,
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
}

fn service() -> (OracleService<FakeOracleRepository>, Arc<AtomicUsize>) {
    let connect_calls = Arc::new(AtomicUsize::new(0));
    let repository = FakeOracleRepository {
        connect_result: Ok(OracleConnectionInfo {
            username: "ADMIN".to_owned(),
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
        connect_calls: Arc::clone(&connect_calls),
    };

    (OracleService::new(repository), connect_calls)
}

#[tokio::test]
async fn rejects_incomplete_connection_details_before_opening_a_session() {
    let (service, connect_calls) = service();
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
    let (service, connect_calls) = service();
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
    let (service, connect_calls) = service();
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
    let (service, _) = service();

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
    let (service, _) = service();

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
        connect_calls: Arc::new(AtomicUsize::new(0)),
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
        connect_calls: Arc::new(AtomicUsize::new(0)),
    };
    let service = OracleService::new(repository);

    let result = service.list_companies().await;

    assert!(matches!(result, Err(OracleApplicationError::NotConnected)));
}
