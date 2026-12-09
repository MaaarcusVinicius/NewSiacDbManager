use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const MAX_ORACLE_IDENTIFIER_LENGTH: usize = 128;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackupMode {
    Classic,
    DataPump,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "operation",
    content = "request",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum BackupRestoreRequest {
    Export(ExportRequest),
    Import(ImportRequest),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportStatistics {
    #[default]
    None,
    Estimate,
    Compute,
}

impl ExportStatistics {
    pub fn as_exp_parameter(self) -> &'static str {
        match self {
            Self::None => "NONE",
            Self::Estimate => "ESTIMATE",
            Self::Compute => "COMPUTE",
        }
    }
}

/// Optional object-type toggles for an export. The `Default` preserves the
/// legacy builder behavior (grants + triggers only, no indexes/constraints,
/// no statistics) so payloads that omit the field keep working unchanged.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportOptions {
    #[serde(default)]
    pub constraints: bool,
    #[serde(default = "default_export_grants")]
    pub grants: bool,
    #[serde(default)]
    pub indexes: bool,
    #[serde(default = "default_export_triggers")]
    pub triggers: bool,
    #[serde(default)]
    pub statistics: ExportStatistics,
}

fn default_export_grants() -> bool {
    true
}

fn default_export_triggers() -> bool {
    true
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            constraints: false,
            grants: true,
            indexes: false,
            triggers: true,
            statistics: ExportStatistics::None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompressionFormat {
    Zip,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportRequest {
    pub mode: BackupMode,
    pub schema: OracleIdentifier,
    #[serde(default)]
    pub filter: Option<TableFilter>,
    pub destination: ExportDestination,
    #[serde(default)]
    pub overwrite_existing: bool,
    #[serde(default)]
    pub export_options: ExportOptions,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compression: Option<CompressionFormat>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportRequest {
    pub mode: BackupMode,
    pub source_schema: OracleIdentifier,
    pub destination_schema: OracleIdentifier,
    #[serde(default)]
    pub filter: Option<TableFilter>,
    pub source: ImportSource,
    #[serde(default)]
    pub replace_existing: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "location",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ExportDestination {
    Local {
        dump_path: AbsoluteLocalPath,
        log_path: AbsoluteLocalPath,
    },
    OracleDirectory {
        directory: OracleIdentifier,
        dump_filename: SafeFilename,
        log_filename: SafeFilename,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "location",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ImportSource {
    Local {
        dump_path: AbsoluteLocalPath,
        log_path: AbsoluteLocalPath,
    },
    OracleDirectory {
        directory: OracleIdentifier,
        dump_filename: SafeFilename,
        log_filename: SafeFilename,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct OracleIdentifier(String);

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum OracleIdentifierError {
    #[error("Oracle identifier is required")]
    Empty,
    #[error("Oracle identifier exceeds 128 characters")]
    TooLong,
    #[error("Oracle identifier contains a disallowed character")]
    InvalidCharacter,
}

impl OracleIdentifier {
    pub fn new(value: impl Into<String>) -> Result<Self, OracleIdentifierError> {
        let value = value.into();

        if value.is_empty() {
            return Err(OracleIdentifierError::Empty);
        }

        if value.len() > MAX_ORACLE_IDENTIFIER_LENGTH {
            return Err(OracleIdentifierError::TooLong);
        }

        if !value.as_bytes()[0].is_ascii_uppercase()
            || !value.bytes().all(|character| {
                character.is_ascii_uppercase()
                    || character.is_ascii_digit()
                    || matches!(character, b'_' | b'$' | b'#')
            })
        {
            return Err(OracleIdentifierError::InvalidCharacter);
        }

        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl<'de> Deserialize<'de> for OracleIdentifier {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Self::new(value).map_err(serde::de::Error::custom)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct SafeFilename(String);

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum SafeFilenameError {
    #[error("filename is required")]
    Empty,
    #[error("filename must be a basename without path traversal")]
    NotBasename,
    #[error("filename contains a disallowed character")]
    InvalidCharacter,
}

impl SafeFilename {
    pub fn new(value: impl Into<String>) -> Result<Self, SafeFilenameError> {
        let value = value.into();

        if value.is_empty() || value.trim().is_empty() {
            return Err(SafeFilenameError::Empty);
        }

        if value == "."
            || value == ".."
            || value.contains("..")
            || value.contains('/')
            || value.contains('\\')
        {
            return Err(SafeFilenameError::NotBasename);
        }

        if value.starts_with('.')
            || !value.chars().all(|character| {
                character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-')
            })
        {
            return Err(SafeFilenameError::InvalidCharacter);
        }

        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl<'de> Deserialize<'de> for SafeFilename {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Self::new(value).map_err(serde::de::Error::custom)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct AbsoluteLocalPath(PathBuf);

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum AbsoluteLocalPathError {
    #[error("local file path must be absolute")]
    RelativePath,
    #[error("local file path cannot contain parent-directory traversal")]
    ParentTraversal,
    #[error("local file path must end in a safe filename")]
    InvalidFilename,
    #[error("local file path contains unsupported text")]
    InvalidText,
}

impl AbsoluteLocalPath {
    pub fn new(path: impl Into<PathBuf>) -> Result<Self, AbsoluteLocalPathError> {
        let path = path.into();
        if !path.is_absolute() {
            return Err(AbsoluteLocalPathError::RelativePath);
        }

        if path
            .components()
            .any(|component| matches!(component, Component::ParentDir))
        {
            return Err(AbsoluteLocalPathError::ParentTraversal);
        }

        let path_text = path.to_str().ok_or(AbsoluteLocalPathError::InvalidText)?;
        if path_text.chars().any(char::is_control) {
            return Err(AbsoluteLocalPathError::InvalidText);
        }

        let filename = path
            .file_name()
            .and_then(|filename| filename.to_str())
            .ok_or(AbsoluteLocalPathError::InvalidFilename)?;
        #[cfg(windows)]
        if is_invalid_windows_local_filename(filename) {
            return Err(AbsoluteLocalPathError::InvalidFilename);
        }
        SafeFilename::new(filename).map_err(|_| AbsoluteLocalPathError::InvalidFilename)?;

        Ok(Self(path))
    }

    pub fn as_path(&self) -> &Path {
        &self.0
    }
}

#[cfg(windows)]
fn is_invalid_windows_local_filename(filename: &str) -> bool {
    if filename.ends_with('.') || filename.ends_with(' ') {
        return true;
    }

    let basename = filename
        .split('.')
        .next()
        .unwrap_or(filename)
        .trim_end_matches(['.', ' '])
        .to_ascii_uppercase();

    matches!(
        basename.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || is_numbered_windows_device_name(&basename, "COM")
        || is_numbered_windows_device_name(&basename, "LPT")
}

#[cfg(windows)]
fn is_numbered_windows_device_name(basename: &str, prefix: &str) -> bool {
    basename
        .strip_prefix(prefix)
        .is_some_and(|suffix| suffix.len() == 1 && matches!(suffix.as_bytes()[0], b'1'..=b'9'))
}

impl<'de> Deserialize<'de> for AbsoluteLocalPath {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let path = PathBuf::deserialize(deserializer)?;
        Self::new(path).map_err(serde::de::Error::custom)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    content = "tables",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum TableFilter {
    Tables(Vec<OracleIdentifier>),
    Exclude(Vec<OracleIdentifier>),
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum BackupRestoreValidationError {
    #[error("a table filter must contain at least one table")]
    EmptyTableFilter,
    #[error("EXCLUDE is not supported in classic mode")]
    ExcludeNotSupportedInClassicMode,
    #[error("backup mode and local/server-side location do not match")]
    ModeLocationMismatch,
    #[error("REPLACE is supported only for Data Pump imports")]
    ReplaceNotSupportedInClassicMode,
    #[error("compression is supported only for classic-mode local exports")]
    CompressionNotSupported,
}

impl BackupRestoreRequest {
    pub fn validate(&self) -> Result<(), BackupRestoreValidationError> {
        match self {
            Self::Export(request) => {
                validate_location(request.mode, is_local_export(&request.destination))?;
                validate_filter(request.mode, request.filter.as_ref())?;
                if request.compression.is_some()
                    && !(request.mode == BackupMode::Classic
                        && is_local_export(&request.destination))
                {
                    return Err(BackupRestoreValidationError::CompressionNotSupported);
                }
                Ok(())
            }
            Self::Import(request) => {
                validate_location(request.mode, is_local_import(&request.source))?;
                validate_filter(request.mode, request.filter.as_ref())?;

                if request.mode == BackupMode::Classic && request.replace_existing {
                    return Err(BackupRestoreValidationError::ReplaceNotSupportedInClassicMode);
                }

                Ok(())
            }
        }
    }
}

fn is_local_export(destination: &ExportDestination) -> bool {
    matches!(destination, ExportDestination::Local { .. })
}

fn is_local_import(source: &ImportSource) -> bool {
    matches!(source, ImportSource::Local { .. })
}

fn validate_location(mode: BackupMode, is_local: bool) -> Result<(), BackupRestoreValidationError> {
    match (mode, is_local) {
        (BackupMode::Classic, true) | (BackupMode::DataPump, false) => Ok(()),
        _ => Err(BackupRestoreValidationError::ModeLocationMismatch),
    }
}

fn validate_filter(
    mode: BackupMode,
    filter: Option<&TableFilter>,
) -> Result<(), BackupRestoreValidationError> {
    let Some(filter) = filter else {
        return Ok(());
    };

    let tables = match filter {
        TableFilter::Tables(tables) | TableFilter::Exclude(tables) => tables,
    };

    if tables.is_empty() {
        return Err(BackupRestoreValidationError::EmptyTableFilter);
    }

    if mode == BackupMode::Classic && matches!(filter, TableFilter::Exclude(_)) {
        return Err(BackupRestoreValidationError::ExcludeNotSupportedInClassicMode);
    }

    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobState {
    Starting,
    Running,
    CancellationRequested,
    Success,
    CompletedWithWarnings,
    Failed,
    CancelledConfirmed,
    OutcomeUnconfirmed,
}

impl JobState {
    pub fn can_transition_to(self, next: Self) -> bool {
        matches!(
            (self, next),
            (
                Self::Starting,
                Self::Running
                    | Self::CancellationRequested
                    | Self::Failed
                    | Self::OutcomeUnconfirmed
            ) | (
                Self::Running,
                Self::CancellationRequested
                    | Self::Success
                    | Self::CompletedWithWarnings
                    | Self::Failed
                    | Self::OutcomeUnconfirmed
            ) | (
                Self::CancellationRequested,
                Self::Running
                    | Self::Success
                    | Self::CompletedWithWarnings
                    | Self::Failed
                    | Self::CancelledConfirmed
                    | Self::OutcomeUnconfirmed
            ) | (
                Self::OutcomeUnconfirmed,
                Self::Running
                    | Self::CancellationRequested
                    | Self::Success
                    | Self::CompletedWithWarnings
                    | Self::Failed
                    | Self::CancelledConfirmed
            )
        )
    }

    /// Returns whether this state represents a confirmed final outcome.
    ///
    /// `OutcomeUnconfirmed` is deliberately not terminal: later evidence can
    /// reconcile it to a running state or a confirmed result.
    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            Self::Success | Self::CompletedWithWarnings | Self::Failed | Self::CancelledConfirmed
        )
    }

    /// Unconfirmed outcomes remain active until evidence confirms completion.
    pub fn is_active(self) -> bool {
        !self.is_terminal()
    }
}

#[cfg(test)]
mod tests {
    use super::{
        AbsoluteLocalPath, BackupMode, BackupRestoreRequest, BackupRestoreValidationError,
        CompressionFormat, ExportDestination, ExportOptions, ExportRequest, ExportStatistics,
        ImportRequest, ImportSource, JobState, MAX_ORACLE_IDENTIFIER_LENGTH, OracleIdentifier,
        SafeFilename, TableFilter,
    };
    use std::path::PathBuf;

    fn identifier(value: &str) -> OracleIdentifier {
        OracleIdentifier::new(value).unwrap()
    }

    fn filename(value: &str) -> SafeFilename {
        SafeFilename::new(value).unwrap()
    }

    fn local_path(value: &str) -> AbsoluteLocalPath {
        AbsoluteLocalPath::new(std::env::temp_dir().join(value)).unwrap()
    }

    fn local_export(filter: Option<TableFilter>) -> BackupRestoreRequest {
        BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter,
            destination: ExportDestination::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        })
    }

    fn datapump_export(filter: Option<TableFilter>) -> BackupRestoreRequest {
        BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::DataPump,
            schema: identifier("SIAC"),
            filter,
            destination: ExportDestination::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        })
    }

    fn local_import(filter: Option<TableFilter>) -> BackupRestoreRequest {
        BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::Classic,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter,
            source: ImportSource::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-import.log"),
            },
            replace_existing: false,
        })
    }

    fn datapump_import(filter: Option<TableFilter>) -> BackupRestoreRequest {
        BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::DataPump,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter,
            source: ImportSource::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-import.log"),
            },
            replace_existing: false,
        })
    }

    #[test]
    fn request_deserializes_the_exact_frontend_json_shape() {
        // Shapes below mirror `BackupRestoreRequest` in
        // `src/infrastructure/tauri/commands.ts` (`dumpPath`/`logPath`,
        // `dumpFilename`/`logFilename` in camelCase).
        let classic_export: BackupRestoreRequest = serde_json::from_str(
            r#"{"operation":"export","request":{"mode":"classic","schema":"ADMIN","destination":{"location":"local","dumpPath":"D:/Backup/backup.dmp","logPath":"D:/Backup/backup.log"},"overwriteExisting":false}}"#,
        )
        .expect("classic export request from frontend JSON");
        assert!(matches!(
            classic_export,
            BackupRestoreRequest::Export(ExportRequest {
                destination: ExportDestination::Local { .. },
                ..
            })
        ));

        let datapump_export: BackupRestoreRequest = serde_json::from_str(
            r#"{"operation":"export","request":{"mode":"data_pump","schema":"ADMIN","destination":{"location":"oracle_directory","directory":"BACKUP_DIR","dumpFilename":"backup.dmp","logFilename":"backup.log"}}}"#,
        )
        .expect("data pump export request from frontend JSON");
        assert!(matches!(
            datapump_export,
            BackupRestoreRequest::Export(ExportRequest {
                destination: ExportDestination::OracleDirectory { .. },
                ..
            })
        ));

        let classic_import: BackupRestoreRequest = serde_json::from_str(
            r#"{"operation":"import","request":{"mode":"classic","sourceSchema":"ADMIN","destinationSchema":"ADMIN2","source":{"location":"local","dumpPath":"D:/Backup/backup.dmp","logPath":"D:/Backup/backup.log"}}}"#,
        )
        .expect("classic import request from frontend JSON");
        assert!(matches!(
            classic_import,
            BackupRestoreRequest::Import(ImportRequest {
                source: ImportSource::Local { .. },
                ..
            })
        ));

        let datapump_import: BackupRestoreRequest = serde_json::from_str(
            r#"{"operation":"import","request":{"mode":"data_pump","sourceSchema":"ADMIN","destinationSchema":"ADMIN2","source":{"location":"oracle_directory","directory":"BACKUP_DIR","dumpFilename":"backup.dmp","logFilename":"backup.log"}}}"#,
        )
        .expect("data pump import request from frontend JSON");
        assert!(matches!(
            datapump_import,
            BackupRestoreRequest::Import(ImportRequest {
                source: ImportSource::OracleDirectory { .. },
                ..
            })
        ));
    }

    #[test]
    fn typed_export_and_import_variants_are_explicit_and_have_no_format_or_password() {
        let export = datapump_export(Some(TableFilter::Tables(vec![identifier("CLIENTE")])));
        let value = serde_json::to_value(&export).unwrap();
        assert_eq!(value["operation"], "export");
        assert_eq!(value["request"]["mode"], "data_pump");
        assert_eq!(
            value["request"]["destination"]["location"],
            "oracle_directory"
        );
        assert_eq!(value["request"]["filter"]["kind"], "tables");
        assert!(value["request"].get("format").is_none());
        assert!(value.get("password").is_none());
        assert_eq!(
            serde_json::from_value::<BackupRestoreRequest>(value).unwrap(),
            export
        );

        let import = datapump_import(None);
        let value = serde_json::to_value(&import).unwrap();
        assert_eq!(value["operation"], "import");
        assert_eq!(value["request"]["sourceSchema"], "OLD_SIAC");
        assert_eq!(value["request"]["destinationSchema"], "SIAC");
        assert_eq!(
            serde_json::from_value::<BackupRestoreRequest>(value).unwrap(),
            import
        );
    }

    #[test]
    fn sql_script_format_is_not_accepted_by_the_typed_contract() {
        let mut value = serde_json::to_value(local_export(None)).unwrap();
        value["request"]["format"] = serde_json::Value::String("sql_script".to_owned());
        assert!(serde_json::from_value::<BackupRestoreRequest>(value).is_err());
    }

    #[test]
    fn oracle_identifier_enforces_allowlist_and_character_limit() {
        let maximum_length = "A".repeat(MAX_ORACLE_IDENTIFIER_LENGTH);
        assert!(OracleIdentifier::new("A9_$#").is_ok());
        assert!(OracleIdentifier::new("A1").is_ok());
        assert!(OracleIdentifier::new(maximum_length).is_ok());
        assert!(OracleIdentifier::new("A".repeat(MAX_ORACLE_IDENTIFIER_LENGTH + 1)).is_err());

        for invalid in [
            "",
            "lowercase",
            "A.B",
            "\"USER\"",
            "A B",
            " A",
            "A;DROP",
            "1A",
            "_A",
            "$A",
            "#A",
        ] {
            assert!(
                OracleIdentifier::new(invalid).is_err(),
                "expected {invalid:?} to be rejected"
            );
        }

        assert!(serde_json::from_str::<OracleIdentifier>("\"SIAC\"").is_ok());
        assert!(serde_json::from_str::<OracleIdentifier>("\"SIAC.TABLE\"").is_err());
    }

    #[test]
    fn mode_and_location_must_be_coherent_for_export_and_import() {
        assert!(local_export(None).validate().is_ok());
        assert!(datapump_export(None).validate().is_ok());
        assert!(local_import(None).validate().is_ok());
        assert!(datapump_import(None).validate().is_ok());

        let mut classic_remote = match datapump_export(None) {
            BackupRestoreRequest::Export(request) => request,
            BackupRestoreRequest::Import(_) => unreachable!(),
        };
        classic_remote.mode = BackupMode::Classic;
        assert_eq!(
            BackupRestoreRequest::Export(classic_remote).validate(),
            Err(BackupRestoreValidationError::ModeLocationMismatch)
        );

        let mut datapump_local = match local_import(None) {
            BackupRestoreRequest::Import(request) => request,
            BackupRestoreRequest::Export(_) => unreachable!(),
        };
        datapump_local.mode = BackupMode::DataPump;
        assert_eq!(
            BackupRestoreRequest::Import(datapump_local).validate(),
            Err(BackupRestoreValidationError::ModeLocationMismatch)
        );
    }

    #[test]
    fn local_paths_must_be_absolute_and_must_not_traverse_parent_directories() {
        assert!(AbsoluteLocalPath::new(PathBuf::from("relative.dmp")).is_err());
        assert!(
            AbsoluteLocalPath::new(std::env::temp_dir().join("..").join("escape.dmp")).is_err()
        );
    }

    #[cfg(windows)]
    #[test]
    fn local_windows_paths_reject_reserved_device_basenames_case_insensitively() {
        let names = [
            "NUL.dmp",
            "CON",
            "con.txt",
            "PRN",
            "AUX.log",
            "CONIN$",
            "conout$.dmp",
            "COM1.dmp",
            "COM2.dmp",
            "COM3.dmp",
            "COM4.dmp",
            "COM5.dmp",
            "COM6.dmp",
            "COM7.dmp",
            "COM8.dmp",
            "COM9.dmp",
            "LPT1.log",
            "LPT2.log",
            "LPT3.log",
            "LPT4.log",
            "LPT5.log",
            "LPT6.log",
            "LPT7.log",
            "LPT8.log",
            "LPT9.log",
        ];

        for name in names {
            assert!(
                AbsoluteLocalPath::new(std::env::temp_dir().join(name)).is_err(),
                "expected local Windows filename {name:?} to be rejected"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn local_windows_paths_reject_names_ending_in_dot_or_space() {
        for name in ["backup.dmp.", "backup.dmp "] {
            assert!(
                AbsoluteLocalPath::new(std::env::temp_dir().join(name)).is_err(),
                "expected local Windows filename {name:?} to be rejected"
            );
        }
    }

    #[test]
    fn oracle_directory_filenames_do_not_apply_windows_local_path_rules() {
        for name in ["NUL.dmp", "CON", "COM1.dmp", "backup.dmp."] {
            assert!(
                SafeFilename::new(name).is_ok(),
                "Oracle DIRECTORY filename {name:?} is server-side, not a local Windows path"
            );
        }
    }

    #[test]
    fn safe_filenames_reject_traversal_separators_and_control_characters() {
        assert!(SafeFilename::new("EXPORT_SIAC-1.dmp").is_ok());
        for unsafe_filename in [
            "",
            ".",
            "..",
            "../escape.dmp",
            r"..\escape.dmp",
            "folder/file.dmp",
            "folder\\file.dmp",
            "backup\r\nfile.dmp",
            "backup\u{0007}file.dmp",
        ] {
            assert!(
                SafeFilename::new(unsafe_filename).is_err(),
                "expected filename {unsafe_filename:?} to be rejected"
            );
        }
        assert!(serde_json::from_str::<SafeFilename>("\"../escape.dmp\"").is_err());
    }

    #[test]
    fn filters_reject_empty_tables_and_classic_exclude_but_accept_datapump_exclude() {
        assert_eq!(
            local_export(Some(TableFilter::Tables(Vec::new()))).validate(),
            Err(BackupRestoreValidationError::EmptyTableFilter)
        );
        assert_eq!(
            local_export(Some(TableFilter::Exclude(vec![identifier("CLIENTE")]))).validate(),
            Err(BackupRestoreValidationError::ExcludeNotSupportedInClassicMode)
        );
        assert!(
            datapump_export(Some(TableFilter::Exclude(vec![identifier("CLIENTE")])))
                .validate()
                .is_ok()
        );
    }

    #[test]
    fn classic_replace_is_rejected_and_export_overwrite_is_separate() {
        let mut classic_import = match local_import(None) {
            BackupRestoreRequest::Import(request) => request,
            BackupRestoreRequest::Export(_) => unreachable!(),
        };
        classic_import.replace_existing = true;
        assert_eq!(
            BackupRestoreRequest::Import(classic_import).validate(),
            Err(BackupRestoreValidationError::ReplaceNotSupportedInClassicMode)
        );

        let mut export_value = serde_json::to_value(local_export(None)).unwrap();
        export_value["request"]["overwriteExisting"] = serde_json::Value::Bool(true);
        assert!(matches!(
            serde_json::from_value::<BackupRestoreRequest>(export_value).unwrap(),
            BackupRestoreRequest::Export(ExportRequest {
                overwrite_existing: true,
                ..
            })
        ));

        let mut import_value = serde_json::to_value(datapump_import(None)).unwrap();
        import_value["request"]["replaceExisting"] = serde_json::Value::Bool(true);
        assert!(matches!(
            serde_json::from_value::<BackupRestoreRequest>(import_value).unwrap(),
            BackupRestoreRequest::Import(ImportRequest {
                replace_existing: true,
                ..
            })
        ));
    }

    #[test]
    fn overwrite_and_replace_default_to_false_when_omitted() {
        let mut export_value = serde_json::to_value(local_export(None)).unwrap();
        export_value["request"]
            .as_object_mut()
            .unwrap()
            .remove("overwriteExisting");
        assert!(matches!(
            serde_json::from_value::<BackupRestoreRequest>(export_value).unwrap(),
            BackupRestoreRequest::Export(ExportRequest {
                overwrite_existing: false,
                ..
            })
        ));

        let mut import_value = serde_json::to_value(datapump_import(None)).unwrap();
        import_value["request"]
            .as_object_mut()
            .unwrap()
            .remove("replaceExisting");
        assert!(matches!(
            serde_json::from_value::<BackupRestoreRequest>(import_value).unwrap(),
            BackupRestoreRequest::Import(ImportRequest {
                replace_existing: false,
                ..
            })
        ));
    }

    #[test]
    fn operation_specific_flags_are_rejected_on_the_other_operation() {
        let mut export_value = serde_json::to_value(local_export(None)).unwrap();
        export_value["request"]["replaceExisting"] = serde_json::Value::Bool(true);
        assert!(serde_json::from_value::<BackupRestoreRequest>(export_value).is_err());

        let mut import_value = serde_json::to_value(datapump_import(None)).unwrap();
        import_value["request"]["overwriteExisting"] = serde_json::Value::Bool(true);
        assert!(serde_json::from_value::<BackupRestoreRequest>(import_value).is_err());
    }

    #[test]
    fn export_options_default_to_legacy_behavior_when_omitted() {
        let mut value = serde_json::to_value(local_export(None)).unwrap();
        let request = value["request"].as_object_mut().unwrap();
        request.remove("exportOptions");
        request.remove("compression");

        let BackupRestoreRequest::Export(request) =
            serde_json::from_value::<BackupRestoreRequest>(value).unwrap()
        else {
            unreachable!()
        };

        assert_eq!(request.export_options, ExportOptions::default());
        assert!(request.export_options.grants);
        assert!(request.export_options.triggers);
        assert!(!request.export_options.constraints);
        assert!(!request.export_options.indexes);
        assert_eq!(request.export_options.statistics, ExportStatistics::None);
        assert_eq!(request.compression, None);
    }

    #[test]
    fn compression_is_only_allowed_for_classic_local_exports() {
        let BackupRestoreRequest::Export(mut classic) = local_export(None) else {
            unreachable!()
        };
        classic.compression = Some(CompressionFormat::Zip);
        assert!(BackupRestoreRequest::Export(classic).validate().is_ok());

        let BackupRestoreRequest::Export(mut datapump) = datapump_export(None) else {
            unreachable!()
        };
        datapump.compression = Some(CompressionFormat::Zip);
        assert_eq!(
            BackupRestoreRequest::Export(datapump).validate(),
            Err(BackupRestoreValidationError::CompressionNotSupported)
        );
    }

    #[test]
    fn job_states_allow_only_documented_transitions() {
        assert!(JobState::Starting.can_transition_to(JobState::Running));
        assert!(JobState::Starting.can_transition_to(JobState::CancellationRequested));
        assert!(JobState::Starting.can_transition_to(JobState::OutcomeUnconfirmed));
        assert!(JobState::Running.can_transition_to(JobState::OutcomeUnconfirmed));
        assert!(JobState::Running.can_transition_to(JobState::Success));
        assert!(JobState::Running.can_transition_to(JobState::CompletedWithWarnings));
        assert!(JobState::Running.can_transition_to(JobState::Failed));
        assert!(JobState::Running.can_transition_to(JobState::CancellationRequested));
        assert!(JobState::CancellationRequested.can_transition_to(JobState::Running));
        assert!(JobState::CancellationRequested.can_transition_to(JobState::CancelledConfirmed));
        assert!(JobState::CancellationRequested.can_transition_to(JobState::OutcomeUnconfirmed));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::Running));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::CancellationRequested));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::Success));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::CompletedWithWarnings));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::Failed));
        assert!(JobState::OutcomeUnconfirmed.can_transition_to(JobState::CancelledConfirmed));
        assert!(!JobState::Starting.can_transition_to(JobState::Success));
        assert!(!JobState::Success.can_transition_to(JobState::Running));
        assert!(!JobState::Failed.can_transition_to(JobState::CancelledConfirmed));
    }
}
