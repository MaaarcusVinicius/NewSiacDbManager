use std::collections::{HashMap, VecDeque};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{application::oracle::OracleDiagnostic, domain::backup_restore::JobState};

pub const MAX_ACTIVE_BACKUP_RESTORE_JOBS: usize = 2;
pub const MAX_TERMINAL_BACKUP_RESTORE_JOBS: usize = 50;
pub const BACKUP_RESTORE_EVENT_NAME: &str = "backup-restore://job-event";
/// Tail bound for the accumulated (block) safe output shown while a job is
/// running. Matches the final preview clip in the infrastructure layer so
/// the running view and the finished log have the same size ceiling.
pub const MAX_ACCUMULATED_OUTPUT_CHARS: usize = 16_000;
const OUTPUT_TRUNCATED_MARKER: &str = "[earlier output omitted]\n";

/// Appends one output chunk to the accumulated block, keeping only the most
/// recent `MAX_ACCUMULATED_OUTPUT_CHARS` (starting at a line boundary) so a
/// long-running utility never grows the snapshot without bound.
fn append_bounded_output(slot: &mut Option<String>, chunk: &str) {
    let mut text = slot.take().unwrap_or_default();
    text.push_str(chunk);
    if text.chars().count() > MAX_ACCUMULATED_OUTPUT_CHARS {
        let tail: String = text
            .chars()
            .rev()
            .take(MAX_ACCUMULATED_OUTPUT_CHARS)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        let tail = match tail.find('\n') {
            Some(index) => &tail[index + 1..],
            None => &tail[..],
        };
        text = format!("{OUTPUT_TRUNCATED_MARKER}{tail}");
    }
    *slot = Some(text);
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupRestoreClassification {
    pub state: JobState,
    pub diagnostic: Option<OracleDiagnostic>,
}

pub fn classify_backup_restore_process(
    exit_code: Option<i32>,
    output: &str,
    cancellation_requested: bool,
) -> BackupRestoreClassification {
    let oracle_codes = oracle_codes(output);
    let diagnostic = oracle_diagnostic(output, &oracle_codes);
    let normalized_output = output.to_ascii_lowercase();
    let has_explicit_failure = normalized_output.contains("terminated with errors")
        || reports_completed_errors(&normalized_output);
    let has_conflicting_oracle_error = oracle_codes
        .iter()
        .any(|code| code != "ORA-01013" && !is_known_warning_code(code));

    if cancellation_requested
        && is_confirmed_kill_job_output(&normalized_output)
        && !has_conflicting_oracle_error
        && !has_explicit_failure
    {
        return BackupRestoreClassification {
            state: JobState::CancelledConfirmed,
            diagnostic,
        };
    }

    if cancellation_requested
        && oracle_codes.iter().any(|code| code == "ORA-01013")
        && !has_conflicting_oracle_error
        && !has_explicit_failure
    {
        return BackupRestoreClassification {
            state: JobState::OutcomeUnconfirmed,
            diagnostic,
        };
    }

    let has_non_warning_oracle_error = oracle_codes.iter().any(|code| !is_known_warning_code(code));

    if has_non_warning_oracle_error || has_explicit_failure {
        return BackupRestoreClassification {
            state: JobState::Failed,
            diagnostic,
        };
    }

    let has_completion_marker = has_known_completion_marker(&normalized_output);
    let has_warnings = has_known_warning_marker(&normalized_output)
        || oracle_codes.iter().any(|code| is_known_warning_code(code));

    // Classic exp/imp exits non-zero precisely when it terminates
    // successfully with warnings (e.g. IMP-00041 objects created with
    // compilation warnings), so the utility's own successful-termination
    // marker wins over the exit code — but only with warning evidence; a
    // clean success marker with a non-zero exit remains a failure below.
    if has_completion_marker && (exit_code == Some(0) || has_warnings) {
        let state = if has_warnings {
            JobState::CompletedWithWarnings
        } else {
            JobState::Success
        };
        return BackupRestoreClassification { state, diagnostic };
    }

    if exit_code.is_some_and(|code| code != 0) {
        return BackupRestoreClassification {
            state: if cancellation_requested {
                JobState::OutcomeUnconfirmed
            } else {
                JobState::Failed
            },
            diagnostic,
        };
    }

    BackupRestoreClassification {
        state: JobState::OutcomeUnconfirmed,
        diagnostic,
    }
}

fn has_known_completion_marker(output: &str) -> bool {
    [
        "export terminated successfully without warnings",
        "import terminated successfully without warnings",
        "export terminated successfully with warnings",
        "import terminated successfully with warnings",
        "successfully completed",
        "completed with warnings",
    ]
    .iter()
    .any(|marker| output.contains(marker))
}

fn has_known_warning_marker(output: &str) -> bool {
    output.contains("with warnings") || output.contains("completed with warnings")
}

fn reports_completed_errors(output: &str) -> bool {
    output.lines().any(|line| {
        let Some(after) = line.split("completed with").nth(1) else {
            return false;
        };
        let count = after.trim_start().chars().take_while(char::is_ascii_digit);
        let count = count.collect::<String>();
        !count.is_empty()
            && count.parse::<u32>().is_ok_and(|count| count > 0)
            && after.contains("error")
    })
}

fn oracle_codes(output: &str) -> Vec<String> {
    output
        .lines()
        .flat_map(find_oracle_codes)
        .map(str::to_owned)
        .collect()
}

fn find_oracle_codes(line: &str) -> Vec<&str> {
    line.match_indices("ORA-")
        .filter_map(|(offset, _)| {
            let end = offset.checked_add(9)?;
            let candidate = line.get(offset..end)?;
            candidate
                .as_bytes()
                .get(4..9)?
                .iter()
                .all(u8::is_ascii_digit)
                .then_some(candidate)
        })
        .collect()
}

fn oracle_diagnostic(output: &str, codes: &[String]) -> Option<OracleDiagnostic> {
    let first_code = codes.first()?.clone();
    Some(OracleDiagnostic::new(Some(first_code), output))
}

fn is_known_warning_code(code: &str) -> bool {
    matches!(code, "ORA-31684" | "ORA-39082" | "ORA-39111")
}

fn is_confirmed_kill_job_output(output: &str) -> bool {
    output.contains("kill_job")
        && (output.contains("job stopped")
            || output.contains("job was killed")
            || output.contains("job killed"))
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionSnapshot {
    pub generation: u64,
    pub username: String,
    pub server_ip: String,
    pub service: String,
    pub port: u16,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleDirectoryOption {
    pub directory_name: String,
    pub directory_path: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackupRestoreOperationKind {
    Export,
    Import,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobEvent {
    pub job_id: String,
    pub sequence: u64,
    pub timestamp_unix_ms: u64,
    pub stage: String,
    pub state: JobState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safe_output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic: Option<OracleDiagnostic>,
    /// Reliable percentage (0-100) when the current phase can measure it
    /// (local compression); absent otherwise.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress_percent: Option<u8>,
}

impl std::fmt::Debug for JobEvent {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("JobEvent")
            .field("job_id", &self.job_id)
            .field("sequence", &self.sequence)
            .field("timestamp_unix_ms", &self.timestamp_unix_ms)
            .field("stage", &self.stage)
            .field("state", &self.state)
            .field("safe_output", &self.safe_output)
            .field("progress_percent", &self.progress_percent)
            .field(
                "diagnostic",
                &self.diagnostic.as_ref().map(|_| "[redacted]"),
            )
            .finish()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestoreJobSnapshot {
    pub job_id: String,
    pub operation: BackupRestoreOperationKind,
    pub mode: String,
    pub schema: String,
    pub target_label: String,
    pub connection: ConnectionSnapshot,
    pub state: JobState,
    pub sequence: u64,
    pub stage: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safe_output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic: Option<OracleDiagnostic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress_percent: Option<u8>,
    pub started_at_unix_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished_at_unix_ms: Option<u64>,
}

impl BackupRestoreJobSnapshot {
    pub fn redacted_debug(&self) -> String {
        format!(
            "BackupRestoreJobSnapshot {{ job_id: {:?}, operation: {:?}, mode: {:?}, schema: {:?}, target_label: {:?}, state: {:?}, sequence: {}, diagnostic: {:?} }}",
            self.job_id,
            self.operation,
            self.mode,
            self.schema,
            self.target_label,
            self.state,
            self.sequence,
            self.diagnostic.as_ref().map(|_| "[redacted]")
        )
    }
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
pub enum JobRegistryError {
    #[error("the maximum number of active jobs has been reached")]
    JobLimitReached,
    #[error("job identifier sequence is exhausted")]
    JobIdExhausted,
    #[error("job identifier was not found")]
    UnknownJob,
    #[error("job is still active and cannot be dismissed")]
    JobNotTerminal,
    #[error("job state transition is invalid")]
    InvalidTransition,
}

#[derive(Clone, Debug)]
pub struct JobRegistry {
    jobs: HashMap<String, JobState>,
    terminal_history: VecDeque<String>,
    active_job_count: usize,
    next_job_id: u64,
}

impl Default for JobRegistry {
    fn default() -> Self {
        Self {
            jobs: HashMap::new(),
            terminal_history: VecDeque::new(),
            active_job_count: 0,
            next_job_id: 1,
        }
    }
}

impl JobRegistry {
    pub fn try_start(&mut self) -> Result<String, JobRegistryError> {
        if self.active_job_count >= MAX_ACTIVE_BACKUP_RESTORE_JOBS {
            return Err(JobRegistryError::JobLimitReached);
        }

        let sequence = self.next_job_id;
        self.next_job_id = sequence
            .checked_add(1)
            .ok_or(JobRegistryError::JobIdExhausted)?;
        let job_id = format!("backup-restore-{sequence}");

        self.jobs.insert(job_id.clone(), JobState::Starting);
        self.active_job_count += 1;
        Ok(job_id)
    }

    pub fn transition(&mut self, job_id: &str, next: JobState) -> Result<(), JobRegistryError> {
        let current = self
            .jobs
            .get(job_id)
            .copied()
            .ok_or(JobRegistryError::UnknownJob)?;

        if !current.can_transition_to(next) {
            return Err(JobRegistryError::InvalidTransition);
        }

        if current.is_active() && next.is_terminal() {
            self.active_job_count -= 1;
        }

        self.jobs.insert(job_id.to_owned(), next);

        if next.is_terminal() {
            self.terminal_history.push_back(job_id.to_owned());
            while self.terminal_history.len() > MAX_TERMINAL_BACKUP_RESTORE_JOBS {
                if let Some(oldest_terminal) = self.terminal_history.pop_front() {
                    self.jobs.remove(&oldest_terminal);
                }
            }
        }

        Ok(())
    }

    pub fn state(&self, job_id: &str) -> Option<JobState> {
        self.jobs.get(job_id).copied()
    }

    pub fn dismiss_terminal(&mut self, job_id: &str) -> Result<(), JobRegistryError> {
        let state = self
            .jobs
            .get(job_id)
            .copied()
            .ok_or(JobRegistryError::UnknownJob)?;
        if !state.is_terminal() {
            return Err(JobRegistryError::JobNotTerminal);
        }
        self.jobs.remove(job_id);
        self.terminal_history
            .retain(|entry| entry.as_str() != job_id);
        Ok(())
    }

    pub fn active_count(&self) -> usize {
        self.active_job_count
    }
}

#[derive(Clone, Debug)]
pub struct BackupRestoreJobRecord {
    pub snapshot: BackupRestoreJobSnapshot,
}

#[derive(Clone, Debug, Default)]
pub struct BackupRestoreJobStore {
    registry: JobRegistry,
    records: HashMap<String, BackupRestoreJobRecord>,
    order: VecDeque<String>,
}

impl BackupRestoreJobStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn active_count(&self) -> usize {
        self.registry.active_count()
    }

    pub fn try_start(
        &mut self,
        operation: BackupRestoreOperationKind,
        mode: String,
        schema: String,
        target_label: String,
        connection: ConnectionSnapshot,
        started_at_unix_ms: u64,
    ) -> Result<BackupRestoreJobSnapshot, JobRegistryError> {
        let job_id = self.registry.try_start()?;
        let snapshot = BackupRestoreJobSnapshot {
            job_id: job_id.clone(),
            operation,
            mode,
            schema,
            target_label,
            connection,
            state: JobState::Starting,
            sequence: 0,
            stage: "starting".to_owned(),
            safe_output: None,
            diagnostic: None,
            progress_percent: None,
            started_at_unix_ms,
            finished_at_unix_ms: None,
        };
        self.order.push_back(job_id.clone());
        self.records.insert(
            job_id,
            BackupRestoreJobRecord {
                snapshot: snapshot.clone(),
            },
        );
        Ok(snapshot)
    }

    pub fn snapshot(&self, job_id: &str) -> Option<BackupRestoreJobSnapshot> {
        self.records
            .get(job_id)
            .map(|record| record.snapshot.clone())
    }

    pub fn dismiss_job(&mut self, job_id: &str) -> Result<(), JobRegistryError> {
        let record = self
            .records
            .get(job_id)
            .ok_or(JobRegistryError::UnknownJob)?;
        if !record.snapshot.state.is_terminal() {
            return Err(JobRegistryError::JobNotTerminal);
        }
        self.registry.dismiss_terminal(job_id)?;
        self.records.remove(job_id);
        self.order.retain(|entry| entry.as_str() != job_id);
        Ok(())
    }

    pub fn snapshots(&self) -> Vec<BackupRestoreJobSnapshot> {
        self.order
            .iter()
            .filter_map(|job_id| self.snapshot(job_id))
            .collect()
    }

    pub fn active_job_ids(&self) -> Vec<String> {
        self.order
            .iter()
            .filter(|job_id| self.registry.state(job_id).is_some_and(JobState::is_active))
            .cloned()
            .collect()
    }

    pub fn has_conflicting_import_target(
        &self,
        connection: &ConnectionSnapshot,
        schema: &str,
        tables: Option<&[String]>,
    ) -> bool {
        self.conflicting_import_job_id(connection, schema, tables)
            .is_some()
    }

    pub fn conflicting_import_job_id(
        &self,
        connection: &ConnectionSnapshot,
        schema: &str,
        tables: Option<&[String]>,
    ) -> Option<String> {
        self.snapshots()
            .into_iter()
            .find(|job| {
                if job.operation != BackupRestoreOperationKind::Import || !job.state.is_active() {
                    return false;
                }
                if job.connection.generation != connection.generation
                    || !job.schema.eq_ignore_ascii_case(schema)
                {
                    return false;
                }
                match tables {
                    None => true,
                    Some(requested) => {
                        // Conservative: if existing job target label is whole-schema marker, conflict.
                        if job.target_label == "*" {
                            return true;
                        }
                        let existing: std::collections::HashSet<String> = job
                            .target_label
                            .split(',')
                            .filter(|value| !value.is_empty())
                            .map(|value| value.to_ascii_uppercase())
                            .collect();
                        requested
                            .iter()
                            .any(|table| existing.contains(&table.to_ascii_uppercase()))
                    }
                }
            })
            .map(|job| job.job_id)
    }

    pub fn apply_state(
        &mut self,
        job_id: &str,
        next: JobState,
        stage: impl Into<String>,
        timestamp_unix_ms: u64,
        safe_output: Option<String>,
        diagnostic: Option<OracleDiagnostic>,
    ) -> Result<JobEvent, JobRegistryError> {
        self.registry.transition(job_id, next)?;
        let record = self
            .records
            .get_mut(job_id)
            .ok_or(JobRegistryError::UnknownJob)?;
        record.snapshot.state = next;
        record.snapshot.sequence = record.snapshot.sequence.saturating_add(1);
        record.snapshot.stage = stage.into();
        // A transition without output (e.g. cancellation requested) must not
        // wipe the block accumulated so far; the final transition carries
        // the full preview and replaces it explicitly.
        if safe_output.is_some() {
            record.snapshot.safe_output = safe_output.clone();
        }
        record.snapshot.diagnostic = diagnostic.clone();
        record.snapshot.progress_percent = None;
        if next.is_terminal() {
            record.snapshot.finished_at_unix_ms = Some(timestamp_unix_ms);
        }
        let event = JobEvent {
            job_id: job_id.to_owned(),
            sequence: record.snapshot.sequence,
            timestamp_unix_ms,
            stage: record.snapshot.stage.clone(),
            state: next,
            safe_output,
            diagnostic,
            progress_percent: None,
        };
        self.prune_terminal_records();
        Ok(event)
    }

    pub fn request_cancel(
        &mut self,
        job_id: &str,
        timestamp_unix_ms: u64,
    ) -> Result<JobEvent, JobRegistryError> {
        self.apply_state(
            job_id,
            JobState::CancellationRequested,
            "cancellation_requested",
            timestamp_unix_ms,
            None,
            None,
        )
    }

    pub fn record_progress(
        &mut self,
        job_id: &str,
        stage: impl Into<String>,
        timestamp_unix_ms: u64,
        safe_output: Option<String>,
        diagnostic: Option<OracleDiagnostic>,
        progress_percent: Option<u8>,
    ) -> Result<JobEvent, JobRegistryError> {
        let record = self
            .records
            .get_mut(job_id)
            .ok_or(JobRegistryError::UnknownJob)?;
        record.snapshot.sequence = record.snapshot.sequence.saturating_add(1);
        record.snapshot.stage = stage.into();
        if let Some(chunk) = &safe_output {
            append_bounded_output(&mut record.snapshot.safe_output, chunk);
        }
        if diagnostic.is_some() {
            record.snapshot.diagnostic = diagnostic.clone();
        }
        if let Some(percent) = progress_percent {
            record.snapshot.progress_percent = Some(percent.min(100));
        }
        Ok(JobEvent {
            job_id: job_id.to_owned(),
            sequence: record.snapshot.sequence,
            timestamp_unix_ms,
            stage: record.snapshot.stage.clone(),
            state: record.snapshot.state,
            // Events carry the accumulated block (not just the new chunk) so
            // every window renders the full running log, even if an earlier
            // chunk event was lost on the way.
            safe_output: record.snapshot.safe_output.clone(),
            diagnostic,
            progress_percent: record.snapshot.progress_percent,
        })
    }

    fn prune_terminal_records(&mut self) {
        while self.order.len() > MAX_TERMINAL_BACKUP_RESTORE_JOBS + MAX_ACTIVE_BACKUP_RESTORE_JOBS {
            // The oldest entry may be active/unconfirmed; prune the oldest
            // terminal (or registry-pruned) record wherever it sits instead
            // of stalling behind the front job.
            let position = self
                .order
                .iter()
                .position(|job_id| match self.registry.state(job_id) {
                    None => true,
                    Some(state) => state.is_terminal(),
                });
            let Some(position) = position else {
                break;
            };
            if let Some(job_id) = self.order.remove(position) {
                self.records.remove(&job_id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        BackupRestoreJobStore, BackupRestoreOperationKind, ConnectionSnapshot, JobEvent,
        JobRegistry, JobRegistryError, MAX_ACCUMULATED_OUTPUT_CHARS,
        MAX_ACTIVE_BACKUP_RESTORE_JOBS, MAX_TERMINAL_BACKUP_RESTORE_JOBS,
    };
    use crate::{application::oracle::OracleDiagnostic, domain::backup_restore::JobState};

    #[test]
    fn registry_allows_two_independent_jobs_and_rejects_a_third_without_queueing() {
        let mut jobs = JobRegistry::default();

        let export_id = jobs.try_start().unwrap();
        let import_id = jobs.try_start().unwrap();
        assert_eq!(export_id, "backup-restore-1");
        assert_eq!(import_id, "backup-restore-2");
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);
        assert_eq!(jobs.try_start(), Err(JobRegistryError::JobLimitReached));
        assert_eq!(jobs.state("backup-restore-3"), None);

        jobs.transition(&export_id, JobState::Running).unwrap();
        jobs.transition(&export_id, JobState::Success).unwrap();
        assert_eq!(jobs.state(&import_id), Some(JobState::Starting));
        assert_eq!(jobs.try_start().unwrap(), "backup-restore-3");
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);
    }

    #[test]
    fn registry_rejects_invalid_transitions_and_unknown_jobs() {
        let mut jobs = JobRegistry::default();

        let job_id = jobs.try_start().unwrap();
        assert_eq!(
            jobs.transition(&job_id, JobState::Success),
            Err(JobRegistryError::InvalidTransition)
        );
        assert_eq!(
            jobs.transition("missing", JobState::Running),
            Err(JobRegistryError::UnknownJob)
        );
    }

    #[test]
    fn outcome_unconfirmed_job_keeps_its_slot_until_the_result_is_known() {
        let mut jobs = JobRegistry::default();

        let uncertain_id = jobs.try_start().unwrap();
        jobs.transition(&uncertain_id, JobState::Running).unwrap();
        jobs.transition(&uncertain_id, JobState::CancellationRequested)
            .unwrap();
        jobs.transition(&uncertain_id, JobState::OutcomeUnconfirmed)
            .unwrap();
        let second_id = jobs.try_start().unwrap();

        assert_eq!(jobs.try_start(), Err(JobRegistryError::JobLimitReached));
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);

        jobs.transition(&uncertain_id, JobState::Running).unwrap();
        jobs.transition(&uncertain_id, JobState::CancellationRequested)
            .unwrap();
        assert_eq!(jobs.try_start(), Err(JobRegistryError::JobLimitReached));

        jobs.transition(&uncertain_id, JobState::CancelledConfirmed)
            .unwrap();
        assert_eq!(jobs.active_count(), 1);
        assert_eq!(jobs.state(&second_id), Some(JobState::Starting));
        assert_eq!(jobs.try_start().unwrap(), "backup-restore-3");
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);
    }

    #[test]
    fn registry_prunes_oldest_terminal_jobs_and_preserves_active_slots() {
        let mut jobs = JobRegistry::default();

        for index in 1..=60 {
            let job_id = jobs.try_start().unwrap();
            assert_eq!(job_id, format!("backup-restore-{index}"));
            jobs.transition(&job_id, JobState::Running).unwrap();
            jobs.transition(&job_id, JobState::Success).unwrap();
        }

        for index in 1..=10 {
            assert_eq!(jobs.state(&format!("backup-restore-{index}")), None);
        }
        for index in 11..=60 {
            assert_eq!(
                jobs.state(&format!("backup-restore-{index}")),
                Some(JobState::Success)
            );
        }

        let active_a = jobs.try_start().unwrap();
        let active_b = jobs.try_start().unwrap();
        assert_eq!(active_a, "backup-restore-61");
        assert_eq!(active_b, "backup-restore-62");
        assert_eq!(jobs.state(&active_a), Some(JobState::Starting));
        assert_eq!(jobs.state(&active_b), Some(JobState::Starting));
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);
        assert_eq!(
            jobs.jobs.len(),
            MAX_TERMINAL_BACKUP_RESTORE_JOBS + MAX_ACTIVE_BACKUP_RESTORE_JOBS
        );
        assert_eq!(jobs.try_start(), Err(JobRegistryError::JobLimitReached));

        jobs.transition(&active_a, JobState::Running).unwrap();
        jobs.transition(&active_a, JobState::Failed).unwrap();
        assert_eq!(jobs.active_count(), 1);
        assert_eq!(jobs.state("backup-restore-11"), None);
        assert_eq!(jobs.jobs.len(), MAX_TERMINAL_BACKUP_RESTORE_JOBS + 1);
        assert_eq!(jobs.try_start().unwrap(), "backup-restore-63");
        assert_eq!(jobs.active_count(), MAX_ACTIVE_BACKUP_RESTORE_JOBS);
        assert_eq!(
            jobs.jobs.len(),
            MAX_TERMINAL_BACKUP_RESTORE_JOBS + MAX_ACTIVE_BACKUP_RESTORE_JOBS
        );
    }

    #[test]
    fn registry_allocates_monotonic_ids_without_a_caller_supplied_id() {
        let mut jobs = JobRegistry::default();

        assert_eq!(jobs.try_start().unwrap(), "backup-restore-1");
        assert_eq!(jobs.try_start().unwrap(), "backup-restore-2");
    }

    #[test]
    fn connection_snapshot_has_only_non_secret_connection_metadata() {
        let snapshot = ConnectionSnapshot {
            generation: 7,
            username: "SIAC".to_owned(),
            server_ip: "127.0.0.1".to_owned(),
            service: "ORCL".to_owned(),
            port: 1521,
        };

        let value = serde_json::to_value(&snapshot).unwrap();
        assert_eq!(value.as_object().unwrap().len(), 5);
        assert!(value.get("password").is_none());
        assert!(!format!("{snapshot:?}").contains("password"));
    }

    #[test]
    fn job_event_serialization_has_no_password_and_preserves_oracle_diagnostic() {
        let message = format!(
            "ORA-00942: sensitive-oracle-message-{}",
            "detail".repeat(100)
        );
        let event = JobEvent {
            job_id: "job-1".to_owned(),
            sequence: 3,
            timestamp_unix_ms: 123,
            stage: "failed".to_owned(),
            state: JobState::Failed,
            safe_output: Some("ORA-00942: table or view does not exist".to_owned()),
            diagnostic: Some(OracleDiagnostic::new(
                Some("ORA-00942".to_owned()),
                &message,
            )),
            progress_percent: None,
        };

        let json = serde_json::to_string(&event).unwrap();
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        let debug = format!("{event:?}");
        assert!(value.get("password").is_none());
        assert!(!json.contains("password"));
        assert!(!debug.contains(&message));
        assert!(!debug.contains("sensitive-oracle-message"));
        assert_eq!(value["jobId"], "job-1");
        assert_eq!(value["sequence"], 3);
        assert_eq!(value["timestampUnixMs"], 123);
        assert_eq!(value["stage"], "failed");
        assert_eq!(value["state"], "failed");
        assert_eq!(value["diagnostic"]["code"], "ORA-00942");
        assert_eq!(value["diagnostic"]["message"], message);
    }

    #[test]
    fn job_store_keeps_per_job_snapshot_sequence_and_state_query_after_start() {
        let mut store = BackupRestoreJobStore::new();
        let snapshot = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".to_owned(),
                "SIAC".to_owned(),
                "backup.dmp".to_owned(),
                ConnectionSnapshot {
                    generation: 7,
                    username: "SIAC".to_owned(),
                    server_ip: "127.0.0.1".to_owned(),
                    service: "ORCL".to_owned(),
                    port: 1521,
                },
                100,
            )
            .unwrap();

        assert_eq!(snapshot.job_id, "backup-restore-1");
        assert_eq!(snapshot.state, JobState::Starting);
        assert_eq!(snapshot.sequence, 0);
        assert_eq!(store.snapshot(&snapshot.job_id).unwrap().schema, "SIAC");
        assert_eq!(
            store.snapshot(&snapshot.job_id).unwrap().target_label,
            "backup.dmp"
        );

        let event = store
            .apply_state(
                &snapshot.job_id,
                JobState::Running,
                "running",
                110,
                None,
                None,
            )
            .unwrap();
        assert_eq!(event.sequence, 1);
        assert_eq!(store.snapshot(&snapshot.job_id).unwrap().sequence, 1);
        assert_eq!(
            store.snapshot(&snapshot.job_id).unwrap().state,
            JobState::Running
        );
    }

    fn started_running_job(store: &mut BackupRestoreJobStore) -> String {
        let snapshot = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".to_owned(),
                "SIAC".to_owned(),
                "backup.dmp".to_owned(),
                ConnectionSnapshot {
                    generation: 7,
                    username: "SIAC".to_owned(),
                    server_ip: "127.0.0.1".to_owned(),
                    service: "ORCL".to_owned(),
                    port: 1521,
                },
                100,
            )
            .unwrap();
        store
            .apply_state(
                &snapshot.job_id,
                JobState::Running,
                "running",
                110,
                None,
                None,
            )
            .unwrap();
        snapshot.job_id
    }

    #[test]
    fn job_store_accumulates_output_chunks_as_a_block_while_running() {
        let mut store = BackupRestoreJobStore::new();
        let job_id = started_running_job(&mut store);

        let first = store
            .record_progress(
                &job_id,
                "output",
                120,
                Some(".. exporting table A".to_owned()),
                None,
                None,
            )
            .unwrap();
        assert_eq!(first.safe_output.as_deref(), Some(".. exporting table A"));

        let second = store
            .record_progress(
                &job_id,
                "output",
                130,
                Some(" 0 rows exported\n.. exporting table B\n".to_owned()),
                None,
                None,
            )
            .unwrap();
        // The event carries the accumulated block, not only the new chunk,
        // so log windows read the whole running log in block (issue #14).
        let expected = ".. exporting table A 0 rows exported\n.. exporting table B\n";
        assert_eq!(second.safe_output.as_deref(), Some(expected));
        assert_eq!(
            store.snapshot(&job_id).unwrap().safe_output.as_deref(),
            Some(expected)
        );

        // A transition without output must not wipe the accumulated block.
        store.request_cancel(&job_id, 140).unwrap();
        assert_eq!(
            store.snapshot(&job_id).unwrap().safe_output.as_deref(),
            Some(expected)
        );
    }

    #[test]
    fn accumulated_output_keeps_only_the_tail_from_a_line_boundary() {
        let mut store = BackupRestoreJobStore::new();
        let job_id = started_running_job(&mut store);

        store
            .record_progress(
                &job_id,
                "output",
                120,
                Some(format!(
                    "{}\n",
                    "a".repeat(MAX_ACCUMULATED_OUTPUT_CHARS - 10)
                )),
                None,
                None,
            )
            .unwrap();
        let event = store
            .record_progress(&job_id, "output", 130, Some("b".repeat(100)), None, None)
            .unwrap();

        assert_eq!(
            event.safe_output.as_deref(),
            Some(format!("[earlier output omitted]\n{}", "b".repeat(100)).as_str())
        );
    }

    #[test]
    fn job_store_supports_cancel_by_id_and_keeps_jobs_isolated() {
        let mut store = BackupRestoreJobStore::new();
        let a = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".to_owned(),
                "A".to_owned(),
                "a.dmp".to_owned(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".to_owned(),
                    server_ip: "127.0.0.1".to_owned(),
                    service: "ORCL".to_owned(),
                    port: 1521,
                },
                1,
            )
            .unwrap();
        let b = store
            .try_start(
                BackupRestoreOperationKind::Import,
                "data_pump".to_owned(),
                "B".to_owned(),
                "b.dmp".to_owned(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".to_owned(),
                    server_ip: "127.0.0.1".to_owned(),
                    service: "ORCL".to_owned(),
                    port: 1521,
                },
                2,
            )
            .unwrap();

        store
            .apply_state(&a.job_id, JobState::Running, "running", 10, None, None)
            .unwrap();
        store
            .apply_state(&b.job_id, JobState::Running, "running", 11, None, None)
            .unwrap();
        store.request_cancel(&b.job_id, 12).unwrap();

        assert_eq!(store.snapshot(&a.job_id).unwrap().state, JobState::Running);
        assert_eq!(
            store.snapshot(&b.job_id).unwrap().state,
            JobState::CancellationRequested
        );
        assert_eq!(store.snapshot(&b.job_id).unwrap().sequence, 2);
    }

    #[test]
    fn job_store_rejects_third_job_without_losing_existing_snapshots() {
        let mut store = BackupRestoreJobStore::new();
        let first = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".into(),
                "S1".into(),
                "1.dmp".into(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".into(),
                    server_ip: "127.0.0.1".into(),
                    service: "ORCL".into(),
                    port: 1521,
                },
                1,
            )
            .unwrap();
        let _second = store
            .try_start(
                BackupRestoreOperationKind::Import,
                "classic".into(),
                "S2".into(),
                "2.dmp".into(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".into(),
                    server_ip: "127.0.0.1".into(),
                    service: "ORCL".into(),
                    port: 1521,
                },
                2,
            )
            .unwrap();
        let err = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".into(),
                "S3".into(),
                "3.dmp".into(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".into(),
                    server_ip: "127.0.0.1".into(),
                    service: "ORCL".into(),
                    port: 1521,
                },
                3,
            )
            .unwrap_err();
        assert_eq!(err, JobRegistryError::JobLimitReached);
        assert!(store.snapshot(&first.job_id).is_some());
        assert_eq!(store.active_count(), 2);
    }

    #[test]
    fn job_store_reports_import_conflicts_and_close_cancellation_targets() {
        let mut store = BackupRestoreJobStore::new();
        let conn = ConnectionSnapshot {
            generation: 9,
            username: "U".into(),
            server_ip: "127.0.0.1".into(),
            service: "ORCL".into(),
            port: 1521,
        };
        let import = store
            .try_start(
                BackupRestoreOperationKind::Import,
                "classic".into(),
                "SIAC".into(),
                "CLIENTE,PRODUTO".into(),
                conn.clone(),
                1,
            )
            .unwrap();
        store
            .apply_state(&import.job_id, JobState::Running, "running", 2, None, None)
            .unwrap();

        assert!(store.has_conflicting_import_target(&conn, "SIAC", Some(&["CLIENTE".to_owned()])));
        assert_eq!(
            store.conflicting_import_job_id(&conn, "SIAC", Some(&["CLIENTE".to_owned()])),
            Some(import.job_id.clone())
        );
        assert!(!store.has_conflicting_import_target(&conn, "SIAC", Some(&["VENDA".to_owned()])));
        assert!(!store.has_conflicting_import_target(
            &ConnectionSnapshot {
                generation: 10,
                ..conn.clone()
            },
            "SIAC",
            Some(&["CLIENTE".to_owned()])
        ));

        let active = store.active_job_ids();
        assert_eq!(active, vec![import.job_id.clone()]);
        store.request_cancel(&import.job_id, 3).unwrap();
        assert_eq!(
            store.snapshot(&import.job_id).unwrap().state,
            JobState::CancellationRequested
        );
    }

    #[test]
    fn job_store_prunes_terminal_records_behind_an_active_front_job() {
        let mut store = BackupRestoreJobStore::new();
        let conn = ConnectionSnapshot {
            generation: 1,
            username: "U".into(),
            server_ip: "127.0.0.1".into(),
            service: "ORCL".into(),
            port: 1521,
        };
        let stuck = store
            .try_start(
                BackupRestoreOperationKind::Import,
                "data_pump".into(),
                "SIAC".into(),
                "*".into(),
                conn.clone(),
                1,
            )
            .unwrap();
        store
            .apply_state(&stuck.job_id, JobState::Running, "running", 2, None, None)
            .unwrap();
        store
            .apply_state(
                &stuck.job_id,
                JobState::OutcomeUnconfirmed,
                "outcome_unconfirmed",
                3,
                None,
                None,
            )
            .unwrap();

        for index in 0..60u64 {
            let job = store
                .try_start(
                    BackupRestoreOperationKind::Export,
                    "classic".into(),
                    "SIAC".into(),
                    "b.dmp".into(),
                    conn.clone(),
                    10 + index,
                )
                .unwrap();
            store
                .apply_state(
                    &job.job_id,
                    JobState::Running,
                    "running",
                    20 + index,
                    None,
                    None,
                )
                .unwrap();
            store
                .apply_state(
                    &job.job_id,
                    JobState::Success,
                    "success",
                    30 + index,
                    None,
                    None,
                )
                .unwrap();
        }

        assert!(store.snapshot(&stuck.job_id).is_some());
        assert!(
            store.snapshots().len()
                <= MAX_TERMINAL_BACKUP_RESTORE_JOBS + MAX_ACTIVE_BACKUP_RESTORE_JOBS
        );
    }

    #[test]
    fn job_store_records_outcome_unconfirmed_from_running_and_keeps_slot() {
        let mut store = BackupRestoreJobStore::new();
        let job = store
            .try_start(
                BackupRestoreOperationKind::Export,
                "classic".into(),
                "SIAC".into(),
                "backup.dmp".into(),
                ConnectionSnapshot {
                    generation: 1,
                    username: "U".into(),
                    server_ip: "127.0.0.1".into(),
                    service: "ORCL".into(),
                    port: 1521,
                },
                1,
            )
            .unwrap();

        store
            .apply_state(&job.job_id, JobState::Running, "running", 10, None, None)
            .unwrap();
        let event = store
            .apply_state(
                &job.job_id,
                JobState::OutcomeUnconfirmed,
                "outcome_unconfirmed",
                20,
                Some("utility ended".to_owned()),
                None,
            )
            .unwrap();

        assert_eq!(event.state, JobState::OutcomeUnconfirmed);
        let snapshot = store.snapshot(&job.job_id).unwrap();
        assert_eq!(snapshot.state, JobState::OutcomeUnconfirmed);
        assert_eq!(store.active_count(), 1);
        assert!(snapshot.finished_at_unix_ms.is_none());
    }

    #[test]
    fn job_store_dismisses_only_confirmed_terminal_jobs() {
        let mut store = BackupRestoreJobStore::new();
        let conn = ConnectionSnapshot {
            generation: 1,
            username: "U".into(),
            server_ip: "127.0.0.1".into(),
            service: "ORCL".into(),
            port: 1521,
        };
        let job = store
            .try_start(
                BackupRestoreOperationKind::Import,
                "classic".into(),
                "SIAC".into(),
                "*".into(),
                conn,
                1,
            )
            .unwrap();
        let job_id = job.job_id;

        assert_eq!(
            store.dismiss_job(&job_id),
            Err(JobRegistryError::JobNotTerminal)
        );
        store
            .apply_state(&job_id, JobState::Running, "running", 2, None, None)
            .unwrap();
        assert_eq!(
            store.dismiss_job(&job_id),
            Err(JobRegistryError::JobNotTerminal)
        );
        store
            .apply_state(
                &job_id,
                JobState::OutcomeUnconfirmed,
                "outcome_unconfirmed",
                3,
                None,
                None,
            )
            .unwrap();
        assert_eq!(
            store.dismiss_job(&job_id),
            Err(JobRegistryError::JobNotTerminal)
        );
        assert!(store.snapshot(&job_id).is_some());
        assert_eq!(store.active_count(), 1);

        store
            .apply_state(&job_id, JobState::Failed, "failed", 4, None, None)
            .unwrap();
        store.dismiss_job(&job_id).unwrap();
        assert!(store.snapshot(&job_id).is_none());
        assert!(store.snapshots().is_empty());
        assert_eq!(store.active_count(), 0);
        assert_eq!(
            store.dismiss_job(&job_id),
            Err(JobRegistryError::UnknownJob)
        );
    }
}

#[cfg(test)]
mod classification_tests {
    use super::classify_backup_restore_process;
    use crate::domain::backup_restore::JobState;

    #[test]
    fn known_success_markers_classify_success_only_with_zero_exit() {
        assert_eq!(
            classify_backup_restore_process(
                Some(0),
                "Export terminated successfully without warnings.",
                false
            )
            .state,
            JobState::Success
        );
        assert_eq!(
            classify_backup_restore_process(
                Some(0),
                "Job \"SIAC\" successfully completed at 12:00",
                false
            )
            .state,
            JobState::Success
        );
    }

    #[test]
    fn recognized_warning_outputs_classify_with_warnings() {
        let output = "Job \"SIAC\" successfully completed\nORA-39082: object created with compilation warnings";
        let result = classify_backup_restore_process(Some(0), output, false);

        assert_eq!(result.state, JobState::CompletedWithWarnings);
        assert_eq!(
            result.diagnostic.as_ref().unwrap().code.as_deref(),
            Some("ORA-39082")
        );
        assert_eq!(result.diagnostic.unwrap().message, output);
    }

    #[test]
    fn successful_termination_with_warnings_overrides_nonzero_exit() {
        // Real classic `imp` output shape (Issue #17): objects created with
        // compilation warnings, no ORA- codes, non-zero exit, and the
        // utility's own "terminated successfully with warnings" verdict.
        let output = concat!(
            "IMP-00041: Warning: object created with compilation warnings\n",
            "\"CREATE VIEW SIAC\".\"VW_EXAMPLE\" (\"ID\") AS \"SELECT 1 FROM DUAL\"\n",
            "About to enable constraints...\n",
            "Import terminated successfully with warnings.\n"
        );
        let result = classify_backup_restore_process(Some(1), output, false);
        assert_eq!(result.state, JobState::CompletedWithWarnings);
        assert!(result.diagnostic.is_none());

        // Warning-coded oracle diagnostics keep their diagnostic.
        let output = "Job \"SIAC\" successfully completed\nORA-39082: object created with compilation warnings";
        let result = classify_backup_restore_process(Some(1), output, false);
        assert_eq!(result.state, JobState::CompletedWithWarnings);
        assert_eq!(
            result.diagnostic.as_ref().unwrap().code.as_deref(),
            Some("ORA-39082")
        );

        // A clean success marker with a non-zero exit and no warning
        // evidence is not trusted.
        assert_eq!(
            classify_backup_restore_process(
                Some(1),
                "Export terminated successfully without warnings.",
                false
            )
            .state,
            JobState::Failed
        );
    }

    #[test]
    fn nonzero_exit_and_oracle_diagnostic_are_preserved_as_failure() {
        let output = "ORA-00942: table or view does not exist";
        let result = classify_backup_restore_process(Some(1), output, false);

        assert_eq!(result.state, JobState::Failed);
        assert_eq!(
            result.diagnostic.as_ref().unwrap().code.as_deref(),
            Some("ORA-00942")
        );
        assert_eq!(result.diagnostic.unwrap().message, output);
    }

    #[test]
    fn oracle_diagnostic_preserves_multiline_output_and_continuations() {
        let output = concat!(
            "Import started\n",
            "ORA-00942: table or view does not exist\n",
            "  object: OLD_SIAC.CLIENTE\n",
            "  additional Oracle detail line\n",
            "Import terminated with errors\n"
        );
        let result = classify_backup_restore_process(Some(1), output, false);

        assert_eq!(result.state, JobState::Failed);
        assert_eq!(
            result.diagnostic.as_ref().unwrap().code.as_deref(),
            Some("ORA-00942")
        );
        assert_eq!(result.diagnostic.unwrap().message, output);
    }

    #[test]
    fn unknown_output_or_missing_exit_code_remains_unconfirmed() {
        assert_eq!(
            classify_backup_restore_process(Some(0), "utility ended", false).state,
            JobState::OutcomeUnconfirmed
        );
        assert_eq!(
            classify_backup_restore_process(None, "utility ended", false).state,
            JobState::OutcomeUnconfirmed
        );
    }

    #[test]
    fn cancellation_requires_kill_job_evidence_and_no_conflicting_oracle_errors() {
        assert_eq!(
            classify_backup_restore_process(
                Some(1),
                "ORA-01013: user requested cancel of current operation",
                true
            )
            .state,
            JobState::OutcomeUnconfirmed
        );

        assert_eq!(
            classify_backup_restore_process(
                Some(1),
                "KILL_JOB completed: job stopped\nORA-01013: user requested cancel",
                true
            )
            .state,
            JobState::CancelledConfirmed
        );

        let conflicting_output = concat!(
            "KILL_JOB completed: job stopped\n",
            "ORA-01013: user requested cancel; ORA-00942: table or view does not exist"
        );
        let conflicting = classify_backup_restore_process(Some(1), conflicting_output, true);
        assert_eq!(conflicting.state, JobState::Failed);
        assert_eq!(
            conflicting.diagnostic.as_ref().unwrap().code.as_deref(),
            Some("ORA-01013")
        );
        assert_eq!(conflicting.diagnostic.unwrap().message, conflicting_output);

        assert_eq!(
            classify_backup_restore_process(Some(1), "utility stopped", true).state,
            JobState::OutcomeUnconfirmed
        );
        assert_eq!(
            classify_backup_restore_process(Some(1), "utility stopped", false).state,
            JobState::Failed
        );
    }
}
