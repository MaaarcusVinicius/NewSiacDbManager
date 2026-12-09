use std::{
    ffi::{OsStr, OsString},
    net::IpAddr,
    path::{Path, PathBuf},
};

use thiserror::Error;

use crate::{
    application::backup_restore::ConnectionSnapshot,
    domain::backup_restore::{
        BackupRestoreRequest, BackupRestoreValidationError, ExportDestination, ExportRequest,
        ImportRequest, ImportSource, OracleIdentifier, TableFilter,
    },
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupRestoreCommand {
    pub executable: PathBuf,
    pub arguments: Vec<OsString>,
}

pub struct BackupRestoreCommandBuilder;

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum BackupRestoreCommandBuildError {
    #[error(transparent)]
    InvalidRequest(#[from] BackupRestoreValidationError),
    #[error("Oracle utility path must be absolute")]
    UtilityPathNotAbsolute,
    #[error("Oracle connection metadata is invalid")]
    InvalidConnectionDetails,
}

impl BackupRestoreCommandBuilder {
    pub fn build(
        request: &BackupRestoreRequest,
        connection: &ConnectionSnapshot,
        executable: &Path,
    ) -> Result<BackupRestoreCommand, BackupRestoreCommandBuildError> {
        request.validate()?;

        if !executable.is_absolute() {
            return Err(BackupRestoreCommandBuildError::UtilityPathNotAbsolute);
        }

        let mut arguments = vec![connection_argument(connection)?];
        match request {
            BackupRestoreRequest::Export(request) => {
                append_export_arguments(&mut arguments, request)
            }
            BackupRestoreRequest::Import(request) => {
                append_import_arguments(&mut arguments, request)
            }
        }

        Ok(BackupRestoreCommand {
            executable: executable.to_path_buf(),
            arguments,
        })
    }
}

fn connection_argument(
    connection: &ConnectionSnapshot,
) -> Result<OsString, BackupRestoreCommandBuildError> {
    let username = OracleIdentifier::new(connection.username.to_ascii_uppercase())
        .map_err(|_| BackupRestoreCommandBuildError::InvalidConnectionDetails)?;
    let ip = connection
        .server_ip
        .parse::<IpAddr>()
        .map_err(|_| BackupRestoreCommandBuildError::InvalidConnectionDetails)?;
    let service = &connection.service;
    if connection.port == 0
        || service.is_empty()
        || service.len() > 128
        || !service.bytes().all(|character| {
            character.is_ascii_alphanumeric()
                || matches!(character, b'_' | b'$' | b'#' | b'.' | b'-')
        })
    {
        return Err(BackupRestoreCommandBuildError::InvalidConnectionDetails);
    }

    let host = match ip {
        IpAddr::V4(ip) => ip.to_string(),
        IpAddr::V6(ip) => format!("[{ip}]"),
    };
    Ok(format!(
        "USERID={}@//{}:{}/{}",
        username.as_str(),
        host,
        connection.port,
        service
    )
    .into())
}

fn append_export_arguments(arguments: &mut Vec<OsString>, request: &ExportRequest) {
    match &request.destination {
        ExportDestination::Local {
            dump_path,
            log_path,
        } => {
            arguments.push(parameter("FILE", dump_path.as_path().as_os_str()));
            arguments.push(parameter("LOG", log_path.as_path().as_os_str()));
            if request.filter.is_none() {
                arguments.push(parameter("OWNER", request.schema.as_str()));
            }
            let table_filter_schema = match request.filter.as_ref() {
                Some(TableFilter::Tables(_)) => Some(&request.schema),
                _ => None,
            };
            append_filter_arguments(arguments, request.filter.as_ref(), table_filter_schema);
            let options = &request.export_options;
            arguments.extend(
                [
                    "BUFFER=65536".to_owned(),
                    "COMPRESS=Y".to_owned(),
                    format!("GRANTS={}", yes_no(options.grants)),
                    format!("STATISTICS={}", options.statistics.as_exp_parameter()),
                    format!("INDEXES={}", yes_no(options.indexes)),
                    format!("CONSTRAINTS={}", yes_no(options.constraints)),
                    format!("TRIGGERS={}", yes_no(options.triggers)),
                    "ROWS=Y".to_owned(),
                ]
                .into_iter()
                .map(OsString::from),
            );
        }
        ExportDestination::OracleDirectory {
            directory,
            dump_filename,
            log_filename,
        } => {
            arguments.push(parameter("DIRECTORY", directory.as_str()));
            arguments.push(parameter("DUMPFILE", dump_filename.as_str()));
            arguments.push(parameter("LOGFILE", log_filename.as_str()));
            if !matches!(request.filter.as_ref(), Some(TableFilter::Tables(_))) {
                arguments.push(parameter("SCHEMAS", request.schema.as_str()));
            }
            append_filter_arguments(arguments, request.filter.as_ref(), Some(&request.schema));
            let options = &request.export_options;
            arguments.push(format!("STATISTICS={}", options.statistics.as_exp_parameter()).into());
            if !options.indexes {
                arguments.push("EXCLUDE=INDEX".into());
            }
            if !options.constraints {
                arguments.push("EXCLUDE=CONSTRAINT".into());
            }
            if !options.triggers {
                arguments.push("EXCLUDE=TRIGGER".into());
            }
            if request.overwrite_existing {
                arguments.push("REUSE_DUMPFILES=Y".into());
            }
        }
    }
}

fn append_import_arguments(arguments: &mut Vec<OsString>, request: &ImportRequest) {
    match &request.source {
        ImportSource::Local {
            dump_path,
            log_path,
        } => {
            arguments.push(parameter("LOG", log_path.as_path().as_os_str()));
            arguments.push(parameter("FILE", dump_path.as_path().as_os_str()));
            arguments.push(parameter("FROMUSER", request.source_schema.as_str()));
            arguments.push(parameter("TOUSER", request.destination_schema.as_str()));
            append_filter_arguments(arguments, request.filter.as_ref(), None);
            arguments.extend(
                [
                    "BUFFER=30720",
                    "COMMIT=NO",
                    "GRANTS=YES",
                    "IGNORE=YES",
                    "INDEXES=NO",
                    "ROWS=YES",
                    "SHOW=NO",
                    "CONSTRAINTS=NO",
                ]
                .into_iter()
                .map(OsString::from),
            );
        }
        ImportSource::OracleDirectory {
            directory,
            dump_filename,
            log_filename,
        } => {
            arguments.push(parameter("DIRECTORY", directory.as_str()));
            arguments.push(parameter("DUMPFILE", dump_filename.as_str()));
            arguments.push(parameter("LOGFILE", log_filename.as_str()));
            if !matches!(request.filter.as_ref(), Some(TableFilter::Tables(_))) {
                arguments.push(parameter("SCHEMAS", request.source_schema.as_str()));
            }
            arguments.push(parameter(
                "REMAP_SCHEMA",
                format!(
                    "{}:{}",
                    request.source_schema.as_str(),
                    request.destination_schema.as_str()
                ),
            ));
            append_filter_arguments(
                arguments,
                request.filter.as_ref(),
                Some(&request.source_schema),
            );
            if request.replace_existing {
                arguments.push("TABLE_EXISTS_ACTION=REPLACE".into());
            }
        }
    }
}

fn append_filter_arguments(
    arguments: &mut Vec<OsString>,
    filter: Option<&TableFilter>,
    schema: Option<&OracleIdentifier>,
) {
    match filter {
        None => {}
        Some(TableFilter::Tables(tables)) => {
            let tables = tables
                .iter()
                .map(|table| match schema {
                    Some(schema) => format!("{}.{}", schema.as_str(), table.as_str()),
                    None => table.as_str().to_owned(),
                })
                .collect::<Vec<_>>()
                .join(",");
            arguments.push(parameter("TABLES", format!("({tables})")));
        }
        Some(TableFilter::Exclude(tables)) => {
            arguments.extend(
                tables.iter().map(|table| {
                    parameter("EXCLUDE", format!("TABLE:\"IN('{}')\"", table.as_str()))
                }),
            );
        }
    }
}

fn yes_no(value: bool) -> &'static str {
    if value { "Y" } else { "N" }
}

fn parameter(name: &str, value: impl AsRef<OsStr>) -> OsString {
    let mut argument = OsString::from(name);
    argument.push("=");
    argument.push(value.as_ref());
    argument
}

#[cfg(test)]
mod tests {
    use super::BackupRestoreCommandBuilder;
    use crate::{
        application::backup_restore::ConnectionSnapshot,
        domain::backup_restore::{
            AbsoluteLocalPath, BackupMode, BackupRestoreRequest, ExportDestination, ExportOptions,
            ExportRequest, ExportStatistics, ImportRequest, ImportSource, OracleIdentifier,
            SafeFilename, TableFilter,
        },
    };
    use std::{
        ffi::OsString,
        path::{Path, PathBuf},
    };

    fn identifier(value: &str) -> OracleIdentifier {
        OracleIdentifier::new(value).unwrap()
    }

    fn filename(value: &str) -> SafeFilename {
        SafeFilename::new(value).unwrap()
    }

    fn local_path(value: &str) -> AbsoluteLocalPath {
        AbsoluteLocalPath::new(std::env::temp_dir().join(value)).unwrap()
    }

    fn connection() -> ConnectionSnapshot {
        ConnectionSnapshot {
            generation: 12,
            username: "SIAC".to_owned(),
            server_ip: "127.0.0.1".to_owned(),
            service: "ORCL".to_owned(),
            port: 1521,
        }
    }

    fn tool_bin() -> PathBuf {
        std::env::temp_dir().join("oracle-tools")
    }

    fn executable_for(request: &BackupRestoreRequest) -> PathBuf {
        let name = match request {
            BackupRestoreRequest::Export(request) => match request.mode {
                BackupMode::Classic => "exp.exe",
                BackupMode::DataPump => "expdp.exe",
            },
            BackupRestoreRequest::Import(request) => match request.mode {
                BackupMode::Classic => "imp.exe",
                BackupMode::DataPump => "impdp.exe",
            },
        };
        tool_bin().join(name)
    }

    fn argument_strings(arguments: &[OsString]) -> Vec<String> {
        arguments
            .iter()
            .map(|argument| argument.to_string_lossy().into_owned())
            .collect()
    }

    fn build(request: &BackupRestoreRequest) -> super::BackupRestoreCommand {
        BackupRestoreCommandBuilder::build(request, &connection(), &executable_for(request))
            .unwrap()
    }

    #[test]
    fn classic_export_uses_exp_with_separate_args_schema_filter_and_legacy_flags() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: Some(TableFilter::Tables(vec![
                identifier("CLIENTE"),
                identifier("PEDIDO"),
            ])),
            destination: ExportDestination::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });

        let command = build(&request);
        assert_eq!(command.executable, tool_bin().join("exp.exe"));
        assert_eq!(
            argument_strings(&command.arguments),
            vec![
                "USERID=SIAC@//127.0.0.1:1521/ORCL".to_owned(),
                format!("FILE={}", local_path("siac.dmp").as_path().display()),
                format!("LOG={}", local_path("siac-export.log").as_path().display()),
                "TABLES=(SIAC.CLIENTE,SIAC.PEDIDO)".to_owned(),
                "BUFFER=65536".to_owned(),
                "COMPRESS=Y".to_owned(),
                "GRANTS=Y".to_owned(),
                "STATISTICS=NONE".to_owned(),
                "INDEXES=N".to_owned(),
                "CONSTRAINTS=N".to_owned(),
                "TRIGGERS=Y".to_owned(),
                "ROWS=Y".to_owned(),
            ]
        );
    }

    #[test]
    fn classic_export_without_table_filter_targets_the_requested_schema() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("REPORTING"),
            filter: None,
            destination: ExportDestination::Local {
                dump_path: local_path("reporting.dmp"),
                log_path: local_path("reporting-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });

        let command = build(&request);
        assert_eq!(command.executable, tool_bin().join("exp.exe"));
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "OWNER=REPORTING")
        );
    }

    #[test]
    fn classic_import_uses_imp_source_and_destination_without_replace_toggle() {
        let request = BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::Classic,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter: Some(TableFilter::Tables(vec![identifier("CLIENTE")])),
            source: ImportSource::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-import.log"),
            },
            replace_existing: false,
        });

        let command = build(&request);
        assert_eq!(command.executable, tool_bin().join("imp.exe"));
        assert_eq!(
            argument_strings(&command.arguments),
            vec![
                "USERID=SIAC@//127.0.0.1:1521/ORCL".to_owned(),
                format!("LOG={}", local_path("siac-import.log").as_path().display()),
                format!("FILE={}", local_path("siac.dmp").as_path().display()),
                "FROMUSER=OLD_SIAC".to_owned(),
                "TOUSER=SIAC".to_owned(),
                "TABLES=(CLIENTE)".to_owned(),
                "BUFFER=30720".to_owned(),
                "COMMIT=NO".to_owned(),
                "GRANTS=YES".to_owned(),
                "IGNORE=YES".to_owned(),
                "INDEXES=NO".to_owned(),
                "ROWS=YES".to_owned(),
                "SHOW=NO".to_owned(),
                "CONSTRAINTS=NO".to_owned(),
            ]
        );
        assert!(
            !command
                .arguments
                .iter()
                .any(|argument| argument.to_string_lossy().contains("REPLACE"))
        );
    }

    #[test]
    fn datapump_export_uses_expdp_directory_dump_log_excludes_and_opt_in_overwrite() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::DataPump,
            schema: identifier("SIAC"),
            filter: Some(TableFilter::Exclude(vec![
                identifier("AUDIT_LOG"),
                identifier("TEMP_DATA"),
            ])),
            destination: ExportDestination::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-export.log"),
            },
            overwrite_existing: true,
            export_options: ExportOptions::default(),
            compression: None,
        });

        let command = build(&request);
        assert_eq!(command.executable, tool_bin().join("expdp.exe"));
        assert_eq!(
            argument_strings(&command.arguments),
            vec![
                "USERID=SIAC@//127.0.0.1:1521/ORCL",
                "DIRECTORY=BACKUP_DIR",
                "DUMPFILE=siac.dmp",
                "LOGFILE=siac-export.log",
                "SCHEMAS=SIAC",
                "EXCLUDE=TABLE:\"IN('AUDIT_LOG')\"",
                "EXCLUDE=TABLE:\"IN('TEMP_DATA')\"",
                "STATISTICS=NONE",
                "EXCLUDE=INDEX",
                "EXCLUDE=CONSTRAINT",
                "REUSE_DUMPFILES=Y",
            ]
        );
    }

    #[test]
    fn datapump_table_filter_uses_qualified_tables_instead_of_schema_mode() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::DataPump,
            schema: identifier("SIAC"),
            filter: Some(TableFilter::Tables(vec![identifier("CLIENTE")])),
            destination: ExportDestination::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });

        let command = build(&request);
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "TABLES=(SIAC.CLIENTE)")
        );
        assert!(
            !command
                .arguments
                .iter()
                .any(|argument| argument.to_string_lossy().starts_with("SCHEMAS="))
        );
    }

    #[test]
    fn datapump_full_schema_import_scopes_dump_to_source_schema() {
        let request = BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::DataPump,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter: None,
            source: ImportSource::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("multischema.dmp"),
                log_filename: filename("full-import.log"),
            },
            replace_existing: false,
        });

        let command = build(&request);
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "SCHEMAS=OLD_SIAC")
        );
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "REMAP_SCHEMA=OLD_SIAC:SIAC")
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| !argument.to_string_lossy().starts_with("TABLES="))
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| !argument.to_string_lossy().starts_with("EXCLUDE="))
        );
    }

    #[test]
    fn datapump_exclude_import_scopes_dump_to_source_schema() {
        let request = BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::DataPump,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter: Some(TableFilter::Exclude(vec![identifier("AUDIT_LOG")])),
            source: ImportSource::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("multischema.dmp"),
                log_filename: filename("exclude-import.log"),
            },
            replace_existing: false,
        });

        let command = build(&request);
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "SCHEMAS=OLD_SIAC")
        );
        assert!(
            command
                .arguments
                .iter()
                .any(|argument| argument == "REMAP_SCHEMA=OLD_SIAC:SIAC")
        );
        assert!(
            command.arguments.iter().any(|argument| {
                argument.to_string_lossy() == "EXCLUDE=TABLE:\"IN('AUDIT_LOG')\""
            })
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| !argument.to_string_lossy().starts_with("TABLES="))
        );
    }

    #[test]
    fn datapump_import_uses_impdp_remap_tables_and_opt_in_replace() {
        let request = BackupRestoreRequest::Import(ImportRequest {
            mode: BackupMode::DataPump,
            source_schema: identifier("OLD_SIAC"),
            destination_schema: identifier("SIAC"),
            filter: Some(TableFilter::Tables(vec![
                identifier("CLIENTE"),
                identifier("PEDIDO"),
            ])),
            source: ImportSource::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-import.log"),
            },
            replace_existing: true,
        });

        let command = build(&request);
        assert_eq!(command.executable, tool_bin().join("impdp.exe"));
        assert_eq!(
            argument_strings(&command.arguments),
            vec![
                "USERID=SIAC@//127.0.0.1:1521/ORCL",
                "DIRECTORY=BACKUP_DIR",
                "DUMPFILE=siac.dmp",
                "LOGFILE=siac-import.log",
                "REMAP_SCHEMA=OLD_SIAC:SIAC",
                "TABLES=(OLD_SIAC.CLIENTE,OLD_SIAC.PEDIDO)",
                "TABLE_EXISTS_ACTION=REPLACE",
            ]
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| !argument.to_string_lossy().starts_with("SCHEMAS="))
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| { !argument.to_string_lossy().starts_with("EXCLUDE=TABLE:") })
        );
    }

    #[test]
    fn local_paths_with_spaces_remain_one_argument_and_password_is_never_an_argument() {
        let dump_path =
            AbsoluteLocalPath::new(std::env::temp_dir().join("safe directory").join("siac.dmp"))
                .unwrap();
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::Local {
                dump_path: dump_path.clone(),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: true,
            export_options: ExportOptions::default(),
            compression: None,
        });

        let command = build(&request);
        let file_arguments = command
            .arguments
            .iter()
            .filter(|argument| argument.to_string_lossy().starts_with("FILE="))
            .collect::<Vec<_>>();
        assert_eq!(file_arguments.len(), 1);
        assert_eq!(
            file_arguments[0].to_string_lossy(),
            format!("FILE={}", dump_path.as_path().display())
        );
        assert!(command.arguments.iter().all(|argument| {
            !argument
                .to_string_lossy()
                .to_ascii_lowercase()
                .contains("password")
        }));
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| !argument.to_string_lossy().contains("REUSE_DUMPFILES"))
        );
        assert!(
            command
                .arguments
                .iter()
                .all(|argument| { !argument.to_string_lossy().contains("S3CR3T") })
        );
    }

    #[test]
    fn builder_rejects_relative_utility_paths_and_invalid_requests() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });
        assert!(
            BackupRestoreCommandBuilder::build(&request, &connection(), Path::new("exp.exe"))
                .is_err()
        );

        let invalid = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });
        assert!(
            BackupRestoreCommandBuilder::build(&invalid, &connection(), &executable_for(&invalid))
                .is_err()
        );
    }

    #[test]
    fn classic_export_maps_explicit_options_to_flags() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions {
                constraints: true,
                grants: false,
                indexes: true,
                triggers: false,
                statistics: ExportStatistics::Estimate,
            },
            compression: None,
        });

        let args = argument_strings(&build(&request).arguments);
        for expected in [
            "GRANTS=N",
            "STATISTICS=ESTIMATE",
            "INDEXES=Y",
            "CONSTRAINTS=Y",
            "TRIGGERS=N",
        ] {
            assert!(
                args.iter().any(|arg| arg == expected),
                "missing {expected}: {args:?}"
            );
        }
    }

    #[test]
    fn datapump_export_omits_object_excludes_when_options_are_enabled() {
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::DataPump,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::OracleDirectory {
                directory: identifier("BACKUP_DIR"),
                dump_filename: filename("siac.dmp"),
                log_filename: filename("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions {
                constraints: true,
                grants: true,
                indexes: true,
                triggers: true,
                statistics: ExportStatistics::Compute,
            },
            compression: None,
        });

        let args = argument_strings(&build(&request).arguments);
        assert!(
            args.iter().any(|arg| arg == "STATISTICS=COMPUTE"),
            "{args:?}"
        );
        for forbidden in [
            "EXCLUDE=INDEX",
            "EXCLUDE=CONSTRAINT",
            "EXCLUDE=TRIGGER",
            "EXCLUDE=STATISTICS",
        ] {
            assert!(
                !args.iter().any(|arg| arg == forbidden),
                "unexpected {forbidden}: {args:?}"
            );
        }
    }

    #[test]
    fn builder_needs_only_the_selected_executable_path() {
        // A station may have only the classic utilities installed; building a
        // classic export command must not require imp/expdp/impdp paths.
        let request = BackupRestoreRequest::Export(ExportRequest {
            mode: BackupMode::Classic,
            schema: identifier("SIAC"),
            filter: None,
            destination: ExportDestination::Local {
                dump_path: local_path("siac.dmp"),
                log_path: local_path("siac-export.log"),
            },
            overwrite_existing: false,
            export_options: ExportOptions::default(),
            compression: None,
        });
        let executable = std::env::temp_dir().join("oracle-tools").join("exp.exe");

        let command =
            BackupRestoreCommandBuilder::build(&request, &connection(), &executable).unwrap();

        assert_eq!(command.executable, executable);
    }
}
