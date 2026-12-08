fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "connect_oracle",
            "disconnect_oracle",
            "get_active_products",
            "get_dba_users",
            "create_oracle_user",
            "drop_oracle_user",
            "kill_oracle_session",
            "get_oracle_instance_info",
            "get_oracle_tablespace_summary",
            "get_oracle_datafiles",
            "get_oracle_parameters",
            "list_saved_oracle_connections",
            "save_oracle_connection",
            "connect_saved_oracle_connection",
            "delete_saved_oracle_connection",
            "get_diagnostics",
            "get_companies",
        ]),
    ))
    .expect("failed to build the Tauri application manifest");
}
