use new_siac_db_manager_lib::application::oracle::{OracleCredentials, OracleService};
use new_siac_db_manager_lib::infrastructure::oracle::OracleProductRepository;

#[tokio::test]
async fn refuses_product_queries_until_an_oracle_session_is_connected() {
    let service = OracleService::new(OracleProductRepository::new());

    let result = service.list_active_products().await;

    assert!(matches!(
        result,
        Err(new_siac_db_manager_lib::application::oracle::OracleApplicationError::NotConnected)
    ));
}

#[tokio::test]
#[ignore = "requires an explicitly configured read-only Oracle test account"]
async fn connects_and_reads_a_bounded_product_preview() {
    let credentials = OracleCredentials::new(
        std::env::var("SIAC_ORACLE_USER").expect("SIAC_ORACLE_USER must be configured"),
        std::env::var("SIAC_ORACLE_PASSWORD").expect("SIAC_ORACLE_PASSWORD must be configured"),
        std::env::var("SIAC_ORACLE_SERVER_IP").expect("SIAC_ORACLE_SERVER_IP must be configured"),
    );
    let service = OracleService::new(OracleProductRepository::new());

    let connection = service
        .connect(credentials)
        .await
        .expect("Oracle accepts the connection");
    let products = service
        .list_active_products()
        .await
        .expect("fixed active-products SELECT succeeds");

    println!(
        "Connected Oracle server version: {} (schema {})",
        connection.server_version, connection.schema
    );
    println!(
        "Active products read (preview limit 50): {}",
        products.len()
    );
    assert!(!connection.server_version.is_empty());
    assert!(!connection.schema.trim().is_empty());
    assert!(products.len() <= 50);
}
