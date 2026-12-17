use std::{
    collections::HashMap,
    fs::OpenOptions,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::{
    application::{
        backup_restore::{
            BACKUP_RESTORE_EVENT_NAME, BackupRestoreJobSnapshot, BackupRestoreJobStore,
            BackupRestoreOperationKind, JobEvent, MAX_ACCUMULATED_OUTPUT_CHARS,
            classify_backup_restore_process,
        },
        oracle::OracleDiagnostic,
    },
    domain::backup_restore::{BackupMode, BackupRestoreRequest, CompressionFormat, JobState},
    infrastructure::{
        backup_restore_command::BackupRestoreCommandBuilder,
        backup_restore_process::{
            BackupRestoreProcessConfig, BackupRestoreProcessControl, BackupRestoreProcessEventKind,
            BackupRestoreProcessPassword, BackupRestoreProcessRequest, BackupRestoreProcessResult,
            BackupRestoreProcessRunner, BackupRestoreProcessStopReason, MAX_TRANSCRIPT_BYTES,
            OracleToolAvailability, discover_oracle_tools,
        },
    },
};

const MAX_RECENT_OUTPUT_CHARS: usize = MAX_ACCUMULATED_OUTPUT_CHARS;

/// Prefix of the internal start error that carries the conflicting job id;
/// `lib.rs` maps it to the `BACKUP_RESTORE_IMPORT_CONFLICT` IPC code.
pub const IMPORT_CONFLICT_ERROR_PREFIX: &str = "backup-restore-import-conflict:";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestoreCapabilities {
    pub tools: Vec<BackupRestoreToolCapability>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestoreToolCapability {
    pub name: String,
    pub available: bool,
    pub path: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestoreJobStartResponse {
    pub job_id: String,
    pub snapshot: BackupRestoreJobSnapshot,
}

struct RunningJob {
    control: Arc<BackupRestoreProcessControl>,
}

struct BackupRestoreManagerInner {
    store: BackupRestoreJobStore,
    running: HashMap<String, RunningJob>,
    log_dir: PathBuf,
}

#[derive(Clone)]
pub struct BackupRestoreManager {
    inner: Arc<Mutex<BackupRestoreManagerInner>>,
}

impl BackupRestoreManager {
    pub fn new(log_dir: PathBuf) -> Self {
        Self {
            inner: Arc::new(Mutex::new(BackupRestoreManagerInner {
                store: BackupRestoreJobStore::new(),
                running: HashMap::new(),
                log_dir,
            })),
        }
    }

    pub fn capabilities(&self) -> BackupRestoreCapabilities {
        let tools = discover_oracle_tools()
            .into_iter()
            .map(|tool| BackupRestoreToolCapability {
                name: tool.name.to_owned(),
                available: tool.available,
                path: tool.path.as_ref().map(|path| path.display().to_string()),
            })
            .collect();
        BackupRestoreCapabilities { tools }
    }

    /// Builds the exact command the runner would execute (same builder and
    /// tool selection as `start_job`) for the user's confirmation dialog.
    /// The typed command never carries the password, so the preview is safe
    /// to display verbatim.
    pub fn preview_command(
        &self,
        request: &BackupRestoreRequest,
        connection: crate::application::backup_restore::ConnectionSnapshot,
    ) -> Result<String, String> {
        request.validate().map_err(|error| error.to_string())?;
        let tools = discover_oracle_tools();
        let selected_tool =
            select_tool(request, &tools).ok_or_else(|| "Oracle utility not found".to_owned())?;
        if !selected_tool.available || selected_tool.path.is_none() {
            return Err("Oracle utility is not available on this machine".to_owned());
        }
        let executable_path = selected_tool
            .path
            .clone()
            .ok_or_else(|| "Oracle utility is not available on this machine".to_owned())?;
        let command = BackupRestoreCommandBuilder::build(request, &connection, &executable_path)
            .map_err(|error| error.to_string())?;
        Ok(
            std::iter::once(command.executable.to_string_lossy().into_owned())
                .chain(
                    command
                        .arguments
                        .iter()
                        .map(|argument| argument.to_string_lossy().into_owned()),
                )
                .map(|part| quote_preview_arg(&part))
                .collect::<Vec<_>>()
                .join(" "),
        )
    }

    pub fn list_jobs(&self) -> Vec<BackupRestoreJobSnapshot> {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .store
            .snapshots()
    }

    pub fn get_job(&self, job_id: &str) -> Option<BackupRestoreJobSnapshot> {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .store
            .snapshot(job_id)
    }

    pub fn dismiss_job(&self, job_id: &str) -> Result<(), String> {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .store
            .dismiss_job(job_id)
            .map_err(|error| error.to_string())
    }

    pub fn has_active_jobs(&self) -> bool {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .store
            .active_count()
            > 0
    }

    pub fn cancel_job(
        &self,
        app: &AppHandle,
        job_id: &str,
    ) -> Result<BackupRestoreJobSnapshot, String> {
        let (event, control) = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            let event = inner
                .store
                .request_cancel(job_id, now_unix_ms())
                .map_err(|error| error.to_string())?;
            let control = inner.running.get(job_id).map(|job| job.control.clone());
            (event, control)
        };
        if let Some(control) = control {
            control.request_cancel();
        }
        let _ = app.emit(BACKUP_RESTORE_EVENT_NAME, &event);
        self.get_job(job_id)
            .ok_or_else(|| "job identifier was not found".to_owned())
    }

    pub fn cancel_all_active(&self, app: &AppHandle) {
        let (events, controls): (Vec<JobEvent>, Vec<Arc<BackupRestoreProcessControl>>) = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            let ids = inner.store.active_job_ids();
            let mut events = Vec::new();
            let mut controls = Vec::new();
            for id in ids {
                if let Ok(event) = inner.store.request_cancel(&id, now_unix_ms()) {
                    events.push(event);
                }
                if let Some(job) = inner.running.get(&id) {
                    controls.push(job.control.clone());
                }
            }
            (events, controls)
        };
        for control in controls {
            control.request_cancel();
        }
        for event in events {
            let _ = app.emit(BACKUP_RESTORE_EVENT_NAME, &event);
        }
    }

    pub fn active_count(&self) -> usize {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .store
            .active_count()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn start_job(
        &self,
        app: AppHandle,
        request: BackupRestoreRequest,
        password: String,
        connection: crate::application::backup_restore::ConnectionSnapshot,
        audit_username: String,
        audit_schema: String,
        force_overlap: bool,
    ) -> Result<BackupRestoreJobStartResponse, String> {
        request.validate().map_err(|error| error.to_string())?;
        validate_local_paths(&request)?;

        let tools = discover_oracle_tools();
        let selected_tool =
            select_tool(&request, &tools).ok_or_else(|| "Oracle utility not found".to_owned())?;
        if !selected_tool.available || selected_tool.path.is_none() {
            return Err("Oracle utility is not available on this machine".to_owned());
        }
        let executable_path = selected_tool
            .path
            .clone()
            .ok_or_else(|| "Oracle utility is not available on this machine".to_owned())?;
        let command = BackupRestoreCommandBuilder::build(&request, &connection, &executable_path)
            .map_err(|error| error.to_string())?;

        let (job_id, snapshot, log_dir) = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            if !force_overlap && let BackupRestoreRequest::Import(import) = &request {
                let tables: Option<Vec<String>> = match &import.filter {
                    Some(crate::domain::backup_restore::TableFilter::Tables(tables)) => Some(
                        tables
                            .iter()
                            .map(|table| table.as_str().to_owned())
                            .collect(),
                    ),
                    _ => None,
                };
                if let Some(conflicting_job_id) = inner.store.conflicting_import_job_id(
                    &connection,
                    import.destination_schema.as_str(),
                    tables.as_deref(),
                ) {
                    return Err(format!(
                        "{IMPORT_CONFLICT_ERROR_PREFIX}{conflicting_job_id}"
                    ));
                }
            }
            let operation = match &request {
                BackupRestoreRequest::Export(_) => BackupRestoreOperationKind::Export,
                BackupRestoreRequest::Import(_) => BackupRestoreOperationKind::Import,
            };
            let mode = match request_mode(&request) {
                BackupMode::Classic => "classic".to_owned(),
                BackupMode::DataPump => "data_pump".to_owned(),
            };
            let target_label = target_label(&request);
            let snapshot = inner
                .store
                .try_start(
                    operation,
                    mode,
                    audit_schema.clone(),
                    target_label,
                    connection.clone(),
                    now_unix_ms(),
                )
                .map_err(|error| error.to_string())?;
            let job_id = snapshot.job_id.clone();
            inner.running.insert(
                job_id.clone(),
                RunningJob {
                    control: Arc::new(BackupRestoreProcessControl::new()),
                },
            );
            (job_id, snapshot, inner.log_dir.clone())
        };

        let control = {
            let inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            inner
                .running
                .get(&snapshot.job_id)
                .map(|job| job.control.clone())
                .ok_or_else(|| "job identifier was not found".to_owned())?
        };

        let manager = self.clone();
        let app_for_thread = app.clone();
        let job_id_for_thread = job_id.clone();
        let password = BackupRestoreProcessPassword::new(password);
        let process_username = connection.username.clone();
        let selected_tool = selected_tool.clone();
        let request_for_audit = request.clone();

        std::thread::spawn(move || {
            // The store snapshot created by `try_start` is already sequence 0 /
            // `starting`; listeners learn about this job from the start response
            // and from sequenced transitions emitted below.
            let _ = manager.emit_transition(
                &app_for_thread,
                &job_id_for_thread,
                JobState::Running,
                "running",
                None,
                None,
            );

            let app_for_events = app_for_thread.clone();
            let manager_for_events = manager.clone();
            let job_id_for_events = job_id_for_thread.clone();
            let handler = Arc::new(move |event: crate::infrastructure::backup_restore_process::BackupRestoreProcessEvent| {
                manager_for_events.handle_process_event(&app_for_events, &job_id_for_events, event);
            });

            let process_request = BackupRestoreProcessRequest::new(
                command,
                password,
                process_username,
                BackupRestoreProcessConfig {
                    execution_timeout: std::time::Duration::from_secs(60 * 60),
                    password_prompt_timeout: std::time::Duration::from_secs(120),
                },
                &selected_tool,
                &log_dir,
            );

            let run_result = BackupRestoreProcessRunner::run(process_request, control, handler);
            manager.finish_job(
                &app_for_thread,
                &job_id_for_thread,
                request_for_audit,
                audit_username,
                audit_schema,
                run_result,
            );
        });

        Ok(BackupRestoreJobStartResponse { job_id, snapshot })
    }

    fn handle_process_event(
        &self,
        app: &AppHandle,
        job_id: &str,
        event: crate::infrastructure::backup_restore_process::BackupRestoreProcessEvent,
    ) {
        match event.kind {
            BackupRestoreProcessEventKind::Output { bytes, .. } => {
                let text = String::from_utf8_lossy(&bytes).to_string();
                let _ =
                    self.emit_progress(app, job_id, "output", Some(clip_output(&text)), None, None);
            }
            BackupRestoreProcessEventKind::PasswordPromptDetected => {
                let _ =
                    self.emit_progress(app, job_id, "password_prompt_detected", None, None, None);
            }
            BackupRestoreProcessEventKind::PasswordSent => {
                let _ = self.emit_progress(app, job_id, "password_sent", None, None, None);
            }
            BackupRestoreProcessEventKind::LocalStopRequested { reason } => {
                let _ = self.emit_progress(
                    app,
                    job_id,
                    "local_stop_requested",
                    Some(format!("Local stop requested: {reason:?}")),
                    None,
                    None,
                );
            }
            BackupRestoreProcessEventKind::RuntimeFailure { error } => {
                let diag = OracleDiagnostic::new(
                    None,
                    &format!("Local process runtime failure: {error:?}"),
                );
                let _ = self.emit_progress(app, job_id, "runtime_failure", None, Some(diag), None);
            }
            BackupRestoreProcessEventKind::Started { .. }
            | BackupRestoreProcessEventKind::ProcessExited { .. } => {}
        }
    }

    fn finish_job(
        &self,
        app: &AppHandle,
        job_id: &str,
        request: BackupRestoreRequest,
        audit_user: String,
        audit_schema: String,
        run_result: Result<
            BackupRestoreProcessResult,
            crate::infrastructure::backup_restore_process::BackupRestoreProcessError,
        >,
    ) {
        let (mut next_state, mut stage, mut safe_output, mut diagnostic) = match run_result {
            Ok(result) => classify_result(request_mode(&request), &result),
            Err(error) => (
                JobState::Failed,
                "failed".to_owned(),
                None,
                Some(OracleDiagnostic::new(None, &error.to_string())),
            ),
        };

        if let Some(format) = export_compression(&request)
            && matches!(
                next_state,
                JobState::Success | JobState::CompletedWithWarnings
            )
        {
            match self.compress_local_dump(app, job_id, &request, format) {
                Ok(archive_path) => {
                    if let Some(output) = &mut safe_output {
                        output.push_str(&format!("\nArchive created: {}", archive_path.display()));
                    }
                }
                Err(message) => {
                    if next_state == JobState::Success {
                        next_state = JobState::CompletedWithWarnings;
                        stage = "completed_with_warnings".to_owned();
                    }
                    if diagnostic.is_none() {
                        diagnostic = Some(OracleDiagnostic::new(None, &message));
                    }
                    if let Some(output) = &mut safe_output {
                        output.push_str(&format!("\nCompression failed: {message}"));
                    }
                }
            }
        }

        if let Err(error) =
            self.emit_transition(app, job_id, next_state, &stage, safe_output, diagnostic)
        {
            // Never swallow a finalization failure: the store snapshot is the
            // source of truth, so a rejected transition must be visible in logs
            // (job id / stage / registry error only — never diagnostic content).
            tracing::error!(
                job_id = %job_id,
                stage = %stage,
                error = %error,
                "failed to record final backup/restore job state"
            );
        }

        let final_state = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            inner.running.remove(job_id);
            inner
                .store
                .snapshot(job_id)
                .map(|s| s.state)
                .unwrap_or(next_state)
        };
        let log_dir = self
            .inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .log_dir
            .clone();
        append_audit_entry(
            &log_dir,
            job_id,
            &request,
            &audit_user,
            &audit_schema,
            final_state,
        );
    }

    fn emit_transition(
        &self,
        app: &AppHandle,
        job_id: &str,
        next: JobState,
        stage: &str,
        safe_output: Option<String>,
        diagnostic: Option<OracleDiagnostic>,
    ) -> Result<(), String> {
        let event = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            inner
                .store
                .apply_state(job_id, next, stage, now_unix_ms(), safe_output, diagnostic)
                .map_err(|error| error.to_string())?
        };
        let _ = app.emit(BACKUP_RESTORE_EVENT_NAME, &event);
        Ok(())
    }

    fn emit_progress(
        &self,
        app: &AppHandle,
        job_id: &str,
        stage: &str,
        safe_output: Option<String>,
        diagnostic: Option<OracleDiagnostic>,
        progress_percent: Option<u8>,
    ) -> Result<(), String> {
        let event = {
            let mut inner = self.inner.lock().unwrap_or_else(|error| error.into_inner());
            inner
                .store
                .record_progress(
                    job_id,
                    stage,
                    now_unix_ms(),
                    safe_output,
                    diagnostic,
                    progress_percent,
                )
                .map_err(|error| error.to_string())?
        };
        let _ = app.emit(BACKUP_RESTORE_EVENT_NAME, &event);
        Ok(())
    }

    fn compress_local_dump(
        &self,
        app: &AppHandle,
        job_id: &str,
        request: &BackupRestoreRequest,
        _format: CompressionFormat,
    ) -> Result<PathBuf, String> {
        let dump_path = match request {
            BackupRestoreRequest::Export(export) => match &export.destination {
                crate::domain::backup_restore::ExportDestination::Local { dump_path, .. } => {
                    dump_path.as_path().to_path_buf()
                }
                _ => {
                    return Err(
                        "compression is supported only for classic local exports".to_owned()
                    );
                }
            },
            _ => return Err("compression is supported only for classic local exports".to_owned()),
        };
        let archive_path = dump_path.with_extension("zip");
        let _ = self.emit_progress(app, job_id, "compacting", None, None, Some(0));
        let result = self.compress_zip(app, job_id, &dump_path, &archive_path);
        if result.is_ok() {
            let _ = self.emit_progress(app, job_id, "compacting", None, None, Some(100));
        }
        result.map(|()| archive_path)
    }

    fn compress_zip(
        &self,
        app: &AppHandle,
        job_id: &str,
        dump_path: &Path,
        archive_path: &Path,
    ) -> Result<(), String> {
        let total = std::fs::metadata(dump_path)
            .map(|meta| meta.len())
            .unwrap_or(0);
        let mut input = std::fs::File::open(dump_path)
            .map_err(|error| format!("could not open dump file for compression: {error}"))?;
        let output = std::fs::File::create(archive_path)
            .map_err(|error| format!("could not create archive file: {error}"))?;
        let mut writer = zip::ZipWriter::new(output);
        let file_name = dump_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("backup.dmp")
            .to_owned();
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let mut result = writer
            .start_file(&file_name, options)
            .map_err(|error| format!("could not create zip archive: {error}"));
        let mut done: u64 = 0;
        let mut last_percent: u8 = 0;
        let mut buffer = vec![0_u8; 1024 * 1024];
        if result.is_ok() {
            loop {
                match input.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(count) => {
                        done += count as u64;
                        if let Err(error) = writer.write_all(&buffer[..count]) {
                            result = Err(format!("could not write zip archive: {error}"));
                            break;
                        }
                        let percent = percent_of(done, total);
                        if percent != last_percent {
                            last_percent = percent;
                            let _ = self.emit_progress(
                                app,
                                job_id,
                                "compacting",
                                None,
                                None,
                                Some(percent),
                            );
                        }
                    }
                    Err(error) => {
                        result = Err(format!(
                            "could not read dump file during compression: {error}"
                        ));
                        break;
                    }
                }
            }
        }
        match result {
            Ok(()) => writer
                .finish()
                .map(|_| ())
                .map_err(|error| format!("could not finish zip archive: {error}")),
            Err(message) => {
                drop(writer);
                let _ = std::fs::remove_file(archive_path);
                Err(message)
            }
        }
    }
}

fn export_compression(request: &BackupRestoreRequest) -> Option<CompressionFormat> {
    match request {
        BackupRestoreRequest::Export(export) => export.compression,
        BackupRestoreRequest::Import(_) => None,
    }
}

fn percent_of(done: u64, total: u64) -> u8 {
    if total == 0 {
        return 100;
    }
    ((done.saturating_mul(100)) / total).min(100) as u8
}

fn classify_result(
    mode: BackupMode,
    result: &BackupRestoreProcessResult,
) -> (JobState, String, Option<String>, Option<OracleDiagnostic>) {
    // Prefer the bounded on-disk transcripts (full redacted streams, capped
    // by the runner) over the in-memory tail previews, so codes/markers
    // before the preview window still drive the classification.
    let output = read_transcript_text(&result.output.stdout_transcript_path)
        .unwrap_or_else(|| String::from_utf8_lossy(&result.output.stdout).into_owned());
    let stderr = read_transcript_text(&result.output.stderr_transcript_path)
        .unwrap_or_else(|| String::from_utf8_lossy(&result.output.stderr).into_owned());
    let combined = if stderr.trim().is_empty() {
        output
    } else {
        format!(
            "{output}
{stderr}"
        )
    };
    let caller_cancelled = matches!(
        result.stop_reason,
        Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop)
    );
    // A locally initiated stop (caller cancel or execution timeout) can never
    // prove that a Data Pump server-side job terminated: feed it to the
    // classifier as a cancellation so unknown outcomes stay
    // `OutcomeUnconfirmed` instead of becoming `Failed`.
    // NOTE: issuing DBMS_DATAPUMP.KILL_JOB for Data Pump is not implemented;
    // a locally stopped Data Pump job is only `CancelledConfirmed` when the
    // utility output itself carries kill-job evidence.
    let execution_timed_out = matches!(
        result.stop_reason,
        Some(BackupRestoreProcessStopReason::ExecutionTimeout)
    );
    let cancellation_requested =
        caller_cancelled || (mode == BackupMode::DataPump && execution_timed_out);
    let classification =
        classify_backup_restore_process(result.exit_code, &combined, cancellation_requested);

    // Classic utilities run entirely locally: when the caller cancelled and
    // the runner proves the client process was reaped, the outcome is a
    // confirmed cancellation (unless a conflicting Oracle error already
    // classified the run as a failure above).
    let state = if mode == BackupMode::Classic
        && caller_cancelled
        && result.local_termination.client_process_reaped
        && classification.state == JobState::OutcomeUnconfirmed
    {
        JobState::CancelledConfirmed
    } else {
        classification.state
    };
    let diagnostic = classification
        .diagnostic
        .or_else(|| match result.stop_reason {
            Some(BackupRestoreProcessStopReason::ExecutionTimeout) => Some(OracleDiagnostic::new(
                None,
                "Execution timed out; the local Oracle utility was terminated.",
            )),
            Some(BackupRestoreProcessStopReason::PasswordPromptTimeout) => {
                Some(OracleDiagnostic::new(
                    None,
                    "Password prompt timed out before the password was sent.",
                ))
            }
            _ => None,
        })
        .map(|diagnostic| {
            if diagnostic.code.is_some() {
                let message = oracle_excerpt(&combined);
                OracleDiagnostic::new(diagnostic.code.clone(), &message)
            } else {
                diagnostic
            }
        });
    let mut clipped = clip_output(&combined);
    if !result.output.stdout_transcript_complete || !result.output.stderr_transcript_complete {
        clipped.push_str("\n[transcript truncated]");
    }
    let safe_output = Some(clipped);
    let stage = match state {
        JobState::Success => "success",
        JobState::CompletedWithWarnings => "completed_with_warnings",
        JobState::Failed => "failed",
        JobState::CancelledConfirmed => "cancelled_confirmed",
        JobState::OutcomeUnconfirmed => "outcome_unconfirmed",
        JobState::CancellationRequested => "cancellation_requested",
        JobState::Running => "running",
        JobState::Starting => "starting",
    }
    .to_owned();
    (state, stage, safe_output, diagnostic)
}

/// Fail fast with a specific message when local classic-mode paths cannot
/// satisfy the request. Data Pump DIRECTORY targets are server-side and are
/// deliberately not checked here.
fn validate_local_paths(request: &BackupRestoreRequest) -> Result<(), String> {
    use crate::domain::backup_restore::{ExportDestination, ImportSource};

    fn check_parent_exists(path: &std::path::Path) -> Result<(), String> {
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
            && !parent.is_dir()
        {
            return Err(format!(
                "local directory does not exist: {}",
                parent.display()
            ));
        }
        Ok(())
    }

    match request {
        BackupRestoreRequest::Export(export) => match &export.destination {
            ExportDestination::Local {
                dump_path,
                log_path,
            } => {
                check_parent_exists(dump_path.as_path())?;
                check_parent_exists(log_path.as_path())?;
                if !export.overwrite_existing && dump_path.as_path().exists() {
                    // The bare filename is safe to show; it contains no secret
                    // and helps the user locate the conflicting file.
                    return Err(format!(
                        "local dump file already exists: {}",
                        dump_path
                            .as_path()
                            .file_name()
                            .map(|name| name.to_string_lossy().into_owned())
                            .unwrap_or_else(|| "dump file".to_owned())
                    ));
                }
                Ok(())
            }
            ExportDestination::OracleDirectory { .. } => Ok(()),
        },
        BackupRestoreRequest::Import(import) => match &import.source {
            ImportSource::Local {
                dump_path,
                log_path,
            } => {
                check_parent_exists(dump_path.as_path())?;
                check_parent_exists(log_path.as_path())?;
                if !dump_path.as_path().is_file() {
                    return Err(format!(
                        "local dump file does not exist: {}",
                        dump_path
                            .as_path()
                            .file_name()
                            .map(|name| name.to_string_lossy().into_owned())
                            .unwrap_or_else(|| "dump file".to_owned())
                    ));
                }
                Ok(())
            }
            ImportSource::OracleDirectory { .. } => Ok(()),
        },
    }
}

fn read_transcript_text(path: &Path) -> Option<String> {
    let mut limited = std::fs::File::open(path)
        .ok()?
        .take(MAX_TRANSCRIPT_BYTES as u64);
    let mut text = String::new();
    limited.read_to_string(&mut text).ok()?;
    Some(text)
}

/// Bounded excerpt around the first Oracle error line (plus indented
/// continuation lines), so snapshots/events do not carry the whole spool.
fn oracle_excerpt(output: &str) -> String {
    const MAX_EXCERPT_CHARS: usize = 4_000;
    const MAX_EXCERPT_LINES: usize = 8;

    let mut excerpt: Vec<&str> = Vec::new();
    for line in output.lines() {
        if excerpt.is_empty() {
            if line.contains("ORA-") {
                excerpt.push(line);
            }
            continue;
        }
        let is_continuation = line.starts_with(|character: char| character.is_whitespace());
        if !is_continuation || excerpt.len() >= MAX_EXCERPT_LINES {
            break;
        }
        excerpt.push(line);
    }
    if excerpt.is_empty() {
        return clip_output(output);
    }
    let joined = excerpt.join("\n");
    if joined.chars().count() <= MAX_EXCERPT_CHARS {
        joined
    } else {
        joined.chars().take(MAX_EXCERPT_CHARS).collect()
    }
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .try_into()
        .unwrap_or(u64::MAX)
}

fn clip_output(text: &str) -> String {
    if text.chars().count() <= MAX_RECENT_OUTPUT_CHARS {
        return text.to_owned();
    }
    text.chars()
        .rev()
        .take(MAX_RECENT_OUTPUT_CHARS)
        .collect::<String>()
        .chars()
        .rev()
        .collect()
}

fn request_mode(request: &BackupRestoreRequest) -> BackupMode {
    match request {
        BackupRestoreRequest::Export(request) => request.mode,
        BackupRestoreRequest::Import(request) => request.mode,
    }
}

fn target_label(request: &BackupRestoreRequest) -> String {
    match request {
        BackupRestoreRequest::Export(request) => filter_label(request.filter.as_ref()),
        BackupRestoreRequest::Import(request) => filter_label(request.filter.as_ref()),
    }
}

fn filter_label(filter: Option<&crate::domain::backup_restore::TableFilter>) -> String {
    match filter {
        Some(crate::domain::backup_restore::TableFilter::Tables(tables)) => tables
            .iter()
            .map(|t| t.as_str().to_owned())
            .collect::<Vec<_>>()
            .join(","),
        Some(crate::domain::backup_restore::TableFilter::Exclude(tables)) => format!(
            "EXCLUDE:{}",
            tables
                .iter()
                .map(|t| t.as_str().to_owned())
                .collect::<Vec<_>>()
                .join(",")
        ),
        None => "*".to_owned(),
    }
}

fn quote_preview_arg(value: &str) -> String {
    if value.is_empty() || value.chars().any(|c| c.is_whitespace() || c == '"') {
        format!("\"{}\"", value.replace('"', ""))
    } else {
        value.to_owned()
    }
}

fn select_tool<'a>(
    request: &BackupRestoreRequest,
    tools: &'a [OracleToolAvailability; 4],
) -> Option<&'a OracleToolAvailability> {
    let name = match (request, request_mode(request)) {
        (BackupRestoreRequest::Export(_), BackupMode::Classic) => "exp.exe",
        (BackupRestoreRequest::Import(_), BackupMode::Classic) => "imp.exe",
        (BackupRestoreRequest::Export(_), BackupMode::DataPump) => "expdp.exe",
        (BackupRestoreRequest::Import(_), BackupMode::DataPump) => "impdp.exe",
    };
    tools.iter().find(|tool| tool.name == name)
}

fn append_audit_entry(
    log_dir: &Path,
    job_id: &str,
    request: &BackupRestoreRequest,
    user: &str,
    schema: &str,
    result: JobState,
) {
    let (operation, mode) = match request {
        BackupRestoreRequest::Export(r) => (
            "export",
            match r.mode {
                BackupMode::Classic => "classic",
                BackupMode::DataPump => "data_pump",
            },
        ),
        BackupRestoreRequest::Import(r) => (
            "import",
            match r.mode {
                BackupMode::Classic => "classic",
                BackupMode::DataPump => "data_pump",
            },
        ),
    };
    let entry = serde_json::json!({
        "timestampUnixMs": now_unix_ms(),
        "jobId": job_id,
        "operation": operation,
        "user": user,
        "schema": schema,
        "mode": mode,
        "result": format!("{result:?}").to_lowercase(),
    });
    let path = log_dir.join("backup-restore-audit.jsonl");
    let write_result = (|| -> std::io::Result<()> {
        std::fs::create_dir_all(log_dir)?;
        let mut file = OpenOptions::new().create(true).append(true).open(&path)?;
        writeln!(file, "{entry}")
    })();
    if let Err(error) = write_result {
        // Metadata-only audit must never fail silently; log the io error kind
        // (no entry contents, no paths with user data beyond the log dir).
        tracing::warn!(error = %error, "could not append backup/restore audit entry");
    }
}

#[cfg(test)]
mod classify_result_tests {
    use std::path::{Path, PathBuf};

    use super::*;
    use crate::infrastructure::backup_restore_process::{
        BackupRestoreLocalTerminationEvidence, BackupRestoreProcessOutput,
    };

    fn synthetic_result(
        stdout: &str,
        exit_code: Option<i32>,
        stop_reason: Option<BackupRestoreProcessStopReason>,
        client_reaped: bool,
    ) -> BackupRestoreProcessResult {
        BackupRestoreProcessResult {
            output: BackupRestoreProcessOutput {
                stdout: stdout.as_bytes().to_vec(),
                stdout_truncated: false,
                stderr: Vec::new(),
                stderr_truncated: false,
                stdout_transcript_path: PathBuf::from("stdout.transcript"),
                stderr_transcript_path: PathBuf::from("stderr.transcript"),
                stdout_transcript_complete: true,
                stderr_transcript_complete: true,
            },
            exit_code,
            password_sent: true,
            stop_reason,
            runtime_error: None,
            local_termination: BackupRestoreLocalTerminationEvidence {
                job_object_assigned: client_reaped,
                terminate_job_object_attempted: client_reaped,
                terminate_job_object_succeeded: client_reaped,
                job_handle_closed_with_kill_on_close: client_reaped,
                client_process_reaped: client_reaped,
            },
            output_events_dropped: false,
        }
    }

    fn state_of(mode: BackupMode, result: &BackupRestoreProcessResult) -> JobState {
        classify_result(mode, result).0
    }

    #[test]
    fn classic_caller_cancel_with_reaped_client_is_cancelled_confirmed() {
        let result = synthetic_result(
            "Export terminated by user request",
            Some(1),
            Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop),
            true,
        );
        assert_eq!(
            state_of(BackupMode::Classic, &result),
            JobState::CancelledConfirmed
        );
    }

    #[test]
    fn classic_caller_cancel_without_reaped_client_stays_unconfirmed() {
        let result = synthetic_result(
            "Export terminated by user request",
            Some(1),
            Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop),
            false,
        );
        assert_eq!(
            state_of(BackupMode::Classic, &result),
            JobState::OutcomeUnconfirmed
        );
    }

    #[test]
    fn classic_execution_timeout_is_failed_with_a_timeout_diagnostic() {
        let result = synthetic_result(
            "Exporting data",
            Some(1),
            Some(BackupRestoreProcessStopReason::ExecutionTimeout),
            true,
        );
        let (state, _stage, _safe_output, diagnostic) =
            classify_result(BackupMode::Classic, &result);
        assert_eq!(state, JobState::Failed);
        let diagnostic = diagnostic.expect("timeout must carry a safe diagnostic");
        assert!(diagnostic.message.contains("timed out"));
    }

    #[test]
    fn datapump_execution_timeout_is_unconfirmed_not_failed() {
        let result = synthetic_result(
            "Job \"SYS_EXPORT_SCHEMA_01\" started",
            Some(1),
            Some(BackupRestoreProcessStopReason::ExecutionTimeout),
            true,
        );
        assert_eq!(
            state_of(BackupMode::DataPump, &result),
            JobState::OutcomeUnconfirmed
        );
    }

    #[test]
    fn datapump_caller_cancel_without_remote_evidence_is_unconfirmed() {
        let result = synthetic_result(
            "Job \"SYS_EXPORT_SCHEMA_01\" started",
            Some(1),
            Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop),
            true,
        );
        assert_eq!(
            state_of(BackupMode::DataPump, &result),
            JobState::OutcomeUnconfirmed
        );
    }

    #[test]
    fn datapump_caller_cancel_with_kill_job_evidence_is_cancelled_confirmed() {
        let result = synthetic_result(
            "KILL_JOB completed: job stopped",
            Some(1),
            Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop),
            true,
        );
        assert_eq!(
            state_of(BackupMode::DataPump, &result),
            JobState::CancelledConfirmed
        );
    }

    #[test]
    fn password_prompt_timeout_is_failed_in_both_modes_with_diagnostic() {
        let result = synthetic_result(
            "Export: Release 19.0.0.0.0 - Production",
            Some(1),
            Some(BackupRestoreProcessStopReason::PasswordPromptTimeout),
            true,
        );
        for mode in [BackupMode::Classic, BackupMode::DataPump] {
            let (state, _stage, _safe_output, diagnostic) = classify_result(mode, &result);
            assert_eq!(state, JobState::Failed, "mode {mode:?}");
            assert!(diagnostic.is_some(), "mode {mode:?}");
        }
    }

    #[test]
    fn datapump_timeout_with_conflicting_oracle_error_stays_failed() {
        let result = synthetic_result(
            "ORA-00942: table or view does not exist",
            Some(1),
            Some(BackupRestoreProcessStopReason::ExecutionTimeout),
            true,
        );
        assert_eq!(state_of(BackupMode::DataPump, &result), JobState::Failed);
    }

    #[test]
    fn classic_caller_cancel_with_conflicting_oracle_error_stays_failed() {
        let result = synthetic_result(
            "ORA-00942: table or view does not exist",
            Some(1),
            Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop),
            true,
        );
        assert_eq!(state_of(BackupMode::Classic, &result), JobState::Failed);
    }

    #[test]
    fn local_preflight_rejects_existing_dump_without_overwrite() {
        let dir = unique_temp_dir("siac-c7-preflight");
        std::fs::write(dir.join("existing.dmp"), b"x").unwrap();
        let dump = create_local_path(&dir, "existing.dmp");
        let log = create_local_path(&dir, "export.log");
        let request = local_export_request(dump.clone(), log.clone(), false);

        let error = validate_local_paths(&request).unwrap_err();
        assert!(error.contains("already exists"), "{error}");

        let overwrite_request = local_export_request(dump, log, true);
        assert!(validate_local_paths(&overwrite_request).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_preflight_allows_missing_dump_when_overwrite_is_off() {
        let dir = unique_temp_dir("siac-c7-preflight-missing");
        let request = local_export_request(
            create_local_path(&dir, "new.dmp"),
            create_local_path(&dir, "export.log"),
            false,
        );
        assert!(validate_local_paths(&request).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_preflight_rejects_missing_import_dump() {
        let dir = unique_temp_dir("siac-c7-preflight-import");
        let request = BackupRestoreRequest::Import(crate::domain::backup_restore::ImportRequest {
            mode: BackupMode::Classic,
            source_schema: oracle_identifier("OLD_SIAC"),
            destination_schema: oracle_identifier("SIAC"),
            filter: None,
            source: crate::domain::backup_restore::ImportSource::Local {
                dump_path: create_local_path(&dir, "missing.dmp"),
                log_path: create_local_path(&dir, "import.log"),
            },
            replace_existing: false,
        });

        let error = validate_local_paths(&request).unwrap_err();
        assert!(error.contains("does not exist"), "{error}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn local_preflight_rejects_missing_parent_directory() {
        let request = local_export_request(
            crate::domain::backup_restore::AbsoluteLocalPath::new(
                std::env::temp_dir()
                    .join("siac-c7-does-not-exist-dir")
                    .join("dump.dmp"),
            )
            .unwrap(),
            local_export_request_log(),
            false,
        );

        let error = validate_local_paths(&request).unwrap_err();
        assert!(error.contains("directory does not exist"), "{error}");
    }

    fn oracle_identifier(value: &str) -> crate::domain::backup_restore::OracleIdentifier {
        crate::domain::backup_restore::OracleIdentifier::new(value).unwrap()
    }

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "{prefix}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn create_local_path(
        dir: &Path,
        filename: &str,
    ) -> crate::domain::backup_restore::AbsoluteLocalPath {
        crate::domain::backup_restore::AbsoluteLocalPath::new(dir.join(filename)).unwrap()
    }

    fn local_export_request_log() -> crate::domain::backup_restore::AbsoluteLocalPath {
        create_local_path(&std::env::temp_dir(), "siac-c7-export.log")
    }

    fn local_export_request(
        dump_path: crate::domain::backup_restore::AbsoluteLocalPath,
        log_path: crate::domain::backup_restore::AbsoluteLocalPath,
        overwrite_existing: bool,
    ) -> BackupRestoreRequest {
        BackupRestoreRequest::Export(crate::domain::backup_restore::ExportRequest {
            mode: BackupMode::Classic,
            schema: oracle_identifier("SIAC"),
            filter: None,
            destination: crate::domain::backup_restore::ExportDestination::Local {
                dump_path,
                log_path,
            },
            overwrite_existing,
            export_options: crate::domain::backup_restore::ExportOptions::default(),
            compression: None,
        })
    }

    #[test]
    fn compression_progress_helpers_report_bounded_percents() {
        assert_eq!(percent_of(0, 100), 0);
        assert_eq!(percent_of(50, 100), 50);
        assert_eq!(percent_of(150, 100), 100);
        assert_eq!(percent_of(10, 0), 100);
    }

    #[test]
    fn transcript_beyond_preview_tail_drives_classification_with_excerpt() {
        let dir = unique_temp_dir("siac-c11-transcript");
        let stdout_path = dir.join("stdout.transcript");
        let filler = "x".repeat(300_000);
        std::fs::write(
            &stdout_path,
            format!(
                "ORA-39082: object created with compilation warnings\n{filler}\nJob \"SIAC\" successfully completed\n"
            ),
        )
        .unwrap();
        let mut result = synthetic_result("filler tail only", Some(0), None, false);
        result.output.stdout_transcript_path = stdout_path;

        let (state, _stage, _safe_output, diagnostic) =
            classify_result(BackupMode::DataPump, &result);

        assert_eq!(state, JobState::CompletedWithWarnings);
        let diagnostic = diagnostic.expect("warning diagnostic");
        assert_eq!(diagnostic.code.as_deref(), Some("ORA-39082"));
        assert!(diagnostic.message.starts_with("ORA-39082"));
        assert!(!diagnostic.message.contains(&"x".repeat(100)));
        assert!(diagnostic.message.chars().count() < 4_000);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn audit_entry_creates_missing_log_directory() {
        let dir = unique_temp_dir("siac-c11-audit-parent")
            .join("nested")
            .join("logs");
        assert!(!dir.exists());
        let request = local_export_request(
            create_local_path(&std::env::temp_dir(), "siac-c11-audit.dmp"),
            create_local_path(&std::env::temp_dir(), "siac-c11-audit.log"),
            false,
        );

        append_audit_entry(
            &dir,
            "backup-restore-1",
            &request,
            "SIAC",
            "SIAC",
            JobState::Success,
        );

        let content = std::fs::read_to_string(dir.join("backup-restore-audit.jsonl")).unwrap();
        assert!(content.contains("backup-restore-1"));
        assert!(content.contains("\"result\":\"success\""));
    }

    #[test]
    fn command_preview_quoting_wraps_only_arguments_with_spaces_or_quotes() {
        assert_eq!(
            quote_preview_arg("USERID=ADMIN@//127.0.0.1:1521/ORCL"),
            "USERID=ADMIN@//127.0.0.1:1521/ORCL"
        );
        assert_eq!(
            quote_preview_arg(r"FILE=D:\Backup\Admin Local\backup.dmp"),
            r#""FILE=D:\Backup\Admin Local\backup.dmp""#
        );
        assert_eq!(quote_preview_arg(""), "\"\"");
    }

    #[test]
    fn datapump_natural_success_is_unchanged() {
        let result = synthetic_result(
            "Export terminated successfully without warnings.",
            Some(0),
            None,
            false,
        );
        assert_eq!(state_of(BackupMode::DataPump, &result), JobState::Success);
    }
}
