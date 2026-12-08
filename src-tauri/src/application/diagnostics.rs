use std::future::Future;

use crate::domain::diagnostics::{DatabaseHealth, DiagnosticsReport};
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
}

impl<R> DiagnosticsService<R>
where
    R: DiagnosticsRepository,
{
    pub fn new(repository: R, runtime: RuntimeMetadata) -> Self {
        Self {
            repository,
            runtime,
        }
    }

    pub async fn execute(&self) -> Result<DiagnosticsReport, ApplicationError> {
        let database = self
            .repository
            .inspect()
            .await
            .map_err(|_| ApplicationError::DatabaseUnavailable)?;

        Ok(DiagnosticsReport {
            app_name: self.runtime.app_name.clone(),
            app_version: self.runtime.app_version.clone(),
            operating_system: self.runtime.operating_system.clone(),
            architecture: self.runtime.architecture.clone(),
            database,
        })
    }
}
