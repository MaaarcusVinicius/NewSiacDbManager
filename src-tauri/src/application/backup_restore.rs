use std::collections::{HashMap, VecDeque};

use serde::Serialize;
use thiserror::Error;

use crate::{application::oracle::OracleDiagnostic, domain::backup_restore::JobState};

pub const MAX_ACTIVE_BACKUP_RESTORE_JOBS: usize = 2;
pub const MAX_TERMINAL_BACKUP_RESTORE_JOBS: usize = 50;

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

    let has_completion_marker = has_known_completion_marker(&normalized_output);
    if exit_code == Some(0) && has_completion_marker {
        let state = if has_known_warning_marker(&normalized_output)
            || oracle_codes.iter().any(|code| is_known_warning_code(code))
        {
            JobState::CompletedWithWarnings
        } else {
            JobState::Success
        };
        return BackupRestoreClassification { state, diagnostic };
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

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobEvent {
    pub job_id: String,
    pub state: JobState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic: Option<OracleDiagnostic>,
}

impl std::fmt::Debug for JobEvent {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("JobEvent")
            .field("job_id", &self.job_id)
            .field("state", &self.state)
            .field(
                "diagnostic",
                &self.diagnostic.as_ref().map(|_| "[redacted]"),
            )
            .finish()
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

    pub fn active_count(&self) -> usize {
        self.active_job_count
    }
}

#[cfg(test)]
mod tests {
    use super::{
        ConnectionSnapshot, JobEvent, JobRegistry, JobRegistryError,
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
            state: JobState::Failed,
            diagnostic: Some(OracleDiagnostic::new(
                Some("ORA-00942".to_owned()),
                &message,
            )),
        };

        let json = serde_json::to_string(&event).unwrap();
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        let debug = format!("{event:?}");
        assert!(value.get("password").is_none());
        assert!(!json.contains("password"));
        assert!(!debug.contains(&message));
        assert!(!debug.contains("sensitive-oracle-message"));
        assert_eq!(value["diagnostic"]["code"], "ORA-00942");
        assert_eq!(value["diagnostic"]["message"], message);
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
