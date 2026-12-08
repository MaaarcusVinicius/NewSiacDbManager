use std::future::Future;

use serde::Serialize;
use thiserror::Error;

use crate::application::oracle::OracleDiagnostic;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleInstanceInfo {
    pub version_banner: String,
    pub global_name: String,
    pub startup_time: String,
    pub days_online: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TablespaceSummary {
    pub tablespace_name: String,
    pub total_mb: String,
    pub used_mb: String,
    pub free_mb: String,
    pub used_percent: String,
    pub free_percent: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleDatafile {
    pub tablespace_name: String,
    pub file_name: String,
    pub size_gb: String,
    pub online_status: String,
    pub auto_extensible: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleParameter {
    pub parameter: String,
    pub value: String,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleInfoRepositoryError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle instance information query failed")]
    InstanceQueryFailed,
    #[error("Oracle instance information query failed")]
    InstanceQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle tablespace summary query failed")]
    TablespaceQueryFailed,
    #[error("Oracle tablespace summary query failed")]
    TablespaceQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle datafiles query failed")]
    DatafilesQueryFailed,
    #[error("Oracle datafiles query failed")]
    DatafilesQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle parameters query failed")]
    ParametersQueryFailed,
    #[error("Oracle parameters query failed")]
    ParametersQueryFailedWithDiagnostic(OracleDiagnostic),
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleInfoApplicationError {
    #[error("Oracle session is not connected")]
    NotConnected,
    #[error("Oracle instance information query failed")]
    InstanceQueryFailed,
    #[error("Oracle instance information query failed")]
    InstanceQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle tablespace summary query failed")]
    TablespaceQueryFailed,
    #[error("Oracle tablespace summary query failed")]
    TablespaceQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle datafiles query failed")]
    DatafilesQueryFailed,
    #[error("Oracle datafiles query failed")]
    DatafilesQueryFailedWithDiagnostic(OracleDiagnostic),
    #[error("Oracle parameters query failed")]
    ParametersQueryFailed,
    #[error("Oracle parameters query failed")]
    ParametersQueryFailedWithDiagnostic(OracleDiagnostic),
}

pub trait OracleInfoRepository: Send + Sync {
    fn get_instance_info(
        &self,
    ) -> impl Future<Output = Result<OracleInstanceInfo, OracleInfoRepositoryError>> + Send + '_;

    fn get_tablespace_summary(
        &self,
    ) -> impl Future<Output = Result<Vec<TablespaceSummary>, OracleInfoRepositoryError>> + Send + '_;

    fn get_datafiles(
        &self,
    ) -> impl Future<Output = Result<Vec<OracleDatafile>, OracleInfoRepositoryError>> + Send + '_;

    fn get_parameters(
        &self,
    ) -> impl Future<Output = Result<Vec<OracleParameter>, OracleInfoRepositoryError>> + Send + '_;
}

pub struct OracleInfoService<R> {
    repository: R,
}

impl<R> OracleInfoService<R>
where
    R: OracleInfoRepository,
{
    pub fn new(repository: R) -> Self {
        Self { repository }
    }

    pub async fn get_instance_info(
        &self,
    ) -> Result<OracleInstanceInfo, OracleInfoApplicationError> {
        self.repository
            .get_instance_info()
            .await
            .map_err(map_repository_error)
    }

    pub async fn get_tablespace_summary(
        &self,
    ) -> Result<Vec<TablespaceSummary>, OracleInfoApplicationError> {
        self.repository
            .get_tablespace_summary()
            .await
            .map_err(map_repository_error)
    }

    pub async fn get_datafiles(&self) -> Result<Vec<OracleDatafile>, OracleInfoApplicationError> {
        self.repository
            .get_datafiles()
            .await
            .map_err(map_repository_error)
    }

    pub async fn get_parameters(&self) -> Result<Vec<OracleParameter>, OracleInfoApplicationError> {
        self.repository
            .get_parameters()
            .await
            .map_err(map_repository_error)
    }
}

fn map_repository_error(error: OracleInfoRepositoryError) -> OracleInfoApplicationError {
    match error {
        OracleInfoRepositoryError::NotConnected => OracleInfoApplicationError::NotConnected,
        OracleInfoRepositoryError::InstanceQueryFailed => {
            OracleInfoApplicationError::InstanceQueryFailed
        }
        OracleInfoRepositoryError::InstanceQueryFailedWithDiagnostic(diagnostic) => {
            OracleInfoApplicationError::InstanceQueryFailedWithDiagnostic(diagnostic)
        }
        OracleInfoRepositoryError::TablespaceQueryFailed => {
            OracleInfoApplicationError::TablespaceQueryFailed
        }
        OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(diagnostic) => {
            OracleInfoApplicationError::TablespaceQueryFailedWithDiagnostic(diagnostic)
        }
        OracleInfoRepositoryError::DatafilesQueryFailed => {
            OracleInfoApplicationError::DatafilesQueryFailed
        }
        OracleInfoRepositoryError::DatafilesQueryFailedWithDiagnostic(diagnostic) => {
            OracleInfoApplicationError::DatafilesQueryFailedWithDiagnostic(diagnostic)
        }
        OracleInfoRepositoryError::ParametersQueryFailed => {
            OracleInfoApplicationError::ParametersQueryFailed
        }
        OracleInfoRepositoryError::ParametersQueryFailedWithDiagnostic(diagnostic) => {
            OracleInfoApplicationError::ParametersQueryFailedWithDiagnostic(diagnostic)
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{future, sync::Arc};

    use super::{
        OracleDatafile, OracleInfoApplicationError, OracleInfoRepository,
        OracleInfoRepositoryError, OracleInfoService, OracleInstanceInfo, OracleParameter,
        TablespaceSummary, map_repository_error,
    };
    use crate::application::oracle::OracleDiagnostic;

    #[derive(Clone)]
    struct FakeRepository {
        instance_result: Result<OracleInstanceInfo, OracleInfoRepositoryError>,
        tablespace_result: Result<Vec<TablespaceSummary>, OracleInfoRepositoryError>,
        datafiles_result: Result<Vec<OracleDatafile>, OracleInfoRepositoryError>,
        parameters_result: Result<Vec<OracleParameter>, OracleInfoRepositoryError>,
        calls: Arc<std::sync::atomic::AtomicUsize>,
    }

    impl OracleInfoRepository for FakeRepository {
        fn get_instance_info(
            &self,
        ) -> impl Future<Output = Result<OracleInstanceInfo, OracleInfoRepositoryError>> + Send + '_
        {
            self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            future::ready(self.instance_result.clone())
        }

        fn get_tablespace_summary(
            &self,
        ) -> impl Future<Output = Result<Vec<TablespaceSummary>, OracleInfoRepositoryError>> + Send + '_
        {
            self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            future::ready(self.tablespace_result.clone())
        }

        fn get_datafiles(
            &self,
        ) -> impl Future<Output = Result<Vec<OracleDatafile>, OracleInfoRepositoryError>> + Send + '_
        {
            self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            future::ready(self.datafiles_result.clone())
        }

        fn get_parameters(
            &self,
        ) -> impl Future<Output = Result<Vec<OracleParameter>, OracleInfoRepositoryError>> + Send + '_
        {
            self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            future::ready(self.parameters_result.clone())
        }
    }

    #[tokio::test]
    async fn queries_are_independent_and_return_their_typed_results() {
        let instance = OracleInstanceInfo {
            version_banner: "Oracle Database 19c".to_owned(),
            global_name: "ORCL.ORACLE".to_owned(),
            startup_time: "30/11/2026 07:44:11".to_owned(),
            days_online: "4".to_owned(),
        };
        let tablespace = TablespaceSummary {
            tablespace_name: "DADOS".to_owned(),
            total_mb: "100.00".to_owned(),
            used_mb: "100.00".to_owned(),
            free_mb: "0.00".to_owned(),
            used_percent: "100.00".to_owned(),
            free_percent: "0.00".to_owned(),
        };
        let datafile = OracleDatafile {
            tablespace_name: "DADOS".to_owned(),
            file_name: "C:\\ORACLE\\ORADATA\\ORCL\\DADOS01.DBF".to_owned(),
            size_gb: "31.00".to_owned(),
            online_status: "ONLINE".to_owned(),
            auto_extensible: "NO".to_owned(),
        };
        let parameter = OracleParameter {
            parameter: "OPEN_CURSORS".to_owned(),
            value: "300".to_owned(),
        };
        let repository = FakeRepository {
            instance_result: Ok(instance.clone()),
            tablespace_result: Ok(vec![tablespace.clone()]),
            datafiles_result: Ok(vec![datafile.clone()]),
            parameters_result: Ok(vec![parameter.clone()]),
            calls: Arc::default(),
        };
        let service = OracleInfoService::new(repository.clone());

        assert_eq!(service.get_instance_info().await, Ok(instance));
        assert_eq!(service.get_tablespace_summary().await, Ok(vec![tablespace]));
        assert_eq!(service.get_datafiles().await, Ok(vec![datafile]));
        assert_eq!(service.get_parameters().await, Ok(vec![parameter]));
        assert_eq!(
            repository.calls.load(std::sync::atomic::Ordering::SeqCst),
            4
        );
    }

    #[tokio::test]
    async fn maps_permission_failures_without_combining_query_errors() {
        let repository = FakeRepository {
            instance_result: Ok(OracleInstanceInfo {
                version_banner: "Oracle Database 19c".to_owned(),
                global_name: "ORCL.ORACLE".to_owned(),
                startup_time: "30/11/2026 07:44:11".to_owned(),
                days_online: "4".to_owned(),
            }),
            tablespace_result: Err(OracleInfoRepositoryError::TablespaceQueryFailed),
            datafiles_result: Ok(Vec::new()),
            parameters_result: Ok(vec![OracleParameter {
                parameter: "OPEN_CURSORS".to_owned(),
                value: "300".to_owned(),
            }]),
            calls: Arc::default(),
        };
        let service = OracleInfoService::new(repository);

        assert_eq!(
            service.get_instance_info().await.unwrap().global_name,
            "ORCL.ORACLE"
        );
        assert_eq!(
            service.get_tablespace_summary().await,
            Err(OracleInfoApplicationError::TablespaceQueryFailed)
        );
        assert_eq!(service.get_datafiles().await, Ok(Vec::new()));
    }

    #[test]
    fn oracle_info_error_mapping_preserves_the_driver_diagnostic() {
        let diagnostic = OracleDiagnostic::new(
            Some("ORA-00942".to_owned()),
            "ORA-00942: table or view does not exist",
        );

        assert_eq!(
            map_repository_error(
                OracleInfoRepositoryError::TablespaceQueryFailedWithDiagnostic(diagnostic.clone(),)
            ),
            OracleInfoApplicationError::TablespaceQueryFailedWithDiagnostic(diagnostic)
        );
    }
}
