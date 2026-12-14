use std::future::Future;
use std::sync::Arc;

use crate::domain::diagnostics::{DatabaseHealth, DiagnosticsReport, StationInfo};
use thiserror::Error;

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum RepositoryError {
    #[error("database is unavailable")]
    DatabaseUnavailable,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum ApplicationError {
    #[error("database is unavailable")]
    DatabaseUnavailable,
}

pub trait DiagnosticsRepository: Send + Sync {
    fn inspect(&self) -> impl Future<Output = Result<DatabaseHealth, RepositoryError>> + Send + '_;
}

/// Porta de coleta somente leitura do snapshot da estação (Issue #12).
/// Retornar `None` degrada apenas o bloco da estação; nunca inventar dados.
pub trait SystemInfoCollector: Send + Sync {
    fn collect(&self) -> Option<StationInfo>;
}

/// Coletor padrão: nenhuma coleta (diagnóstico continua válido sem estação).
#[derive(Clone, Debug, Default)]
pub struct UnavailableSystemInfoCollector;

impl SystemInfoCollector for UnavailableSystemInfoCollector {
    fn collect(&self) -> Option<StationInfo> {
        None
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RuntimeMetadata {
    pub app_name: String,
    pub app_version: String,
    pub operating_system: String,
    pub architecture: String,
}

pub struct DiagnosticsService<R> {
    repository: R,
    runtime: RuntimeMetadata,
    system_info: Arc<dyn SystemInfoCollector>,
}

impl<R> DiagnosticsService<R>
where
    R: DiagnosticsRepository,
{
    pub fn new(repository: R, runtime: RuntimeMetadata) -> Self {
        Self {
            repository,
            runtime,
            system_info: Arc::new(UnavailableSystemInfoCollector),
        }
    }

    pub fn with_system_info_collector(
        mut self,
        collector: impl SystemInfoCollector + 'static,
    ) -> Self {
        self.system_info = Arc::new(collector);
        self
    }

    pub async fn execute(&self) -> Result<DiagnosticsReport, ApplicationError> {
        let database = self
            .repository
            .inspect()
            .await
            .map_err(|_| ApplicationError::DatabaseUnavailable)?;

        // A coleta pode dormir ~200 ms entre leituras de CPU; fora do executor async.
        let collector = Arc::clone(&self.system_info);
        let station = tokio::task::spawn_blocking(move || collector.collect())
            .await
            .ok()
            .flatten();

        Ok(DiagnosticsReport {
            app_name: self.runtime.app_name.clone(),
            app_version: self.runtime.app_version.clone(),
            operating_system: self.runtime.operating_system.clone(),
            architecture: self.runtime.architecture.clone(),
            database,
            station,
        })
    }
}
