use std::{
    env,
    ffi::OsStr,
    io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use thiserror::Error;
use zeroize::Zeroizing;

use crate::infrastructure::backup_restore_command::BackupRestoreCommand;

const ORACLE_EXECUTABLES: [&str; 4] = ["exp.exe", "imp.exe", "expdp.exe", "impdp.exe"];
const MAX_INTERACTIVE_PASSWORD_BYTES: usize = 4096;
const MAX_PROMPT_LINE_BYTES: usize = 1024;
pub const MAX_OUTPUT_PREVIEW_BYTES: usize = 256 * 1024;
/// Upper bound for each on-disk redacted transcript stream. Output beyond the
/// cap is surfaced via `transcript_complete = false`, never as a runtime error.
pub(crate) const MAX_TRANSCRIPT_BYTES: usize = 10 * 1024 * 1024;
const OUTPUT_EVENT_CHANNEL_CAPACITY: usize = 16;
const TRANSCRIPT_CREATE_RETRIES: usize = 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OracleUtilityKind {
    Exp,
    Imp,
    Expdp,
    Impdp,
}

impl OracleUtilityKind {
    pub fn from_executable_name(name: &str) -> Option<Self> {
        match name {
            "exp.exe" => Some(Self::Exp),
            "imp.exe" => Some(Self::Imp),
            "expdp.exe" => Some(Self::Expdp),
            "impdp.exe" => Some(Self::Impdp),
            _ => None,
        }
    }

    pub const fn executable_name(self) -> &'static str {
        match self {
            Self::Exp => "exp.exe",
            Self::Imp => "imp.exe",
            Self::Expdp => "expdp.exe",
            Self::Impdp => "impdp.exe",
        }
    }

    pub const fn expected_prompt_banner(self) -> &'static [u8] {
        match self {
            Self::Exp | Self::Expdp => b"Export: Release",
            Self::Imp | Self::Impdp => b"Import: Release",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OracleToolAvailability {
    pub kind: OracleUtilityKind,
    pub name: &'static str,
    pub available: bool,
    pub path: Option<PathBuf>,
}

pub fn discover_oracle_tools() -> [OracleToolAvailability; 4] {
    let directories = env::var_os("PATH")
        .map(|path| env::split_paths(&path).collect::<Vec<_>>())
        .unwrap_or_default();
    discover_oracle_tools_from_paths(directories)
}

fn discover_oracle_tools_from_paths(
    paths: impl IntoIterator<Item = PathBuf>,
) -> [OracleToolAvailability; 4] {
    let directories = paths
        .into_iter()
        .filter(|directory| !directory.as_os_str().is_empty() && directory.is_absolute())
        .collect::<Vec<_>>();

    ORACLE_EXECUTABLES.map(|name| {
        let executable_path = find_executable(name, &directories);
        let kind = OracleUtilityKind::from_executable_name(name)
            .expect("ORACLE_EXECUTABLES must map to OracleUtilityKind");
        OracleToolAvailability {
            kind,
            name,
            available: executable_path.is_some(),
            path: executable_path,
        }
    })
}

fn find_executable(name: &'static str, directories: &[PathBuf]) -> Option<PathBuf> {
    directories.iter().find_map(|directory| {
        let candidate = directory.join(name);
        if !candidate.is_file() {
            return None;
        }

        candidate
            .canonicalize()
            .ok()
            .filter(|path| path.is_absolute() && path.is_file())
    })
}

fn expected_prompt_banner(kind: OracleUtilityKind) -> &'static [u8] {
    kind.expected_prompt_banner()
}

/// Password wrapper intentionally has no `Debug`, `Serialize`, or `Clone` implementation.
pub struct BackupRestoreProcessPassword(Zeroizing<String>);

impl BackupRestoreProcessPassword {
    pub fn new(password: String) -> Self {
        Self(Zeroizing::new(password))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BackupRestoreProcessConfig {
    pub execution_timeout: Duration,
    pub password_prompt_timeout: Duration,
}

/// Runner input carries only the typed command produced by the request builder.
/// The request and its backend-selected transcript directory are Rust-only; it intentionally
/// does not implement `Debug` or `Serialize`.
pub struct BackupRestoreProcessRequest {
    command: BackupRestoreCommand,
    password: BackupRestoreProcessPassword,
    /// Connection username (not secret). Data Pump utilities ask `Username:` before
    /// `Password:` (UDE/UDI-00002 flow), so the runner must answer that prompt too.
    username: String,
    config: BackupRestoreProcessConfig,
    tool_availability: OracleToolAvailability,
    /// Backend-owned local directory (Task6 supplies `app_log_dir`); never accept this from React.
    transcript_directory: PathBuf,
}

impl BackupRestoreProcessRequest {
    pub fn new(
        command: BackupRestoreCommand,
        password: BackupRestoreProcessPassword,
        username: String,
        config: BackupRestoreProcessConfig,
        tool_availability: &OracleToolAvailability,
        transcript_directory: &Path,
    ) -> Self {
        Self {
            command,
            password,
            username,
            config,
            tool_availability: tool_availability.clone(),
            transcript_directory: transcript_directory.to_path_buf(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum ProcessStartState {
    #[default]
    Pending,
    Running,
    CancelRequested,
}

/// Thread-safe start/cancel linearization control for the local client process.
pub struct BackupRestoreProcessControl {
    state: Mutex<ProcessStartState>,
}

impl BackupRestoreProcessControl {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(ProcessStartState::Pending),
        }
    }

    pub fn request_cancel(&self) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *state = ProcessStartState::CancelRequested;
    }

    pub fn is_cancel_requested(&self) -> bool {
        *self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            == ProcessStartState::CancelRequested
    }

    fn resume_if_not_cancelled(&self, resume: impl FnOnce() -> io::Result<()>) -> io::Result<bool> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if *state == ProcessStartState::CancelRequested {
            return Ok(false);
        }
        if *state != ProcessStartState::Pending {
            return Err(io::Error::other(
                "process start control was already consumed",
            ));
        }

        // Hold the same lock as request_cancel across ResumeThread: either cancellation
        // wins and the suspended child never executes, or resume wins and cancellation
        // observes Running and terminates the local Job Object on the next poll.
        resume()?;
        *state = ProcessStartState::Running;
        Ok(true)
    }
}

impl Default for BackupRestoreProcessControl {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRestoreProcessStream {
    Stdout,
    Stderr,
}

pub struct BackupRestoreProcessEvent {
    pub timestamp_unix_ms: u64,
    pub kind: BackupRestoreProcessEventKind,
}

pub enum BackupRestoreProcessEventKind {
    Started {
        process_id: u32,
    },
    Output {
        stream: BackupRestoreProcessStream,
        bytes: Vec<u8>,
    },
    PasswordPromptDetected,
    PasswordSent,
    LocalStopRequested {
        reason: BackupRestoreProcessStopReason,
    },
    ProcessExited {
        exit_code: Option<i32>,
    },
    RuntimeFailure {
        error: BackupRestoreProcessRuntimeError,
    },
}

pub type BackupRestoreProcessEventHandler =
    Arc<dyn Fn(BackupRestoreProcessEvent) + Send + Sync + 'static>;

pub struct BackupRestoreProcessOutput {
    /// Tail preview, bounded by `MAX_OUTPUT_PREVIEW_BYTES`; the transcript holds the full stream.
    pub stdout: Vec<u8>,
    pub stdout_truncated: bool,
    /// Tail preview, bounded by `MAX_OUTPUT_PREVIEW_BYTES`; the transcript holds the full stream.
    pub stderr: Vec<u8>,
    pub stderr_truncated: bool,
    /// Full redacted transcript for this process stream, retained for the recent-job registry.
    pub stdout_transcript_path: PathBuf,
    pub stderr_transcript_path: PathBuf,
    pub stdout_transcript_complete: bool,
    pub stderr_transcript_complete: bool,
}

/// Local client-runner stop reasons are not Oracle server-side job states.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRestoreProcessStopReason {
    CallerRequestedLocalStop,
    ExecutionTimeout,
    PasswordPromptTimeout,
    RunnerFailure,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BackupRestoreLocalTerminationEvidence {
    /// True only when the child process was assigned to the runner-owned Job Object.
    pub job_object_assigned: bool,
    pub terminate_job_object_attempted: bool,
    /// True when Windows accepted `TerminateJobObject`; it is not server-side job confirmation.
    pub terminate_job_object_succeeded: bool,
    /// True only after closing the kill-on-close Job Object handle succeeds.
    pub job_handle_closed_with_kill_on_close: bool,
    pub client_process_reaped: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackupRestoreProcessRuntimeError {
    PasswordPipeWriteFailed(io::ErrorKind),
    PasswordWriterPanicked,
    OutputReadFailed {
        stream: BackupRestoreProcessStream,
        kind: io::ErrorKind,
    },
    ProcessWaitFailed(io::ErrorKind),
    JobTerminationFailed(io::ErrorKind),
    JobHandleCloseFailed(io::ErrorKind),
    TranscriptWriteFailed {
        stream: BackupRestoreProcessStream,
        kind: io::ErrorKind,
    },
    OutputReaderPanicked,
}

pub struct BackupRestoreProcessResult {
    pub output: BackupRestoreProcessOutput,
    pub exit_code: Option<i32>,
    pub password_sent: bool,
    pub stop_reason: Option<BackupRestoreProcessStopReason>,
    pub runtime_error: Option<BackupRestoreProcessRuntimeError>,
    pub local_termination: BackupRestoreLocalTerminationEvidence,
    /// True if any bounded output event was dropped because the event consumer was slow.
    pub output_events_dropped: bool,
}

#[derive(Debug, Error)]
pub enum BackupRestoreProcessError {
    #[error("backup/restore utility path must be absolute")]
    UtilityPathNotAbsolute,
    #[error("backup/restore password is invalid for an interactive prompt")]
    InvalidPassword,
    #[error("backup/restore username is invalid for an interactive prompt")]
    InvalidUsername,
    #[error("backup/restore command invocation contains the supplied password")]
    PasswordIncludedInArguments,
    #[error("backup/restore process timeouts must be greater than zero")]
    InvalidTimeout,
    #[error("transcript directory must be an existing absolute backend directory")]
    InvalidTranscriptDirectory,
    #[error("could not create redacted process transcript")]
    CreateTranscript(#[source] io::Error),
    #[error("the command executable does not match an available Oracle utility")]
    ToolAvailabilityMismatch,
    #[error("backup/restore process was cancelled before it started")]
    CancelledBeforeStart,
    #[error("could not create the local Windows process job")]
    CreateProcessJob(#[source] io::Error),
    #[error("could not configure the local Windows process job")]
    ConfigureProcessJob(#[source] io::Error),
    #[error("could not start the backup/restore utility")]
    Spawn(#[source] io::Error),
    #[error("could not assign the utility to the local Windows process job")]
    AssignProcessToJob(#[source] io::Error),
    #[error("could not resume the suspended backup/restore utility")]
    ResumeProcess(#[source] io::Error),
    #[error("the backup/restore process runner is supported only on Windows")]
    UnsupportedPlatform,
}

pub struct BackupRestoreProcessRunner;

impl BackupRestoreProcessRunner {
    pub fn run(
        request: BackupRestoreProcessRequest,
        start_control: Arc<BackupRestoreProcessControl>,
        event_handler: BackupRestoreProcessEventHandler,
    ) -> Result<BackupRestoreProcessResult, BackupRestoreProcessError> {
        validate_process_request(&request)?;
        if start_control.is_cancel_requested() {
            return Err(BackupRestoreProcessError::CancelledBeforeStart);
        }

        #[cfg(windows)]
        {
            windows_runner::run(request, start_control, event_handler)
        }

        #[cfg(not(windows))]
        {
            let _ = (request, start_control, event_handler);
            Err(BackupRestoreProcessError::UnsupportedPlatform)
        }
    }
}

fn validate_process_request(
    request: &BackupRestoreProcessRequest,
) -> Result<(), BackupRestoreProcessError> {
    let _ = expected_prompt_banner(request.tool_availability.kind);
    if request.tool_availability.name != request.tool_availability.kind.executable_name()
        || !request.tool_availability.available
        || request.tool_availability.path.as_deref() != Some(request.command.executable.as_path())
    {
        return Err(BackupRestoreProcessError::ToolAvailabilityMismatch);
    }

    let password = request.password.0.as_str();
    if password.is_empty()
        || password.len() > MAX_INTERACTIVE_PASSWORD_BYTES
        || password
            .chars()
            .any(|character| matches!(character, '\0' | '\r' | '\n'))
    {
        return Err(BackupRestoreProcessError::InvalidPassword);
    }

    if request.username.is_empty()
        || request.username.len() > 128
        || request
            .username
            .chars()
            .any(|character| matches!(character, '\0' | '\r' | '\n'))
    {
        return Err(BackupRestoreProcessError::InvalidUsername);
    }

    if !request.command.executable.is_absolute() {
        return Err(BackupRestoreProcessError::UtilityPathNotAbsolute);
    }

    // Defense in depth: the typed builder never receives the password, but a
    // hand-built command must not leak it through the process command line
    // (visible to other local processes). Only credential-shaped embeddings
    // count — a password that merely coincides with a substring of a legit
    // argument (username, schema, path, YES/NO flag) is not a leak.
    if request
        .command
        .arguments
        .iter()
        .any(|argument| argument_contains_password_credential(argument, password.as_bytes()))
    {
        return Err(BackupRestoreProcessError::PasswordIncludedInArguments);
    }

    if request.config.execution_timeout.is_zero()
        || request.config.password_prompt_timeout.is_zero()
    {
        return Err(BackupRestoreProcessError::InvalidTimeout);
    }

    if !request.transcript_directory.is_absolute() || !request.transcript_directory.is_dir() {
        return Err(BackupRestoreProcessError::InvalidTranscriptDirectory);
    }

    Ok(())
}

/// True when `argument` embeds the password as a credential (whole argument,
/// `user/password@host` connect-string segment, or `PASSWORD=`/`PWD=` value),
/// as opposed to a coincidental substring of a legitimate typed argument.
fn argument_contains_password_credential(argument: &OsStr, password: &[u8]) -> bool {
    let argument = argument.as_encoded_bytes();
    if argument == password {
        return true;
    }

    let mut slash_password = Vec::with_capacity(password.len() + 1);
    slash_password.push(b'/');
    slash_password.extend_from_slice(password);
    let mut slash_password_at = slash_password.clone();
    slash_password_at.push(b'@');
    if bytes_contain(argument, &slash_password_at) {
        return true;
    }

    let Some(equal_index) = argument.iter().position(|byte| *byte == b'=') else {
        return false;
    };
    let (key, value) = (&argument[..equal_index], &argument[equal_index + 1..]);
    if (key.eq_ignore_ascii_case(b"PASSWORD") || key.eq_ignore_ascii_case(b"PWD"))
        && value == password
    {
        return true;
    }

    // `USERID=user/password` without `@host`: the credential segment is what
    // follows the last `/` before the first `@` (if any).
    if key.eq_ignore_ascii_case(b"USERID") {
        let head = match value.iter().position(|byte| *byte == b'@') {
            Some(at_index) => &value[..at_index],
            None => value,
        };
        if let Some(slash_index) = head.iter().rposition(|byte| *byte == b'/') {
            return &head[slash_index + 1..] == password;
        }
    }

    false
}

fn bytes_contain(haystack: &[u8], needle: &[u8]) -> bool {
    !needle.is_empty()
        && haystack.len() >= needle.len()
        && haystack
            .windows(needle.len())
            .any(|window| window == needle)
}

#[cfg(windows)]
mod windows_runner {
    use std::{
        collections::VecDeque,
        fs::{self, File, OpenOptions},
        io::{self, BufWriter, Read, Write},
        mem::size_of,
        os::windows::{io::AsRawHandle, process::CommandExt},
        panic::{AssertUnwindSafe, catch_unwind},
        path::{Path, PathBuf},
        process::{ChildStdin, Command, ExitStatus, Stdio},
        ptr,
        sync::{
            Arc,
            atomic::{AtomicBool, AtomicU64, Ordering},
            mpsc::{self, Receiver, Sender, SyncSender},
        },
        thread::{self, JoinHandle},
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };

    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First,
                Thread32Next,
            },
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
                SetInformationJobObject, TerminateJobObject,
            },
            Threading::{
                CREATE_NO_WINDOW, CREATE_SUSPENDED, OpenThread, ResumeThread, THREAD_SUSPEND_RESUME,
            },
        },
    };
    use zeroize::{Zeroize, Zeroizing};

    use super::{
        BackupRestoreLocalTerminationEvidence, BackupRestoreProcessControl,
        BackupRestoreProcessError, BackupRestoreProcessEvent, BackupRestoreProcessEventHandler,
        BackupRestoreProcessEventKind, BackupRestoreProcessOutput, BackupRestoreProcessRequest,
        BackupRestoreProcessResult, BackupRestoreProcessRuntimeError,
        BackupRestoreProcessStopReason, BackupRestoreProcessStream,
    };

    const READ_BUFFER_SIZE: usize = 8192;
    const POLL_INTERVAL: Duration = Duration::from_millis(20);
    const EVENT_DISPATCHER_GRACE: Duration = Duration::from_millis(50);
    const NO_NEWLINE_PROMPT_QUIET_PERIOD: Duration = Duration::from_millis(200);

    enum ReaderMessage {
        UsernamePromptDetected,
        PasswordPromptDetected,
        PasswordPromptCandidate {
            token: u64,
            observed_at: Instant,
        },
        PasswordPromptCandidateInvalidated {
            token: u64,
        },
        ReadFailed(BackupRestoreProcessStream, io::ErrorKind),
        TranscriptWriteFailed {
            stream: BackupRestoreProcessStream,
            kind: io::ErrorKind,
        },
        Finished(ReaderFinished),
    }

    #[derive(Clone, Copy)]
    struct PendingPromptCandidate {
        token: u64,
        observed_at: Instant,
    }

    struct ReaderFinished {
        stream: BackupRestoreProcessStream,
        preview: Vec<u8>,
        truncated: bool,
        transcript_complete: bool,
    }

    struct TranscriptFile {
        path: PathBuf,
        writer: BufWriter<File>,
    }

    /// Per-run redacted transcripts; returned paths are associated with the job record.
    /// Retention/cleanup of the 50 newest jobs belongs to the Task7 job registry.
    struct TranscriptFiles {
        stdout: TranscriptFile,
        stderr: TranscriptFile,
    }

    impl TranscriptFiles {
        fn create(directory: &Path, process_id: u32) -> Result<Self, BackupRestoreProcessError> {
            let directory =
                fs::canonicalize(directory).map_err(BackupRestoreProcessError::CreateTranscript)?;
            if !directory.is_dir() {
                return Err(BackupRestoreProcessError::InvalidTranscriptDirectory);
            }

            static NEXT_TRANSCRIPT_ID: AtomicU64 = AtomicU64::new(0);
            for _ in 0..super::TRANSCRIPT_CREATE_RETRIES {
                let timestamp = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis();
                let sequence = NEXT_TRANSCRIPT_ID.fetch_add(1, Ordering::Relaxed);
                let stem = format!("backup-restore-{process_id}-{timestamp}-{sequence}");
                let stdout_path = directory.join(format!("{stem}.stdout.transcript"));
                let stderr_path = directory.join(format!("{stem}.stderr.transcript"));
                let stdout_file = match create_new_transcript(&stdout_path) {
                    Ok(file) => file,
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(error) => {
                        return Err(BackupRestoreProcessError::CreateTranscript(error));
                    }
                };
                let stderr_file = match create_new_transcript(&stderr_path) {
                    Ok(file) => file,
                    Err(error) => {
                        drop(stdout_file);
                        let _ = fs::remove_file(&stdout_path);
                        if error.kind() == io::ErrorKind::AlreadyExists {
                            continue;
                        }
                        return Err(BackupRestoreProcessError::CreateTranscript(error));
                    }
                };

                return Ok(Self {
                    stdout: TranscriptFile {
                        path: stdout_path,
                        writer: BufWriter::new(stdout_file),
                    },
                    stderr: TranscriptFile {
                        path: stderr_path,
                        writer: BufWriter::new(stderr_file),
                    },
                });
            }

            Err(BackupRestoreProcessError::CreateTranscript(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "could not allocate unique transcript filenames",
            )))
        }

        fn discard(self) {
            let stdout_path = self.stdout.path.clone();
            let stderr_path = self.stderr.path.clone();
            drop(self);
            let _ = fs::remove_file(stdout_path);
            let _ = fs::remove_file(stderr_path);
        }
    }

    fn create_new_transcript(path: &Path) -> io::Result<File> {
        OpenOptions::new().write(true).create_new(true).open(path)
    }

    struct OutputPreview {
        tail: VecDeque<u8>,
        truncated: bool,
    }

    impl OutputPreview {
        fn new() -> Self {
            Self {
                tail: VecDeque::with_capacity(super::MAX_OUTPUT_PREVIEW_BYTES),
                truncated: false,
            }
        }

        fn push(&mut self, bytes: &[u8]) {
            if bytes.len() > super::MAX_OUTPUT_PREVIEW_BYTES {
                self.tail.clear();
                self.tail.extend(
                    bytes[bytes.len() - super::MAX_OUTPUT_PREVIEW_BYTES..]
                        .iter()
                        .copied(),
                );
                self.truncated = true;
                return;
            }

            let excess = self
                .tail
                .len()
                .saturating_add(bytes.len())
                .saturating_sub(super::MAX_OUTPUT_PREVIEW_BYTES);
            if excess > 0 {
                self.tail.drain(..excess);
                self.truncated = true;
            }
            self.tail.extend(bytes.iter().copied());
        }

        fn into_parts(self) -> (Vec<u8>, bool) {
            (self.tail.into_iter().collect(), self.truncated)
        }
    }

    fn emit_event(
        event_sender: &SyncSender<BackupRestoreProcessEvent>,
        events_lost: &AtomicBool,
        kind: BackupRestoreProcessEventKind,
    ) {
        let timestamp_unix_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .try_into()
            .unwrap_or(u64::MAX);
        let event = BackupRestoreProcessEvent {
            timestamp_unix_ms,
            kind,
        };
        let is_output_event = matches!(&event.kind, BackupRestoreProcessEventKind::Output { .. });
        if event_sender.try_send(event).is_err() && is_output_event {
            events_lost.store(true, Ordering::SeqCst);
        }
    }

    fn dispatch_events(
        receiver: Receiver<BackupRestoreProcessEvent>,
        handler: BackupRestoreProcessEventHandler,
        events_lost: Arc<AtomicBool>,
        finished: Sender<()>,
    ) -> JoinHandle<()> {
        thread::spawn(move || {
            while let Ok(event) = receiver.recv() {
                let mut output_lost =
                    matches!(&event.kind, BackupRestoreProcessEventKind::Output { .. });
                if catch_unwind(AssertUnwindSafe(|| handler(event))).is_err() {
                    while let Ok(pending) = receiver.try_recv() {
                        output_lost |=
                            matches!(pending.kind, BackupRestoreProcessEventKind::Output { .. });
                    }
                    if output_lost {
                        events_lost.store(true, Ordering::SeqCst);
                    }
                    break;
                }
            }
            let _ = finished.send(());
        })
    }

    struct OwnedWindowsHandle(HANDLE);

    impl Drop for OwnedWindowsHandle {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                // SAFETY: This wrapper owns the handle and no other code closes it.
                let _ = unsafe { CloseHandle(self.0) };
                self.0 = ptr::null_mut();
            }
        }
    }

    impl OwnedWindowsHandle {
        fn close(&mut self) -> io::Result<()> {
            if self.0.is_null() || self.0 == INVALID_HANDLE_VALUE {
                return Ok(());
            }

            // SAFETY: This wrapper owns the live handle and does not use it after a successful close.
            if unsafe { CloseHandle(self.0) } == 0 {
                return Err(io::Error::last_os_error());
            }
            self.0 = ptr::null_mut();
            Ok(())
        }
    }

    struct WindowsProcessJob {
        handle: OwnedWindowsHandle,
    }

    impl WindowsProcessJob {
        fn create() -> Result<Self, BackupRestoreProcessError> {
            // SAFETY: Null security attributes and a null name request a new unnamed Job Object.
            let handle = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
            if handle.is_null() {
                return Err(BackupRestoreProcessError::CreateProcessJob(
                    io::Error::last_os_error(),
                ));
            }

            let job = Self {
                handle: OwnedWindowsHandle(handle),
            };
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            // SAFETY: `limits` is a valid initialized structure and remains alive for this call;
            // its pointer and size match the documented JobObjectExtendedLimitInformation ABI.
            let configured = unsafe {
                SetInformationJobObject(
                    job.handle.0,
                    JobObjectExtendedLimitInformation,
                    (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
            };
            if configured == 0 {
                return Err(BackupRestoreProcessError::ConfigureProcessJob(
                    io::Error::last_os_error(),
                ));
            }

            Ok(job)
        }

        fn assign_process(&self, process_handle: HANDLE) -> io::Result<()> {
            // SAFETY: Both handles are live and owned elsewhere for the duration of this call:
            // `self.handle.0` by this Job Object and `process_handle` by the spawned Child.
            let assigned = unsafe { AssignProcessToJobObject(self.handle.0, process_handle) };
            if assigned == 0 {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        }

        fn terminate(&self) -> io::Result<()> {
            // SAFETY: `self.handle` is a live Job Object owned by this value.
            let terminated = unsafe { TerminateJobObject(self.handle.0, 1) };
            if terminated == 0 {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        }

        fn close(&mut self) -> io::Result<()> {
            self.handle.close()
        }
    }

    /// Minimum matching secret-prefix length worth masking; see `redact`.
    const MIN_REDACTED_PREFIX_LEN: usize = 4;

    struct StreamingRedactor {
        secret: Arc<Zeroizing<String>>,
        pending: Zeroizing<Vec<u8>>,
    }

    impl StreamingRedactor {
        fn new(secret: Arc<Zeroizing<String>>) -> Self {
            Self {
                secret,
                pending: Zeroizing::new(Vec::new()),
            }
        }

        fn redact(&mut self, bytes: &[u8], flush: bool) -> Vec<u8> {
            let secret = self.secret.as_bytes();
            let mut combined = Zeroizing::new(Vec::with_capacity(self.pending.len() + bytes.len()));
            combined.extend_from_slice(&self.pending);
            self.pending.zeroize();
            self.pending.clear();
            combined.extend_from_slice(bytes);

            let mut safe = Vec::with_capacity(combined.len());
            let mut index = 0;
            while index < combined.len() {
                let remaining = &combined[index..];
                if remaining.starts_with(secret) {
                    safe.extend_from_slice(b"[REDACTED]");
                    index += secret.len();
                    continue;
                }

                let comparable_len = remaining.len().min(secret.len());
                let mut matched_prefix_len = 0;
                while matched_prefix_len < comparable_len
                    && remaining[matched_prefix_len] == secret[matched_prefix_len]
                {
                    matched_prefix_len += 1;
                }

                if matched_prefix_len > 0 {
                    if matched_prefix_len == remaining.len()
                        && matched_prefix_len < secret.len()
                        && !flush
                    {
                        // Tail may still grow into a full secret (or a long
                        // prefix) with the next read; hold it as pending.
                        self.pending.extend_from_slice(remaining);
                        break;
                    }

                    // Mask only meaningful secret prefixes. A real echo of
                    // the password shares a long prefix (or the whole secret,
                    // handled above), while a 1-3 char coincidence is almost
                    // always unrelated output (e.g. the "M" in EMPRESAS when
                    // the password starts with "M") and must not be mangled.
                    if matched_prefix_len >= MIN_REDACTED_PREFIX_LEN {
                        safe.extend_from_slice(b"[REDACTED]");
                        index += matched_prefix_len;
                    } else {
                        safe.push(combined[index]);
                        index += 1;
                    }
                } else {
                    safe.push(combined[index]);
                    index += 1;
                }
            }
            safe
        }
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum CredentialPromptState {
        SearchingBanner,
        AwaitingPromptLine,
        AwaitingUsernameLine,
        Candidate(u64),
        CandidateAfterCarriageReturn(u64),
        // Password was already confirmed/sent; only watching for an
        // authentication-failure `Username:` re-prompt.
        PostPassword,
        Closed,
    }

    #[derive(Clone, Copy)]
    enum PromptObservation {
        None,
        Candidate(u64),
        CandidateInvalidated(u64),
        Confirmed,
        UsernameDetected,
    }

    struct CredentialPromptDetector {
        expected_banner: &'static [u8],
        is_data_pump: bool,
        // Shared across the stdout/stderr readers: real utilities print the
        // banner (and `Username:`) to stderr and `Password: ` to stdout, so
        // neither stream alone contains the full prompt sequence.
        banner_seen: Arc<AtomicBool>,
        password_prompt_early: Arc<AtomicBool>,
        username_prompt_early: Arc<AtomicBool>,
        username_answered: Arc<AtomicBool>,
        password_confirmed: Arc<AtomicBool>,
        state: CredentialPromptState,
        line: Zeroizing<Vec<u8>>,
        line_overflow: bool,
    }

    impl CredentialPromptDetector {
        fn new(
            expected_banner: &'static [u8],
            is_data_pump: bool,
            banner_seen: Arc<AtomicBool>,
            password_prompt_early: Arc<AtomicBool>,
            username_prompt_early: Arc<AtomicBool>,
            username_answered: Arc<AtomicBool>,
            password_confirmed: Arc<AtomicBool>,
        ) -> Self {
            Self {
                expected_banner,
                is_data_pump,
                banner_seen,
                password_prompt_early,
                username_prompt_early,
                username_answered,
                password_confirmed,
                state: CredentialPromptState::SearchingBanner,
                line: Zeroizing::new(Vec::new()),
                line_overflow: false,
            }
        }

        fn awaiting_after_banner(&self) -> CredentialPromptState {
            if self.is_data_pump {
                CredentialPromptState::AwaitingUsernameLine
            } else {
                CredentialPromptState::AwaitingPromptLine
            }
        }

        fn feed(&mut self, bytes: &[u8]) -> PromptObservation {
            if self.state == CredentialPromptState::SearchingBanner
                && self.banner_seen.load(Ordering::Acquire)
            {
                // The stdout detector may first see output after the stderr
                // detector already answered `Username:`; then the next
                // expected prompt here is the password, not the username.
                self.state = if self.is_data_pump && self.username_answered.load(Ordering::Acquire)
                {
                    CredentialPromptState::AwaitingPromptLine
                } else {
                    self.awaiting_after_banner()
                };
            }
            if self.state == CredentialPromptState::AwaitingUsernameLine
                && self.username_answered.load(Ordering::Acquire)
            {
                self.state = CredentialPromptState::AwaitingPromptLine;
            }
            if self.password_confirmed.load(Ordering::Acquire)
                && matches!(
                    self.state,
                    CredentialPromptState::AwaitingPromptLine
                        | CredentialPromptState::AwaitingUsernameLine
                        | CredentialPromptState::SearchingBanner
                )
            {
                self.state = CredentialPromptState::PostPassword;
            }

            for byte in bytes {
                match self.state {
                    CredentialPromptState::Candidate(token) => {
                        if *byte == b'\n' {
                            self.state = CredentialPromptState::PostPassword;
                            self.line.zeroize();
                            self.line.clear();
                            return PromptObservation::Confirmed;
                        }
                        if *byte == b'\r' {
                            self.state = CredentialPromptState::CandidateAfterCarriageReturn(token);
                        } else {
                            self.state = CredentialPromptState::PostPassword;
                            self.line.zeroize();
                            self.line.clear();
                            return PromptObservation::CandidateInvalidated(token);
                        }
                        continue;
                    }
                    CredentialPromptState::CandidateAfterCarriageReturn(token) => {
                        self.state = CredentialPromptState::PostPassword;
                        self.line.zeroize();
                        self.line.clear();
                        return if *byte == b'\n' {
                            PromptObservation::Confirmed
                        } else {
                            PromptObservation::CandidateInvalidated(token)
                        };
                    }
                    CredentialPromptState::Closed => return PromptObservation::None,
                    CredentialPromptState::SearchingBanner
                    | CredentialPromptState::AwaitingPromptLine
                    | CredentialPromptState::AwaitingUsernameLine
                    | CredentialPromptState::PostPassword => {}
                }

                if *byte == b'\n' {
                    if self.line.last() == Some(&b'\r') {
                        self.line.pop();
                    }
                    let observation = self.process_line();
                    self.line.zeroize();
                    self.line.clear();
                    self.line_overflow = false;
                    if !matches!(observation, PromptObservation::None) {
                        return observation;
                    }
                } else if !self.line_overflow {
                    if self.line.len() == super::MAX_PROMPT_LINE_BYTES {
                        self.line_overflow = true;
                        if matches!(
                            self.state,
                            CredentialPromptState::AwaitingPromptLine
                                | CredentialPromptState::AwaitingUsernameLine
                        ) {
                            self.state = CredentialPromptState::Closed;
                        }
                    } else {
                        self.line.push(*byte);
                    }
                }
            }

            if self.state == CredentialPromptState::AwaitingUsernameLine
                && self.username_prompt_early.swap(false, Ordering::AcqRel)
            {
                self.state = CredentialPromptState::AwaitingPromptLine;
                self.line.zeroize();
                self.line.clear();
                return PromptObservation::UsernameDetected;
            }

            if self.state == CredentialPromptState::AwaitingPromptLine
                && self.password_prompt_early.swap(false, Ordering::AcqRel)
            {
                self.state = CredentialPromptState::PostPassword;
                self.line.zeroize();
                self.line.clear();
                return PromptObservation::Confirmed;
            }

            if self.state == CredentialPromptState::SearchingBanner {
                if matches_exact_password_prompt(&self.line) {
                    self.password_prompt_early.store(true, Ordering::Release);
                    self.line.zeroize();
                    self.line.clear();
                } else if self.is_data_pump && matches_exact_username_prompt(&self.line) {
                    self.username_prompt_early.store(true, Ordering::Release);
                    self.line.zeroize();
                    self.line.clear();
                }
                return PromptObservation::None;
            }

            if self.state == CredentialPromptState::PostPassword
                && matches_exact_username_prompt(&self.line)
            {
                self.line.zeroize();
                self.line.clear();
                return PromptObservation::UsernameDetected;
            }

            if self.state == CredentialPromptState::AwaitingUsernameLine
                && matches_exact_username_prompt(&self.line)
            {
                // Real Data Pump prompts `Username: ` with no newline before
                // `Password: `. The username is not secret, so transition
                // immediately instead of using the password candidate machinery.
                self.state = CredentialPromptState::AwaitingPromptLine;
                self.line.zeroize();
                self.line.clear();
                return PromptObservation::UsernameDetected;
            }

            if self.state == CredentialPromptState::AwaitingPromptLine
                && matches_exact_password_prompt(&self.line)
            {
                static NEXT_CANDIDATE_TOKEN: AtomicU64 = AtomicU64::new(1);
                let token = NEXT_CANDIDATE_TOKEN.fetch_add(1, Ordering::Relaxed);
                self.state = CredentialPromptState::Candidate(token);
                return PromptObservation::Candidate(token);
            }

            PromptObservation::None
        }

        fn process_line(&mut self) -> PromptObservation {
            if self.line_overflow || self.state == CredentialPromptState::Closed {
                return PromptObservation::None;
            }

            match self.state {
                CredentialPromptState::SearchingBanner => {
                    if line_starts_with_release_banner(&self.line, self.expected_banner) {
                        self.banner_seen.store(true, Ordering::Release);
                        self.state = self.awaiting_after_banner();
                    } else if matches_exact_password_prompt(&self.line) {
                        self.password_prompt_early.store(true, Ordering::Release);
                    } else if self.is_data_pump && matches_exact_username_prompt(&self.line) {
                        self.username_prompt_early.store(true, Ordering::Release);
                    }
                }
                CredentialPromptState::AwaitingPromptLine => {
                    if matches_exact_password_prompt(&self.line) {
                        self.state = CredentialPromptState::PostPassword;
                        return PromptObservation::Confirmed;
                    }
                    if !is_banner_follow_line(&self.line) {
                        // Only the known banner-follow lines (`Version`,
                        // `Copyright`, blank) may precede the prompt; any
                        // other line closes the authentication context.
                        self.state = CredentialPromptState::Closed;
                    }
                }
                CredentialPromptState::AwaitingUsernameLine => {
                    if matches_exact_username_prompt(&self.line) {
                        self.state = CredentialPromptState::AwaitingPromptLine;
                        return PromptObservation::UsernameDetected;
                    }
                    if !is_banner_follow_line(&self.line)
                        && !is_datapump_pre_username_line(&self.line)
                    {
                        self.state = CredentialPromptState::Closed;
                    }
                }
                CredentialPromptState::PostPassword => {
                    if matches_exact_username_prompt(&self.line) {
                        return PromptObservation::UsernameDetected;
                    }
                }
                CredentialPromptState::Candidate(_)
                | CredentialPromptState::CandidateAfterCarriageReturn(_) => {}
                CredentialPromptState::Closed => {}
            }

            PromptObservation::None
        }
    }

    fn line_starts_with_release_banner(line: &[u8], expected_banner: &[u8]) -> bool {
        line.strip_prefix(expected_banner)
            .is_some_and(|suffix| suffix.is_empty() || suffix.first() == Some(&b' '))
    }

    fn matches_exact_password_prompt(line: &[u8]) -> bool {
        // Explicitly supported prompt variants only; do not match substrings.
        // Real utilities emit `Password: ` (trailing space, no newline) on a pipe.
        matches!(
            line,
            b"Password:" | b"Password: " | b"Enter password:" | b"Enter password: "
        )
    }

    fn matches_exact_username_prompt(line: &[u8]) -> bool {
        matches!(line, b"Username:" | b"Username: ")
    }

    fn is_banner_follow_line(line: &[u8]) -> bool {
        line.is_empty() || line.starts_with(b"Version ") || line.starts_with(b"Copyright ")
    }

    fn is_datapump_pre_username_line(line: &[u8]) -> bool {
        // Data Pump 19c answers the empty-password attempt first, then asks
        // `Username: `: `UDE-00002:` (expdp) / `UDI-00002:` (impdp).
        line.starts_with(b"UDE-00002:") || line.starts_with(b"UDI-00002:")
    }

    pub(super) fn run(
        request: BackupRestoreProcessRequest,
        start_control: Arc<BackupRestoreProcessControl>,
        event_handler: BackupRestoreProcessEventHandler,
    ) -> Result<BackupRestoreProcessResult, BackupRestoreProcessError> {
        let mut job = WindowsProcessJob::create()?;
        let mut command = Command::new(&request.command.executable);
        command
            .args(&request.command.arguments)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            // Assign the child to its Job Object before any utility code can run and
            // create a descendant outside the runner's cancellation tree.
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);

        let mut child = command.spawn().map_err(BackupRestoreProcessError::Spawn)?;
        if let Err(error) = job.assign_process(child.as_raw_handle() as HANDLE) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(BackupRestoreProcessError::AssignProcessToJob(error));
        }

        let process_id = child.id();
        let expected_banner = super::expected_prompt_banner(request.tool_availability.kind);
        let transcripts = match TranscriptFiles::create(&request.transcript_directory, process_id) {
            Ok(transcripts) => transcripts,
            Err(error) => {
                let _ = job.terminate();
                drop(job);
                let _ = child.wait();
                return Err(error);
            }
        };
        match start_control.resume_if_not_cancelled(|| resume_primary_thread(process_id)) {
            Ok(true) => {}
            Ok(false) => {
                let _ = job.terminate();
                drop(job);
                let _ = child.wait();
                transcripts.discard();
                return Err(BackupRestoreProcessError::CancelledBeforeStart);
            }
            Err(error) => {
                let _ = job.terminate();
                drop(job);
                let _ = child.wait();
                transcripts.discard();
                return Err(BackupRestoreProcessError::ResumeProcess(error));
            }
        }

        let stdout_transcript_path = transcripts.stdout.path.clone();
        let stderr_transcript_path = transcripts.stderr.path.clone();
        let TranscriptFiles {
            stdout:
                TranscriptFile {
                    writer: stdout_transcript,
                    ..
                },
            stderr:
                TranscriptFile {
                    writer: stderr_transcript,
                    ..
                },
        } = transcripts;
        let mut stdin = child.stdin.take();
        let stdout = child.stdout.take().expect("stdout is configured as a pipe");
        let stderr = child.stderr.take().expect("stderr is configured as a pipe");
        let secret = Arc::new(request.password.0);
        let mut password_writer = None;
        let prompt_seen = Arc::new(AtomicBool::new(false));
        let username_prompt_seen = Arc::new(AtomicBool::new(false));
        let banner_seen = Arc::new(AtomicBool::new(false));
        let password_prompt_early = Arc::new(AtomicBool::new(false));
        let username_prompt_early = Arc::new(AtomicBool::new(false));
        let is_data_pump = matches!(
            request.tool_availability.kind,
            super::OracleUtilityKind::Expdp | super::OracleUtilityKind::Impdp
        );
        let (control_sender, control_receiver) = mpsc::channel();
        let (event_sender, event_receiver) =
            mpsc::sync_channel(super::OUTPUT_EVENT_CHANNEL_CAPACITY);
        let events_lost = Arc::new(AtomicBool::new(false));
        let (dispatcher_finished_sender, dispatcher_finished_receiver) = mpsc::channel();
        let event_dispatcher = dispatch_events(
            event_receiver,
            event_handler,
            Arc::clone(&events_lost),
            dispatcher_finished_sender,
        );
        let stdout_reader = spawn_reader(
            stdout,
            BackupRestoreProcessStream::Stdout,
            expected_banner,
            is_data_pump,
            Arc::clone(&secret),
            Arc::clone(&prompt_seen),
            Arc::clone(&username_prompt_seen),
            Arc::clone(&banner_seen),
            Arc::clone(&password_prompt_early),
            Arc::clone(&username_prompt_early),
            stdout_transcript,
            control_sender.clone(),
            event_sender.clone(),
            Arc::clone(&events_lost),
        );
        let stderr_reader = spawn_reader(
            stderr,
            BackupRestoreProcessStream::Stderr,
            expected_banner,
            is_data_pump,
            Arc::clone(&secret),
            Arc::clone(&prompt_seen),
            Arc::clone(&username_prompt_seen),
            Arc::clone(&banner_seen),
            Arc::clone(&password_prompt_early),
            Arc::clone(&username_prompt_early),
            stderr_transcript,
            control_sender.clone(),
            event_sender.clone(),
            Arc::clone(&events_lost),
        );
        drop(control_sender);

        emit_event(
            &event_sender,
            &events_lost,
            BackupRestoreProcessEventKind::Started { process_id },
        );

        let started_at = Instant::now();
        let mut password_sent = false;
        let mut username_sent = false;
        let mut username_write_pending = false;
        let mut pending_prompt: Option<PendingPromptCandidate> = None;
        let mut stop_reason = None;
        let mut runtime_error = None;
        let mut exit_status = None;
        let mut output = BackupRestoreProcessOutput {
            stdout: Vec::new(),
            stdout_truncated: false,
            stderr: Vec::new(),
            stderr_truncated: false,
            stdout_transcript_path,
            stderr_transcript_path,
            stdout_transcript_complete: false,
            stderr_transcript_complete: false,
        };
        let mut local_termination = BackupRestoreLocalTerminationEvidence {
            job_object_assigned: true,
            ..BackupRestoreLocalTerminationEvidence::default()
        };
        let mut finished_streams = 0;

        let maybe_queue_password =
            |stdin: &mut Option<ChildStdin>,
             password_writer: &mut Option<JoinHandle<io::Result<()>>>,
             password_sent: bool,
             runtime_error: &mut Option<BackupRestoreProcessRuntimeError>,
             stop_reason: &mut Option<BackupRestoreProcessStopReason>,
             start_control: &BackupRestoreProcessControl,
             started_at: Instant,
             config: &super::BackupRestoreProcessConfig,
             secret: &Arc<Zeroizing<String>>| {
                if password_sent || stop_reason.is_some() {
                    return;
                }
                if start_control.is_cancel_requested() {
                    *stop_reason = Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop);
                    return;
                }
                if started_at.elapsed() >= config.execution_timeout {
                    *stop_reason = Some(BackupRestoreProcessStopReason::ExecutionTimeout);
                    return;
                }
                if started_at.elapsed() >= config.password_prompt_timeout {
                    *stop_reason = Some(BackupRestoreProcessStopReason::PasswordPromptTimeout);
                    return;
                }
                if let Some(stdin_handle) = stdin.take() {
                    *password_writer =
                        Some(spawn_password_writer(stdin_handle, Arc::clone(secret)));
                } else {
                    *runtime_error =
                        Some(BackupRestoreProcessRuntimeError::PasswordPipeWriteFailed(
                            io::ErrorKind::BrokenPipe,
                        ));
                    *stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                }
            };

        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    exit_status = Some(status);
                    break;
                }
                Ok(None) => {}
                Err(error) => {
                    runtime_error = Some(BackupRestoreProcessRuntimeError::ProcessWaitFailed(
                        error.kind(),
                    ));
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                    break;
                }
            }

            if password_writer
                .as_ref()
                .is_some_and(JoinHandle::is_finished)
            {
                let writer = password_writer.take().expect("finished writer exists");
                match join_password_writer(writer) {
                    Ok(()) => {
                        password_sent = true;
                        emit_event(
                            &event_sender,
                            &events_lost,
                            BackupRestoreProcessEventKind::PasswordSent,
                        );
                    }
                    Err(error) => {
                        runtime_error = Some(error);
                        stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                    }
                }
            }

            if username_write_pending && stop_reason.is_none() {
                username_write_pending = false;
                if start_control.is_cancel_requested() {
                    stop_reason = Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop);
                } else if password_sent || prompt_seen.load(Ordering::Acquire) {
                    // A fresh `Username:` prompt after the password was sent is
                    // the utilities' authentication-failure loop (real exp/imp
                    // behave this way): fail fast instead of hanging until the
                    // execution timeout; the ORA diagnostic stays in transcripts.
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                } else if username_sent {
                    // Duplicate pre-password prompt; already answered.
                } else if started_at.elapsed() >= request.config.execution_timeout {
                    stop_reason = Some(BackupRestoreProcessStopReason::ExecutionTimeout);
                } else if started_at.elapsed() >= request.config.password_prompt_timeout {
                    stop_reason = Some(BackupRestoreProcessStopReason::PasswordPromptTimeout);
                } else if let Some(stdin_handle) = stdin.as_mut() {
                    // Short non-secret line while the utility is blocked reading
                    // the `Username:` prompt; the password path stays threaded.
                    match write_username(stdin_handle, &request.username) {
                        Ok(()) => username_sent = true,
                        Err(error) => {
                            runtime_error =
                                Some(BackupRestoreProcessRuntimeError::PasswordPipeWriteFailed(
                                    error.kind(),
                                ));
                            stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                        }
                    }
                } else {
                    runtime_error =
                        Some(BackupRestoreProcessRuntimeError::PasswordPipeWriteFailed(
                            io::ErrorKind::BrokenPipe,
                        ));
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                }
            }

            if stop_reason.is_some() {
                break;
            }

            if start_control.is_cancel_requested() {
                stop_reason = Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop);
                break;
            }
            if started_at.elapsed() >= request.config.execution_timeout {
                stop_reason = Some(BackupRestoreProcessStopReason::ExecutionTimeout);
                break;
            }
            if !password_sent && started_at.elapsed() >= request.config.password_prompt_timeout {
                stop_reason = Some(BackupRestoreProcessStopReason::PasswordPromptTimeout);
                break;
            }

            if let Some(candidate) = pending_prompt
                && stop_reason.is_none()
                && !password_sent
                && candidate.observed_at.elapsed() >= NO_NEWLINE_PROMPT_QUIET_PERIOD
            {
                // Drain already-queued control messages so an invalidation that raced
                // with the quiet period is not missed before we send the password.
                let mut invalidated_token = None;
                let mut saw_confirmed_newline = false;
                loop {
                    match control_receiver.try_recv() {
                        Ok(ReaderMessage::PasswordPromptCandidateInvalidated { token, .. })
                            if token == candidate.token =>
                        {
                            invalidated_token = Some(token);
                            break;
                        }
                        Ok(ReaderMessage::PasswordPromptDetected) => {
                            saw_confirmed_newline = true;
                            break;
                        }
                        Ok(ReaderMessage::ReadFailed(stream, kind)) => {
                            runtime_error =
                                Some(BackupRestoreProcessRuntimeError::OutputReadFailed {
                                    stream,
                                    kind,
                                });
                            stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                            break;
                        }
                        Ok(ReaderMessage::TranscriptWriteFailed { stream, kind }) => {
                            runtime_error =
                                Some(BackupRestoreProcessRuntimeError::TranscriptWriteFailed {
                                    stream,
                                    kind,
                                });
                            stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                            break;
                        }
                        Ok(ReaderMessage::Finished(finished)) => {
                            record_finished_stream(finished, &mut output);
                            finished_streams += 1;
                        }
                        Ok(ReaderMessage::UsernamePromptDetected) => {
                            username_write_pending = true;
                        }
                        Ok(ReaderMessage::PasswordPromptCandidate { .. })
                        | Ok(ReaderMessage::PasswordPromptCandidateInvalidated { .. }) => {}
                        Err(mpsc::TryRecvError::Empty) | Err(mpsc::TryRecvError::Disconnected) => {
                            break;
                        }
                    }
                }

                if invalidated_token.is_some() {
                    pending_prompt = None;
                } else if saw_confirmed_newline {
                    prompt_seen.store(true, Ordering::Release);
                    pending_prompt = None;
                    emit_event(
                        &event_sender,
                        &events_lost,
                        BackupRestoreProcessEventKind::PasswordPromptDetected,
                    );
                    maybe_queue_password(
                        &mut stdin,
                        &mut password_writer,
                        password_sent,
                        &mut runtime_error,
                        &mut stop_reason,
                        &start_control,
                        started_at,
                        &request.config,
                        &secret,
                    );
                } else if stop_reason.is_none() {
                    // No invalidation/newline/diagnostic arrived during the quiet period.
                    // Mark as seen so readers ignore any late duplicate candidate, then do
                    // one final drain for a race that landed just before this point.
                    prompt_seen.store(true, Ordering::Release);
                    let mut raced_invalidation = false;
                    while let Ok(message) = control_receiver.try_recv() {
                        match message {
                            ReaderMessage::PasswordPromptCandidateInvalidated { token, .. }
                                if token == candidate.token =>
                            {
                                raced_invalidation = true;
                                break;
                            }
                            ReaderMessage::PasswordPromptDetected => {
                                raced_invalidation = false;
                                break;
                            }
                            ReaderMessage::ReadFailed(stream, kind) => {
                                runtime_error =
                                    Some(BackupRestoreProcessRuntimeError::OutputReadFailed {
                                        stream,
                                        kind,
                                    });
                                stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                                break;
                            }
                            ReaderMessage::TranscriptWriteFailed { stream, kind } => {
                                runtime_error =
                                    Some(BackupRestoreProcessRuntimeError::TranscriptWriteFailed {
                                        stream,
                                        kind,
                                    });
                                stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                                break;
                            }
                            ReaderMessage::Finished(finished) => {
                                record_finished_stream(finished, &mut output);
                                finished_streams += 1;
                            }
                            ReaderMessage::UsernamePromptDetected => {
                                username_write_pending = true;
                            }
                            ReaderMessage::PasswordPromptCandidate { .. }
                            | ReaderMessage::PasswordPromptCandidateInvalidated { .. } => {}
                        }
                    }
                    if raced_invalidation || stop_reason.is_some() {
                        pending_prompt = None;
                    } else {
                        pending_prompt = None;
                        emit_event(
                            &event_sender,
                            &events_lost,
                            BackupRestoreProcessEventKind::PasswordPromptDetected,
                        );
                        maybe_queue_password(
                            &mut stdin,
                            &mut password_writer,
                            password_sent,
                            &mut runtime_error,
                            &mut stop_reason,
                            &start_control,
                            started_at,
                            &request.config,
                            &secret,
                        );
                    }
                }
            }

            if stop_reason.is_some() {
                break;
            }

            match control_receiver.recv_timeout(POLL_INTERVAL) {
                Ok(ReaderMessage::UsernamePromptDetected) => {
                    username_write_pending = true;
                }
                Ok(ReaderMessage::PasswordPromptDetected) => {
                    pending_prompt = None;
                    emit_event(
                        &event_sender,
                        &events_lost,
                        BackupRestoreProcessEventKind::PasswordPromptDetected,
                    );
                    maybe_queue_password(
                        &mut stdin,
                        &mut password_writer,
                        password_sent,
                        &mut runtime_error,
                        &mut stop_reason,
                        &start_control,
                        started_at,
                        &request.config,
                        &secret,
                    );
                }
                Ok(ReaderMessage::PasswordPromptCandidate {
                    token, observed_at, ..
                }) => {
                    if !password_sent
                        && pending_prompt.is_none()
                        && !prompt_seen.load(Ordering::Acquire)
                    {
                        pending_prompt = Some(PendingPromptCandidate { token, observed_at });
                    }
                }
                Ok(ReaderMessage::PasswordPromptCandidateInvalidated { token, .. }) => {
                    if pending_prompt.is_some_and(|candidate| candidate.token == token) {
                        pending_prompt = None;
                    }
                }
                Ok(ReaderMessage::ReadFailed(stream, kind)) => {
                    runtime_error =
                        Some(BackupRestoreProcessRuntimeError::OutputReadFailed { stream, kind });
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                }
                Ok(ReaderMessage::TranscriptWriteFailed { stream, kind }) => {
                    runtime_error = Some(BackupRestoreProcessRuntimeError::TranscriptWriteFailed {
                        stream,
                        kind,
                    });
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                }
                Ok(ReaderMessage::Finished(finished)) => {
                    record_finished_stream(finished, &mut output);
                    finished_streams += 1;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    stop_reason = Some(BackupRestoreProcessStopReason::RunnerFailure);
                    break;
                }
            }
        }

        drop(stdin.take());
        if let Some(reason) = stop_reason {
            emit_event(
                &event_sender,
                &events_lost,
                BackupRestoreProcessEventKind::LocalStopRequested { reason },
            );
            if exit_status.is_none() {
                drop(stdin.take());
                local_termination.terminate_job_object_attempted = true;
                match job.terminate() {
                    Ok(()) => local_termination.terminate_job_object_succeeded = true,
                    Err(error) => {
                        runtime_error.get_or_insert(
                            BackupRestoreProcessRuntimeError::JobTerminationFailed(error.kind()),
                        );
                        let _ = child.kill();
                    }
                }
            }
        }

        if exit_status.is_none() {
            match child.wait() {
                Ok(status) => exit_status = Some(status),
                Err(error) => {
                    runtime_error.get_or_insert(
                        BackupRestoreProcessRuntimeError::ProcessWaitFailed(error.kind()),
                    );
                }
            }
        }
        local_termination.client_process_reaped = exit_status.is_some();

        // Closing the kill-on-close Job Object also stops any remaining local descendants.
        // This is client-process evidence only; it does not confirm Oracle server-side job state.
        match job.close() {
            Ok(()) => local_termination.job_handle_closed_with_kill_on_close = true,
            Err(error) => {
                runtime_error.get_or_insert(
                    BackupRestoreProcessRuntimeError::JobHandleCloseFailed(error.kind()),
                );
            }
        }
        drop(job);

        if let Some(writer) = password_writer.take() {
            match join_password_writer(writer) {
                Ok(()) => {
                    password_sent = true;
                    emit_event(
                        &event_sender,
                        &events_lost,
                        BackupRestoreProcessEventKind::PasswordSent,
                    );
                }
                Err(error) => {
                    runtime_error.get_or_insert(error);
                }
            }
        }

        while finished_streams < 2 {
            match control_receiver.recv() {
                Ok(ReaderMessage::UsernamePromptDetected) => {}
                Ok(ReaderMessage::PasswordPromptDetected) => {
                    emit_event(
                        &event_sender,
                        &events_lost,
                        BackupRestoreProcessEventKind::PasswordPromptDetected,
                    );
                }
                Ok(ReaderMessage::PasswordPromptCandidate { .. }) => {}
                Ok(ReaderMessage::PasswordPromptCandidateInvalidated { .. }) => {}
                Ok(ReaderMessage::ReadFailed(stream, kind)) => {
                    runtime_error.get_or_insert(
                        BackupRestoreProcessRuntimeError::OutputReadFailed { stream, kind },
                    );
                }
                Ok(ReaderMessage::TranscriptWriteFailed { stream, kind }) => {
                    runtime_error.get_or_insert(
                        BackupRestoreProcessRuntimeError::TranscriptWriteFailed { stream, kind },
                    );
                }
                Ok(ReaderMessage::Finished(finished)) => {
                    record_finished_stream(finished, &mut output);
                    finished_streams += 1;
                }
                Err(_) => break,
            }
        }

        let stdout_reader_panicked = stdout_reader.join().is_err();
        let stderr_reader_panicked = stderr_reader.join().is_err();
        if stdout_reader_panicked || stderr_reader_panicked {
            runtime_error.get_or_insert(BackupRestoreProcessRuntimeError::OutputReaderPanicked);
        }

        if let Some(error) = runtime_error {
            emit_event(
                &event_sender,
                &events_lost,
                BackupRestoreProcessEventKind::RuntimeFailure { error },
            );
        }
        let exit_code = exit_status.and_then(|status: ExitStatus| status.code());
        emit_event(
            &event_sender,
            &events_lost,
            BackupRestoreProcessEventKind::ProcessExited { exit_code },
        );

        drop(event_sender);
        let _ = dispatcher_finished_receiver.recv_timeout(EVENT_DISPATCHER_GRACE);
        if event_dispatcher.is_finished() {
            let _ = event_dispatcher.join();
        }

        Ok(BackupRestoreProcessResult {
            output,
            exit_code,
            password_sent,
            stop_reason,
            runtime_error,
            local_termination,
            output_events_dropped: events_lost.load(Ordering::SeqCst),
        })
    }

    fn write_password(stdin: &mut impl Write, password: &[u8]) -> io::Result<()> {
        stdin.write_all(password)?;
        stdin.write_all(b"\n")?;
        stdin.flush()
    }

    fn write_username(stdin: &mut impl Write, username: &str) -> io::Result<()> {
        stdin.write_all(username.as_bytes())?;
        stdin.write_all(b"\n")?;
        stdin.flush()
    }

    pub(super) fn spawn_password_writer<W: Write + Send + 'static>(
        mut stdin: W,
        password: Arc<Zeroizing<String>>,
    ) -> JoinHandle<io::Result<()>> {
        thread::spawn(move || write_password(&mut stdin, password.as_bytes()))
    }

    fn join_password_writer(
        writer: JoinHandle<io::Result<()>>,
    ) -> Result<(), BackupRestoreProcessRuntimeError> {
        match writer.join() {
            Ok(Ok(())) => Ok(()),
            Ok(Err(error)) => Err(BackupRestoreProcessRuntimeError::PasswordPipeWriteFailed(
                error.kind(),
            )),
            Err(_) => Err(BackupRestoreProcessRuntimeError::PasswordWriterPanicked),
        }
    }

    fn record_finished_stream(finished: ReaderFinished, output: &mut BackupRestoreProcessOutput) {
        let ReaderFinished {
            stream,
            preview,
            truncated,
            transcript_complete,
        } = finished;
        match stream {
            BackupRestoreProcessStream::Stdout => {
                output.stdout = preview;
                output.stdout_truncated = truncated;
                output.stdout_transcript_complete = transcript_complete;
            }
            BackupRestoreProcessStream::Stderr => {
                output.stderr = preview;
                output.stderr_truncated = truncated;
                output.stderr_transcript_complete = transcript_complete;
            }
        }
    }

    // Internal runner plumbing: the reader thread needs every channel/handle
    // it owns; bundling them into a struct would not add safety here.
    #[allow(clippy::too_many_arguments)]
    fn spawn_reader<R: Read + Send + 'static>(
        mut reader: R,
        stream: BackupRestoreProcessStream,
        expected_banner: &'static [u8],
        is_data_pump: bool,
        secret: Arc<Zeroizing<String>>,
        prompt_seen: Arc<AtomicBool>,
        username_prompt_seen: Arc<AtomicBool>,
        banner_seen: Arc<AtomicBool>,
        password_prompt_early: Arc<AtomicBool>,
        username_prompt_early: Arc<AtomicBool>,
        mut transcript: BufWriter<File>,
        control_sender: Sender<ReaderMessage>,
        event_sender: SyncSender<BackupRestoreProcessEvent>,
        events_lost: Arc<AtomicBool>,
    ) -> JoinHandle<()> {
        thread::spawn(move || {
            let mut buffer = Zeroizing::new([0_u8; READ_BUFFER_SIZE]);
            let mut redactor = StreamingRedactor::new(secret);
            let mut prompt_detector = CredentialPromptDetector::new(
                expected_banner,
                is_data_pump,
                Arc::clone(&banner_seen),
                Arc::clone(&password_prompt_early),
                Arc::clone(&username_prompt_early),
                Arc::clone(&username_prompt_seen),
                Arc::clone(&prompt_seen),
            );
            let mut preview = OutputPreview::new();
            let mut transcript_complete = true;
            let mut transcript_bytes: usize = 0;
            let mut transcript_error_reported = false;
            let mut reader_complete = true;

            loop {
                match reader.read(&mut *buffer) {
                    Ok(0) => break,
                    Ok(bytes_read) => {
                        // Always feed: after the password the detector watches
                        // for an authentication-failure `Username:` re-prompt.
                        let prompt_observation = prompt_detector.feed(&buffer[..bytes_read]);
                        let safe_bytes = redactor.redact(&buffer[..bytes_read], false);
                        buffer[..bytes_read].zeroize();
                        if !safe_bytes.is_empty() {
                            process_safe_output(
                                safe_bytes,
                                stream,
                                &mut preview,
                                &mut transcript,
                                &mut transcript_complete,
                                &mut transcript_bytes,
                                &mut transcript_error_reported,
                                &control_sender,
                                &event_sender,
                                &events_lost,
                            );
                        }
                        match prompt_observation {
                            PromptObservation::Confirmed => {
                                if prompt_seen
                                    .compare_exchange(
                                        false,
                                        true,
                                        Ordering::AcqRel,
                                        Ordering::Acquire,
                                    )
                                    .is_ok()
                                {
                                    let _ =
                                        control_sender.send(ReaderMessage::PasswordPromptDetected);
                                }
                            }
                            PromptObservation::Candidate(token) => {
                                let _ =
                                    control_sender.send(ReaderMessage::PasswordPromptCandidate {
                                        token,
                                        observed_at: Instant::now(),
                                    });
                            }
                            PromptObservation::CandidateInvalidated(token) => {
                                let _ = control_sender.send(
                                    ReaderMessage::PasswordPromptCandidateInvalidated { token },
                                );
                            }
                            PromptObservation::UsernameDetected => {
                                if prompt_seen.load(Ordering::Acquire) {
                                    // Re-prompt after the password was sent: an
                                    // authentication-failure loop, always forward.
                                    let _ =
                                        control_sender.send(ReaderMessage::UsernamePromptDetected);
                                } else if username_prompt_seen
                                    .compare_exchange(
                                        false,
                                        true,
                                        Ordering::AcqRel,
                                        Ordering::Acquire,
                                    )
                                    .is_ok()
                                {
                                    let _ =
                                        control_sender.send(ReaderMessage::UsernamePromptDetected);
                                }
                            }
                            PromptObservation::None => {}
                        }
                    }
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                    Err(error) => {
                        buffer.zeroize();
                        reader_complete = false;
                        let safe_bytes = redactor.redact(&[], true);
                        if !safe_bytes.is_empty() {
                            process_safe_output(
                                safe_bytes,
                                stream,
                                &mut preview,
                                &mut transcript,
                                &mut transcript_complete,
                                &mut transcript_bytes,
                                &mut transcript_error_reported,
                                &control_sender,
                                &event_sender,
                                &events_lost,
                            );
                        }
                        let _ =
                            control_sender.send(ReaderMessage::ReadFailed(stream, error.kind()));
                        break;
                    }
                }
            }

            let safe_bytes = redactor.redact(&[], true);
            if !safe_bytes.is_empty() {
                process_safe_output(
                    safe_bytes,
                    stream,
                    &mut preview,
                    &mut transcript,
                    &mut transcript_complete,
                    &mut transcript_bytes,
                    &mut transcript_error_reported,
                    &control_sender,
                    &event_sender,
                    &events_lost,
                );
            }
            if let Err(error) = transcript.flush() {
                transcript_complete = false;
                report_transcript_error(
                    stream,
                    error.kind(),
                    &mut transcript_error_reported,
                    &control_sender,
                );
            }
            let (preview, truncated) = preview.into_parts();
            let _ = control_sender.send(ReaderMessage::Finished(ReaderFinished {
                stream,
                preview,
                truncated,
                transcript_complete: transcript_complete && reader_complete,
            }));
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn process_safe_output(
        bytes: Vec<u8>,
        stream: BackupRestoreProcessStream,
        preview: &mut OutputPreview,
        transcript: &mut BufWriter<File>,
        transcript_complete: &mut bool,
        transcript_bytes: &mut usize,
        transcript_error_reported: &mut bool,
        control_sender: &Sender<ReaderMessage>,
        event_sender: &SyncSender<BackupRestoreProcessEvent>,
        events_lost: &AtomicBool,
    ) {
        preview.push(&bytes);
        if *transcript_complete {
            if *transcript_bytes + bytes.len() > super::MAX_TRANSCRIPT_BYTES {
                // Cap reached: stop spooling silently. The preview tail and
                // `transcript_complete = false` carry the truncation signal;
                // flooding output must not abort the running utility.
                *transcript_complete = false;
            } else {
                match transcript.write_all(&bytes) {
                    Ok(()) => *transcript_bytes += bytes.len(),
                    Err(error) => {
                        *transcript_complete = false;
                        report_transcript_error(
                            stream,
                            error.kind(),
                            transcript_error_reported,
                            control_sender,
                        );
                    }
                }
            }
        }
        emit_event(
            event_sender,
            events_lost,
            BackupRestoreProcessEventKind::Output { stream, bytes },
        );
    }

    fn report_transcript_error(
        stream: BackupRestoreProcessStream,
        kind: io::ErrorKind,
        reported: &mut bool,
        control_sender: &Sender<ReaderMessage>,
    ) {
        if !*reported {
            *reported = true;
            let _ = control_sender.send(ReaderMessage::TranscriptWriteFailed { stream, kind });
        }
    }

    fn resume_primary_thread(process_id: u32) -> io::Result<()> {
        // SAFETY: This obtains a system snapshot of threads and retains no borrowed pointers.
        let snapshot_handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
        if snapshot_handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let snapshot = OwnedWindowsHandle(snapshot_handle);

        let mut entry = THREADENTRY32 {
            dwSize: size_of::<THREADENTRY32>() as u32,
            ..THREADENTRY32::default()
        };
        // The process has not run user code because CREATE_SUSPENDED was used, so its
        // initial thread is the only thread that can be resumed here.
        // SAFETY: `entry` is writable and initialized with its ABI size; the snapshot is live.
        let mut found = unsafe { Thread32First(snapshot.0, &mut entry) };
        while found != 0 {
            if entry.th32OwnerProcessID == process_id {
                // SAFETY: The thread ID came from the live snapshot and belongs to the
                // suspended child. Only the right needed to resume it is requested.
                let thread_handle =
                    unsafe { OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID) };
                if thread_handle.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let thread = OwnedWindowsHandle(thread_handle);
                // SAFETY: `thread` is a live handle with THREAD_SUSPEND_RESUME access.
                let previous_suspend_count = unsafe { ResumeThread(thread.0) };
                if previous_suspend_count == u32::MAX {
                    return Err(io::Error::last_os_error());
                }
                if previous_suspend_count != 1 {
                    return Err(io::Error::other(
                        "suspended process did not have the expected primary-thread state",
                    ));
                }
                return Ok(());
            }

            // SAFETY: `entry` and `snapshot` remain valid for the duration of this call.
            found = unsafe { Thread32Next(snapshot.0, &mut entry) };
        }

        Err(io::Error::new(
            io::ErrorKind::NotFound,
            "suspended process primary thread was not found",
        ))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        type SharedDetectorFlags = (
            Arc<AtomicBool>,
            Arc<AtomicBool>,
            Arc<AtomicBool>,
            Arc<AtomicBool>,
            Arc<AtomicBool>,
        );

        fn shared_detector_flags() -> SharedDetectorFlags {
            (
                Arc::new(AtomicBool::new(false)),
                Arc::new(AtomicBool::new(false)),
                Arc::new(AtomicBool::new(false)),
                Arc::new(AtomicBool::new(false)),
                Arc::new(AtomicBool::new(false)),
            )
        }

        #[test]
        fn cross_stream_detectors_share_banner_then_password_prompt() {
            let (banner_seen, password_early, username_early, username_answered, confirmed) =
                shared_detector_flags();
            let mut stderr_detector = CredentialPromptDetector::new(
                b"Export: Release",
                false,
                Arc::clone(&banner_seen),
                Arc::clone(&password_early),
                Arc::clone(&username_early),
                Arc::clone(&username_answered),
                Arc::clone(&confirmed),
            );
            let mut stdout_detector = CredentialPromptDetector::new(
                b"Export: Release",
                false,
                banner_seen,
                password_early,
                username_early,
                username_answered,
                confirmed,
            );
            let banner_block = b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 2026\r\nVersion 19.3.0.0.0\r\n\r\nCopyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\r\n";

            assert!(matches!(
                stderr_detector.feed(banner_block),
                PromptObservation::None
            ));
            assert!(matches!(
                stdout_detector.feed(b"Password: "),
                PromptObservation::Candidate(_)
            ));
        }

        #[test]
        fn cross_stream_password_prompt_before_banner_is_remembered() {
            let (banner_seen, password_early, username_early, username_answered, confirmed) =
                shared_detector_flags();
            let mut stderr_detector = CredentialPromptDetector::new(
                b"Export: Release",
                false,
                Arc::clone(&banner_seen),
                Arc::clone(&password_early),
                Arc::clone(&username_early),
                Arc::clone(&username_answered),
                Arc::clone(&confirmed),
            );
            let mut stdout_detector = CredentialPromptDetector::new(
                b"Export: Release",
                false,
                banner_seen,
                password_early,
                username_early,
                username_answered,
                confirmed,
            );
            let banner_block = b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 2026\r\nVersion 19.3.0.0.0\r\n\r\nCopyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\r\n";

            assert!(matches!(
                stdout_detector.feed(b"Password: "),
                PromptObservation::None
            ));
            assert!(matches!(
                stderr_detector.feed(banner_block),
                PromptObservation::Confirmed
            ));
        }

        #[test]
        fn transcript_writing_stops_at_cap_without_reporting_an_error() {
            let dir =
                std::env::temp_dir().join(format!("siac-transcript-cap-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("out.transcript");
            let file = File::create(&path).unwrap();
            let mut transcript = BufWriter::new(file);
            let mut preview = OutputPreview::new();
            let mut transcript_complete = true;
            let mut transcript_bytes: usize = 0;
            let mut transcript_error_reported = false;
            let (control_tx, control_rx) = mpsc::channel();
            let (event_tx, _event_rx) = mpsc::sync_channel(64);
            let events_lost = AtomicBool::new(false);
            let chunk = vec![b'A'; 1024 * 1024];

            for _ in 0..11 {
                process_safe_output(
                    chunk.clone(),
                    BackupRestoreProcessStream::Stdout,
                    &mut preview,
                    &mut transcript,
                    &mut transcript_complete,
                    &mut transcript_bytes,
                    &mut transcript_error_reported,
                    &control_tx,
                    &event_tx,
                    &events_lost,
                );
            }
            drop(transcript);

            assert!(!transcript_complete);
            assert_eq!(
                std::fs::metadata(&path).unwrap().len(),
                super::super::MAX_TRANSCRIPT_BYTES as u64
            );
            assert!(control_rx.try_recv().is_err());
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn short_secret_prefix_matches_do_not_mangle_unrelated_output() {
            // Regression: a password starting with "M" made the redactor mask
            // the "M" inside the table name EMPRESAS -> E[REDACTED]PRESAS.
            let mut redactor =
                StreamingRedactor::new(Arc::new(Zeroizing::new("Mxyz1234".to_owned())));

            let safe = redactor.redact(b".. exporting table EMPRESAS 1 rows", true);
            let text = String::from_utf8_lossy(&safe);
            assert!(text.contains("EMPRESAS"), "got: {text}");

            let safe_echo = redactor.redact(b"echo Mxyz1234 done", true);
            let echo_text = String::from_utf8_lossy(&safe_echo);
            assert!(echo_text.contains("[REDACTED]"), "got: {echo_text}");
            assert!(!echo_text.contains("Mxyz1234"), "got: {echo_text}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        BackupRestoreProcessConfig, BackupRestoreProcessError, BackupRestoreProcessPassword,
        BackupRestoreProcessRequest, OracleToolAvailability, OracleUtilityKind,
        discover_oracle_tools_from_paths, validate_process_request,
    };
    use crate::infrastructure::backup_restore_command::BackupRestoreCommand;
    use std::ffi::OsString;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    const EXECUTABLES: [&str; 4] = ["exp.exe", "imp.exe", "expdp.exe", "impdp.exe"];

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
            let path = std::env::temp_dir().join(format!(
                "new-siac-oracle-tools-{}-{}",
                std::process::id(),
                NEXT_ID.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&path).expect("create temporary test directory");
            Self(path)
        }

        fn new_relative() -> Self {
            static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
            loop {
                let path = PathBuf::from(format!(
                    ".new-siac-oracle-tools-relative-{}-{}",
                    std::process::id(),
                    NEXT_ID.fetch_add(1, Ordering::Relaxed)
                ));
                match fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("create relative temporary test directory: {error}"),
                }
            }
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn assert_no_tools(tools: [OracleToolAvailability; 4]) {
        for result in tools {
            assert!(!result.available, "{} should be unavailable", result.name);
            assert!(result.path.is_none(), "{} should have no path", result.name);
        }
    }

    fn tool<'a>(
        tools: &'a [OracleToolAvailability],
        executable: &str,
    ) -> &'a OracleToolAvailability {
        tools
            .iter()
            .find(|tool| tool.name == executable)
            .unwrap_or_else(|| panic!("missing result for {executable}"))
    }

    #[test]
    fn detects_each_oracle_executable_independently() {
        for executable in EXECUTABLES {
            let directory = TempDir::new();
            fs::write(directory.path().join(executable), []).expect("create fake executable");
            let paths = vec![directory.path().to_path_buf()];

            let tools = discover_oracle_tools_from_paths(paths);

            assert_eq!(tools.len(), EXECUTABLES.len());
            for candidate in EXECUTABLES {
                assert_eq!(
                    tool(&tools, candidate).available,
                    candidate == executable,
                    "availability for {candidate} when only {executable} exists"
                );
                assert_eq!(
                    tool(&tools, candidate).path.is_some(),
                    candidate == executable,
                    "path for {candidate} when only {executable} exists"
                );
            }
        }
    }

    #[test]
    fn reports_missing_executables_without_marking_them_available() {
        let directory = TempDir::new();
        fs::write(directory.path().join("exp.exe"), []).expect("create fake executable");
        let paths = vec![directory.path().to_path_buf()];

        let tools = discover_oracle_tools_from_paths(paths);

        assert!(tool(&tools, "exp.exe").available);
        for executable in ["imp.exe", "expdp.exe", "impdp.exe"] {
            let result = tool(&tools, executable);
            assert!(!result.available, "{executable} should be unavailable");
            assert!(result.path.is_none(), "{executable} should have no path");
        }
    }

    #[test]
    fn keeps_one_result_and_uses_the_first_match_for_duplicate_names_in_path() {
        let first = TempDir::new();
        let second = TempDir::new();
        fs::write(first.path().join("exp.exe"), []).expect("create first fake executable");
        fs::write(second.path().join("exp.exe"), []).expect("create second fake executable");
        let paths = vec![
            first.path().to_path_buf(),
            second.path().to_path_buf(),
            first.path().to_path_buf(),
        ];

        let tools = discover_oracle_tools_from_paths(paths);

        assert_eq!(
            tools
                .iter()
                .filter(|result| result.name == "exp.exe")
                .count(),
            1
        );
        assert_eq!(
            tool(&tools, "exp.exe").path.as_deref(),
            Some(
                fs::canonicalize(first.path().join("exp.exe"))
                    .unwrap()
                    .as_path()
            )
        );
    }

    #[test]
    fn returns_absolute_paths_only_for_existing_files() {
        let directory = TempDir::new();
        for executable in EXECUTABLES {
            fs::write(directory.path().join(executable), []).expect("create fake executable");
        }
        let paths = vec![directory.path().to_path_buf()];

        let tools = discover_oracle_tools_from_paths(paths);

        for result in tools {
            assert_eq!(result.available, result.path.is_some(), "{}", result.name);
            let executable_path = result
                .path
                .expect("all fake executables should be discovered");
            assert!(
                executable_path.is_absolute(),
                "{}",
                executable_path.display()
            );
            assert!(executable_path.is_file(), "{}", executable_path.display());
        }
    }

    #[test]
    fn empty_path_component_is_ignored() {
        let directory = TempDir::new();
        fs::write(directory.path().join("exp.exe"), []).expect("create fake executable");
        let paths = vec![PathBuf::new(), directory.path().to_path_buf()];

        let tools = discover_oracle_tools_from_paths(paths);

        assert!(tool(&tools, "exp.exe").available);
        assert!(!tool(&tools, "imp.exe").available);
        assert_eq!(
            tool(&tools, "exp.exe").path.as_deref(),
            Some(
                fs::canonicalize(directory.path().join("exp.exe"))
                    .unwrap()
                    .as_path()
            )
        );
    }

    #[test]
    fn absent_path_has_no_directories_and_reports_no_tools() {
        let paths: Vec<PathBuf> = Vec::new();

        assert_no_tools(discover_oracle_tools_from_paths(paths));
    }

    #[test]
    fn empty_path_has_no_directories_and_reports_no_tools() {
        let paths = vec![PathBuf::new()];

        assert_no_tools(discover_oracle_tools_from_paths(paths));
    }

    #[test]
    fn preserves_absolute_paths_for_unicode_directories() {
        let temporary_directory = TempDir::new();
        let unicode_directory = temporary_directory.path().join("oracle_测试_á");
        fs::create_dir(&unicode_directory).expect("create Unicode directory");
        let fake_executable = unicode_directory.join("impdp.exe");
        fs::write(&fake_executable, []).expect("create fake executable");
        let paths = vec![unicode_directory];

        let tools = discover_oracle_tools_from_paths(paths);
        let result = tool(&tools, "impdp.exe");
        let expected_path =
            fs::canonicalize(fake_executable).expect("canonicalize fake executable");

        assert!(result.available);
        assert_eq!(result.path.as_deref(), Some(expected_path.as_path()));
        assert!(result.path.as_ref().unwrap().is_absolute());
    }

    #[test]
    fn pure_discovery_uses_explicit_path_directories() {
        let temporary_directory = TempDir::new();
        let executable = temporary_directory.path().join("exp.exe");
        fs::write(&executable, []).expect("create fake executable");

        let tools =
            discover_oracle_tools_from_paths(vec![temporary_directory.path().to_path_buf()]);

        assert!(tool(&tools, "exp.exe").available);
        assert_eq!(
            tool(&tools, "exp.exe").path.as_deref(),
            Some(fs::canonicalize(executable).unwrap().as_path())
        );
    }

    #[test]
    fn ignores_relative_directory_containing_fake_executable() {
        let directory = TempDir::new_relative();
        fs::write(directory.path().join("exp.exe"), []).expect("create fake executable");
        let relative_path = directory.path().to_path_buf();

        assert!(!relative_path.is_absolute());
        let tools = discover_oracle_tools_from_paths(vec![relative_path]);
        let result = tool(&tools, "exp.exe");

        assert!(!result.available);
        assert!(result.path.is_none());
    }

    fn validation_request(
        arguments: Vec<OsString>,
        password: &str,
        transcript_directory: &Path,
    ) -> BackupRestoreProcessRequest {
        let executable = transcript_directory.join("imp.exe");
        let command = BackupRestoreCommand {
            executable: executable.clone(),
            arguments,
        };
        let tool_availability = OracleToolAvailability {
            kind: OracleUtilityKind::Imp,
            name: "imp.exe",
            available: true,
            path: Some(executable),
        };
        BackupRestoreProcessRequest::new(
            command,
            BackupRestoreProcessPassword::new(password.to_owned()),
            "ADMIN".to_owned(),
            BackupRestoreProcessConfig {
                execution_timeout: Duration::from_secs(60),
                password_prompt_timeout: Duration::from_secs(60),
            },
            &tool_availability,
            transcript_directory,
        )
    }

    /// Arguments the typed builder produces for a classic `imp` restore of
    /// `D:\Backup\backup.dmp` into `TESTE_DBMANAGER` via `ADMIN@192.168.0.206/ORCL`.
    fn classic_imp_arguments() -> Vec<OsString> {
        [
            "USERID=ADMIN@//192.168.0.206:1521/ORCL",
            r"LOG=D:\Backup\backup.log",
            r"FILE=D:\Backup\backup.dmp",
            "FROMUSER=TESTE_DBMANAGER",
            "TOUSER=TESTE_DBMANAGER",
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
        .map(OsString::from)
        .collect()
    }

    #[test]
    fn password_coinciding_with_legitimate_arguments_does_not_block_validation() {
        // Regression (Issue #16): the guard used to reject any password that
        // appeared as a substring of an argument, so a password equal to the
        // username, service, schema, a path fragment, or a YES/NO flag made
        // every classic imp/exp run fail before the utility even started.
        let transcript_directory = TempDir::new();
        for password in [
            "ADMIN",
            "ORCL",
            "TESTE_DBMANAGER",
            "TESTE",
            "DBMANAGER",
            "YES",
            "NO",
            "1521",
            "192",
        ] {
            let request = validation_request(
                classic_imp_arguments(),
                password,
                transcript_directory.path(),
            );

            assert!(
                validate_process_request(&request).is_ok(),
                "password coinciding with a legitimate argument must not block: {password:?}"
            );
        }
    }

    #[test]
    fn password_embedded_as_credential_blocks_validation() {
        let transcript_directory = TempDir::new();
        for argument in [
            "S3CR3T",
            "USERID=ADMIN/S3CR3T@//192.168.0.206:1521/ORCL",
            "USERID=ADMIN/S3CR3T",
            "ADMIN/S3CR3T@//192.168.0.206:1521/ORCL",
            "PASSWORD=S3CR3T",
            "password=S3CR3T",
            "PWD=S3CR3T",
        ] {
            let mut arguments = classic_imp_arguments();
            arguments.push(OsString::from(argument));
            let request = validation_request(arguments, "S3CR3T", transcript_directory.path());

            assert!(
                matches!(
                    validate_process_request(&request),
                    Err(BackupRestoreProcessError::PasswordIncludedInArguments)
                ),
                "credential-shaped password must block validation: {argument:?}"
            );
        }
    }

    #[cfg(windows)]
    mod process_runner_tests {
        use super::super::windows_runner::spawn_password_writer;
        use super::super::{
            BackupRestoreProcessConfig, BackupRestoreProcessControl as ProcessStartControl,
            BackupRestoreProcessError, BackupRestoreProcessEvent, BackupRestoreProcessEventKind,
            BackupRestoreProcessPassword, BackupRestoreProcessRequest, BackupRestoreProcessResult,
            BackupRestoreProcessRunner, BackupRestoreProcessStopReason, BackupRestoreProcessStream,
            OracleToolAvailability, OracleUtilityKind, discover_oracle_tools_from_paths,
            expected_prompt_banner,
        };
        use crate::infrastructure::backup_restore_command::BackupRestoreCommand;
        use std::{
            ffi::OsString,
            io::{self, Read, Write},
            os::windows::process::CommandExt,
            path::Path,
            process::{Command, Stdio},
            sync::{
                Arc, Mutex,
                atomic::{AtomicBool, AtomicUsize, Ordering},
                mpsc::{self, Receiver, Sender},
            },
            thread,
            time::{Duration, Instant},
        };
        use windows_sys::Win32::{
            Foundation::{CloseHandle, ERROR_INVALID_PARAMETER, GetLastError, WAIT_OBJECT_0},
            System::Threading::{
                CREATE_NO_WINDOW, OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject,
            },
        };
        use zeroize::Zeroizing;

        const FAKE_PASSWORD: &str = "fake-only-password";
        const FAKE_USERNAME: &str = "SIAC";
        const FAKE_SECRET_PREFIX: &str = "fake-only-";
        const REDACTOR_TEST_PASSWORD: &str = "ZXQ7Secret";
        const TEST_PREFIX: &str =
            "infrastructure::backup_restore_process::tests::process_runner_tests::";

        fn fake_command(entry_point: &str) -> BackupRestoreCommand {
            let executable = std::env::current_exe().expect("get current test executable");
            assert!(executable.is_absolute());
            BackupRestoreCommand {
                executable,
                arguments: vec![
                    OsString::from("--exact"),
                    OsString::from(format!("{TEST_PREFIX}{entry_point}")),
                    OsString::from("--ignored"),
                    OsString::from("--nocapture"),
                    OsString::from("--test-threads=1"),
                ],
            }
        }

        fn fake_tool_availability(
            command: &BackupRestoreCommand,
            utility_kind: OracleUtilityKind,
        ) -> OracleToolAvailability {
            OracleToolAvailability {
                kind: utility_kind,
                name: utility_kind.executable_name(),
                available: true,
                path: Some(command.executable.clone()),
            }
        }

        fn fake_request(
            entry_point: &str,
            utility_kind: OracleUtilityKind,
            config: BackupRestoreProcessConfig,
            transcript_directory: &Path,
        ) -> BackupRestoreProcessRequest {
            fake_request_with_password(
                entry_point,
                utility_kind,
                config,
                FAKE_PASSWORD.to_owned(),
                transcript_directory,
            )
        }

        fn fake_request_with_password(
            entry_point: &str,
            utility_kind: OracleUtilityKind,
            config: BackupRestoreProcessConfig,
            password: String,
            transcript_directory: &Path,
        ) -> BackupRestoreProcessRequest {
            let command = fake_command(entry_point);
            let tool_availability = fake_tool_availability(&command, utility_kind);
            BackupRestoreProcessRequest::new(
                command,
                BackupRestoreProcessPassword::new(password),
                FAKE_USERNAME.to_owned(),
                config,
                &tool_availability,
                transcript_directory,
            )
        }

        fn run_fake(
            entry_point: &str,
            config: BackupRestoreProcessConfig,
            start_control: Arc<ProcessStartControl>,
            event_handler: impl Fn(BackupRestoreProcessEvent) + Send + Sync + 'static,
        ) -> BackupRestoreProcessResult {
            run_fake_as(
                entry_point,
                OracleUtilityKind::Exp,
                config,
                start_control,
                event_handler,
            )
        }

        fn run_fake_as(
            entry_point: &str,
            utility_kind: OracleUtilityKind,
            config: BackupRestoreProcessConfig,
            start_control: Arc<ProcessStartControl>,
            event_handler: impl Fn(BackupRestoreProcessEvent) + Send + Sync + 'static,
        ) -> BackupRestoreProcessResult {
            let transcript_directory = super::TempDir::new();
            run_fake_as_in_directory(
                entry_point,
                utility_kind,
                config,
                start_control,
                transcript_directory.path(),
                event_handler,
            )
        }

        fn run_fake_as_in_directory(
            entry_point: &str,
            utility_kind: OracleUtilityKind,
            config: BackupRestoreProcessConfig,
            start_control: Arc<ProcessStartControl>,
            transcript_directory: &Path,
            event_handler: impl Fn(BackupRestoreProcessEvent) + Send + Sync + 'static,
        ) -> BackupRestoreProcessResult {
            let request = fake_request(entry_point, utility_kind, config, transcript_directory);
            BackupRestoreProcessRunner::run(request, start_control, Arc::new(event_handler))
                .expect("run fake child process")
        }

        fn run_fake_with_password(
            entry_point: &str,
            password: String,
            config: BackupRestoreProcessConfig,
            start_control: Arc<ProcessStartControl>,
            event_handler: impl Fn(BackupRestoreProcessEvent) + Send + Sync + 'static,
        ) -> BackupRestoreProcessResult {
            let transcript_directory = super::TempDir::new();
            let request = fake_request_with_password(
                entry_point,
                OracleUtilityKind::Exp,
                config,
                password,
                transcript_directory.path(),
            );
            BackupRestoreProcessRunner::run(request, start_control, Arc::new(event_handler))
                .expect("run fake child process with a fake test password")
        }

        fn run_fake_with_password_in_directory(
            entry_point: &str,
            password: String,
            transcript_directory: &Path,
            event_handler: impl Fn(BackupRestoreProcessEvent) + Send + Sync + 'static,
        ) -> BackupRestoreProcessResult {
            let request = fake_request_with_password(
                entry_point,
                OracleUtilityKind::Exp,
                standard_config(),
                password,
                transcript_directory,
            );
            BackupRestoreProcessRunner::run(
                request,
                Arc::new(ProcessStartControl::new()),
                Arc::new(event_handler),
            )
            .expect("run fake redactor child")
        }

        fn contains_bytes(haystack: &[u8], needle: &[u8]) -> bool {
            haystack
                .windows(needle.len())
                .any(|window| window == needle)
        }

        fn standard_config() -> BackupRestoreProcessConfig {
            BackupRestoreProcessConfig {
                execution_timeout: Duration::from_secs(5),
                password_prompt_timeout: Duration::from_secs(2),
            }
        }

        #[test]
        fn cancellation_linearized_before_resume_keeps_process_suspended() {
            let control = ProcessStartControl::new();
            control.request_cancel();
            let resumed = AtomicBool::new(false);

            let did_resume = control
                .resume_if_not_cancelled(|| {
                    resumed.store(true, Ordering::SeqCst);
                    Ok(())
                })
                .expect("resolve start/cancel ordering");

            assert!(!did_resume);
            assert!(!resumed.load(Ordering::SeqCst));
        }

        #[test]
        fn resume_linearized_first_allows_cancel_to_stop_running_process() {
            let control = Arc::new(ProcessStartControl::new());
            let start_control = Arc::clone(&control);
            let (resume_entered_tx, resume_entered_rx) = mpsc::channel();
            let (allow_resume_tx, allow_resume_rx) = mpsc::channel();
            let resume_thread = thread::spawn(move || {
                start_control.resume_if_not_cancelled(|| {
                    resume_entered_tx
                        .send(())
                        .expect("report entry into resume critical section");
                    allow_resume_rx
                        .recv()
                        .expect("release resume critical section");
                    Ok(())
                })
            });
            resume_entered_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("resumer entered its serialized start operation");

            let cancel_control = Arc::clone(&control);
            let (cancel_attempted_tx, cancel_attempted_rx) = mpsc::channel();
            let cancel_thread = thread::spawn(move || {
                cancel_attempted_tx
                    .send(())
                    .expect("report cancellation attempt");
                cancel_control.request_cancel();
            });
            cancel_attempted_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("cancellation thread reached the mutex");
            assert!(matches!(
                control.state.try_lock(),
                Err(std::sync::TryLockError::WouldBlock)
            ));

            allow_resume_tx
                .send(())
                .expect("allow serialized resume to complete");
            assert!(
                resume_thread
                    .join()
                    .expect("join resumer")
                    .expect("resolve start/cancel ordering")
            );
            cancel_thread.join().expect("join cancellation thread");
            assert!(control.is_cancel_requested());
        }

        struct BlockingFakeStdin {
            first_write_started: Option<Sender<()>>,
            release_first_write: Receiver<()>,
            blocked_once: bool,
        }

        impl Write for BlockingFakeStdin {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                if !self.blocked_once {
                    self.blocked_once = true;
                    if let Some(started) = self.first_write_started.take() {
                        let _ = started.send(());
                    }
                    self.release_first_write.recv().map_err(|_| {
                        io::Error::new(io::ErrorKind::BrokenPipe, "test writer released")
                    })?;
                }
                Ok(bytes.len())
            }

            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }

        #[test]
        fn password_write_runs_on_a_worker_while_control_can_continue() {
            let (started_tx, started_rx) = mpsc::channel();
            let (release_tx, release_rx) = mpsc::channel();
            let stdin = BlockingFakeStdin {
                first_write_started: Some(started_tx),
                release_first_write: release_rx,
                blocked_once: false,
            };

            let writer = spawn_password_writer(
                stdin,
                Arc::new(Zeroizing::new("fake-only-password".to_owned())),
            );
            started_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("worker reaches the blocking stdin write");
            assert!(!writer.is_finished());

            release_tx.send(()).expect("release fake stdin write");
            assert!(writer.join().expect("join password writer").is_ok());
        }

        fn prompt_timeout_config() -> BackupRestoreProcessConfig {
            BackupRestoreProcessConfig {
                execution_timeout: Duration::from_secs(2),
                password_prompt_timeout: Duration::from_millis(300),
            }
        }

        fn no_newline_prompt_config() -> BackupRestoreProcessConfig {
            BackupRestoreProcessConfig {
                execution_timeout: Duration::from_secs(3),
                password_prompt_timeout: Duration::from_secs(1),
            }
        }

        #[test]
        fn all_detected_oracle_utilities_are_available_from_path() {
            let directory = super::TempDir::new();
            for name in ["exp.exe", "imp.exe", "expdp.exe", "impdp.exe"] {
                std::fs::write(directory.path().join(name), []).expect("create fake utility file");
            }

            let tools = discover_oracle_tools_from_paths([directory.path().to_path_buf()]);

            for tool in tools {
                assert!(tool.available);
                assert!(tool.path.is_some());
            }
        }

        #[test]
        fn prompt_banner_mapping_is_explicit_for_each_oracle_utility() {
            assert_eq!(
                expected_prompt_banner(OracleUtilityKind::Exp),
                b"Export: Release"
            );
            assert_eq!(
                expected_prompt_banner(OracleUtilityKind::Expdp),
                b"Export: Release"
            );
            assert_eq!(
                expected_prompt_banner(OracleUtilityKind::Imp),
                b"Import: Release"
            );
            assert_eq!(
                expected_prompt_banner(OracleUtilityKind::Impdp),
                b"Import: Release"
            );
            assert_eq!(OracleUtilityKind::from_executable_name("unknown.exe"), None);
        }

        #[test]
        fn rejects_a_password_inside_the_typed_command_before_starting_any_process() {
            let mut command = fake_command("fake_child_prompt_entry");
            command.arguments.push(OsString::from(FAKE_PASSWORD));
            let tool_availability = fake_tool_availability(&command, OracleUtilityKind::Exp);
            let transcript_directory = super::TempDir::new();
            let request = BackupRestoreProcessRequest::new(
                command,
                BackupRestoreProcessPassword::new(FAKE_PASSWORD.to_owned()),
                FAKE_USERNAME.to_owned(),
                standard_config(),
                &tool_availability,
                transcript_directory.path(),
            );

            let result = BackupRestoreProcessRunner::run(
                request,
                Arc::new(ProcessStartControl::new()),
                Arc::new(|_| {}),
            );

            assert!(matches!(
                result,
                Err(BackupRestoreProcessError::PasswordIncludedInArguments)
            ));
        }

        #[test]
        fn does_not_spawn_a_child_when_cancellation_was_already_requested() {
            let transcript_directory = super::TempDir::new();
            let request = fake_request(
                "fake_child_prompt_entry",
                OracleUtilityKind::Exp,
                standard_config(),
                transcript_directory.path(),
            );
            let control = Arc::new(ProcessStartControl::new());
            control.request_cancel();

            let result = BackupRestoreProcessRunner::run(
                request,
                control,
                Arc::new(|_| panic!("cancelled-before-start must not emit process events")),
            );

            assert!(matches!(
                result,
                Err(BackupRestoreProcessError::CancelledBeforeStart)
            ));
        }

        fn fake_read_password() -> String {
            let mut password = String::new();
            std::io::stdin()
                .read_line(&mut password)
                .expect("read test password from redirected stdin");
            while matches!(password.chars().last(), Some('\n' | '\r')) {
                password.pop();
            }
            password
        }

        fn fake_count_extra_input_lines() -> usize {
            let mut remaining = String::new();
            std::io::stdin()
                .read_to_string(&mut remaining)
                .expect("read remaining fake stdin until the runner closes it");
            remaining.lines().count()
        }

        fn enter_password_and_emit_fake_echo() {
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\nPassword:\n")
                .expect("write fake password prompt");
            stdout.flush().expect("flush fake password prompt");
            drop(stdout);

            let password = fake_read_password();
            if password == FAKE_PASSWORD {
                let extra_lines = fake_count_extra_input_lines();
                let mut stdout = std::io::stdout().lock();
                stdout
                    .write_all(b"\nFAKE-AUTH-OK\n")
                    .expect("write fake authentication marker");
                writeln!(stdout, "FAKE-INPUT-LINES={}", 1 + extra_lines)
                    .expect("write fake input-line count");
                stdout
                    .write_all(password.as_bytes())
                    .expect("simulate a child echo for the redaction test");
                stdout.write_all(b"\n").expect("finish fake echo line");
                stdout.flush().expect("flush fake child output");
                std::process::exit(0);
            }

            std::process::exit(41);
        }

        fn enter_password_and_emit_partial_fake_echo() {
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\n")
                .expect("write fake password prompt");
            stdout.flush().expect("flush fake password prompt");
            drop(stdout);

            let password = fake_read_password();
            if password == FAKE_PASSWORD {
                let mut stdout = std::io::stdout().lock();
                stdout
                    .write_all(b"\nFAKE-OUTPUT-BEFORE-PREFIX\nPARTIAL=")
                    .expect("write fake output before the partial echo");
                stdout
                    .write_all(FAKE_SECRET_PREFIX.as_bytes())
                    .expect("write only a prefix of the fake password");
                stdout.flush().expect("flush fake partial echo");
                std::process::exit(0);
            }

            std::process::exit(41);
        }

        fn emit_nonprefix_following_fake_echo() {
            std::io::stdout()
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\n")
                .expect("write fake redactor prompt");
            std::io::stdout()
                .flush()
                .expect("flush fake redactor prompt");
            if fake_read_password() != REDACTOR_TEST_PASSWORD {
                std::process::exit(41);
            }

            std::io::stdout()
                .write_all(b"\nFAKE-OUTPUT: ZXQ7X")
                .expect("write partial secret prefix followed by safe byte");
            std::io::stdout()
                .flush()
                .expect("flush partial secret echo");
            std::process::exit(0);
        }

        fn emit_split_nonprefix_fake_echo() {
            std::io::stdout()
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\n")
                .expect("write fake redactor prompt");
            std::io::stdout()
                .flush()
                .expect("flush fake redactor prompt");
            if fake_read_password() != REDACTOR_TEST_PASSWORD {
                std::process::exit(41);
            }

            let safe_prefix = vec![b'A'; 24 * 1024];
            let mut stdout = std::io::stdout();
            stdout
                .write_all(&safe_prefix)
                .expect("write safe output before split echo");
            stdout
                .write_all(b"FAKE-SPLIT: ZXQ")
                .expect("write first portion of split secret prefix");
            stdout.flush().expect("flush first split portion");
            thread::sleep(Duration::from_millis(100));
            stdout
                .write_all(b"7X")
                .expect("write non-secret continuation after split prefix");
            stdout.flush().expect("flush second split portion");
            std::process::exit(0);
        }

        fn emit_prompt_lines_then_wait_for_input(lines: &[u8]) {
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(lines)
                .expect("write fake diagnostic output");
            stdout.flush().expect("flush fake diagnostic output");
            drop(stdout);

            let password = fake_read_password();
            if !password.is_empty() {
                std::io::stdout()
                    .write_all(b"FAKE-PASSWORD-RECEIVED\n")
                    .expect("write fake password-received marker");
                std::process::exit(0);
            }

            wait_without_prompt();
        }

        fn emit_candidate_prompt_waiting_for_confirmation() {
            std::io::stdout()
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:")
                .expect("write fake no-newline prompt candidate");
            std::io::stdout()
                .flush()
                .expect("flush fake no-newline prompt candidate");
            thread::sleep(Duration::from_millis(250));
            if fake_read_password() == FAKE_PASSWORD {
                std::io::stdout()
                    .write_all(b"\nFAKE-PASSWORD-RECEIVED\n")
                    .expect("write fake password-received marker");
                std::process::exit(0);
            }
            std::process::exit(41);
        }

        fn emit_candidate_prompt_then_extra_text() {
            std::io::stdout()
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:")
                .expect("write fake split prompt candidate");
            std::io::stdout()
                .flush()
                .expect("flush fake split prompt candidate");
            thread::sleep(Duration::from_millis(50));
            std::io::stdout()
                .write_all(b" extra\n")
                .expect("write fake prompt continuation");
            std::io::stdout()
                .flush()
                .expect("flush fake prompt continuation");
            if !fake_read_password().is_empty() {
                std::io::stdout()
                    .write_all(b"FAKE-PASSWORD-RECEIVED\n")
                    .expect("write unexpected password-received marker");
                std::process::exit(0);
            }
            wait_without_prompt();
        }

        fn announce_prompt_and_exit_later_without_reading_stdin() {
            std::io::stdout()
                .write_all(b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\n")
                .expect("write fake prompt for the non-reading child");
            std::io::stdout()
                .flush()
                .expect("flush fake prompt for the non-reading child");
            thread::sleep(Duration::from_secs(3));
        }

        fn emit_large_fake_output() {
            const OUTPUT_BYTES: usize = 3 * 1024 * 1024;
            let stdout_payload = vec![b'P'; OUTPUT_BYTES];
            let stderr_payload = vec![b'E'; OUTPUT_BYTES];
            let mut stdout = std::io::stdout();
            stdout
                .write_all(&stdout_payload)
                .expect("write fake stdout payload");
            stdout
                .write_all(&[0xff, 0x80, 0xfe])
                .expect("write arbitrary invalid UTF-8 bytes");
            stdout
                .write_all(b"\nFAKE-SECRET-ECHO=")
                .expect("write fake full-echo marker");
            stdout
                .write_all(FAKE_PASSWORD.as_bytes())
                .expect("write fake full echoed password");
            stdout
                .write_all(b"\nFAKE-PARTIAL-ECHO=")
                .expect("write fake partial-echo marker");
            stdout
                .write_all(FAKE_SECRET_PREFIX.as_bytes())
                .expect("write only a prefix of the fake password");
            stdout.flush().expect("flush fake stdout transcript");
            std::io::stderr()
                .write_all(&stderr_payload)
                .expect("write fake stderr payload");
            std::process::exit(0);
        }

        fn emit_fake_error_and_exit() {
            std::io::stderr()
                .write_all(b"FAKE-ERR: simulated utility failure\n")
                .expect("write fake error output");
            std::io::stdout()
                .write_all(b"FAKE-PROGRESS: 2 objects processed\n")
                .expect("write fake progress output");
            std::process::exit(23);
        }

        fn wait_without_prompt() {
            loop {
                thread::sleep(Duration::from_secs(60));
            }
        }

        fn announce_and_wait_for_cancel() {
            std::io::stdout()
                .write_all(b"CANCEL_READY\n")
                .expect("write fake cancellation readiness marker");
            std::io::stdout()
                .flush()
                .expect("flush cancellation marker");
            wait_without_prompt();
        }

        fn spawn_descendant_then_wait() {
            let executable = std::env::current_exe().expect("get current test executable");
            let descendant = Command::new(executable)
                .args([
                    OsString::from("--exact"),
                    OsString::from(format!("{TEST_PREFIX}fake_child_descendant_entry")),
                    OsString::from("--ignored"),
                    OsString::from("--nocapture"),
                    OsString::from("--test-threads=1"),
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .expect("spawn fake descendant in the inherited Windows job");
            let marker = format!("DESCENDANT_PID={}\nTREE_CANCEL_READY\n", descendant.id());
            drop(descendant);

            std::io::stdout()
                .write_all(marker.as_bytes())
                .expect("write fake descendant PID and cancellation marker");
            std::io::stdout()
                .flush()
                .expect("flush fake descendant marker");
            wait_without_prompt();
        }

        fn assert_process_is_signaled(process_id: u32) {
            // SAFETY: OpenProcess is called only for the test-owned fake descendant PID.
            let process = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, process_id) };
            if process.is_null() {
                // SAFETY: GetLastError reads the calling thread's last Win32 error.
                let error = unsafe { GetLastError() };
                assert_eq!(
                    error, ERROR_INVALID_PARAMETER,
                    "opening the fake descendant failed for an unexpected reason"
                );
                return;
            }

            // SAFETY: `process` is an open process handle with PROCESS_SYNCHRONIZE access.
            let wait_result = unsafe { WaitForSingleObject(process, 2_000) };
            // SAFETY: The test owns this handle and closes it once after waiting.
            unsafe { CloseHandle(process) };
            assert_eq!(
                wait_result, WAIT_OBJECT_0,
                "fake descendant is still running"
            );
        }

        #[test]
        fn sends_password_only_after_prompt_and_redacts_a_child_echo() {
            let captured = Arc::new(Mutex::new(Vec::new()));
            let event_output = Arc::clone(&captured);
            let prompt_observed = Arc::new(AtomicBool::new(false));
            let password_event_count = Arc::new(AtomicUsize::new(0));
            let prompt_event = Arc::clone(&prompt_observed);
            let password_event = Arc::clone(&password_event_count);
            let result = run_fake(
                "fake_child_prompt_entry",
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                move |event| match event.kind {
                    BackupRestoreProcessEventKind::Output { bytes, .. } => {
                        event_output
                            .lock()
                            .expect("lock event output")
                            .extend(bytes);
                    }
                    BackupRestoreProcessEventKind::PasswordPromptDetected => {
                        prompt_event.store(true, Ordering::SeqCst);
                    }
                    BackupRestoreProcessEventKind::PasswordSent => {
                        password_event.fetch_add(1, Ordering::SeqCst);
                    }
                    _ => {}
                },
            );

            assert_eq!(
                result.exit_code,
                Some(0),
                "password_sent={}, stop_reason={:?}, stdout={}, stderr={}",
                result.password_sent,
                result.stop_reason,
                String::from_utf8_lossy(&result.output.stdout),
                String::from_utf8_lossy(&result.output.stderr)
            );
            assert!(result.password_sent);
            assert!(prompt_observed.load(Ordering::SeqCst));
            assert_eq!(password_event_count.load(Ordering::SeqCst), 1);
            let output = [
                result.output.stdout.as_slice(),
                result.output.stderr.as_slice(),
            ]
            .concat();
            assert!(
                output
                    .windows(b"FAKE-AUTH-OK".len())
                    .any(|window| window == b"FAKE-AUTH-OK")
            );
            assert!(
                output
                    .windows(b"FAKE-INPUT-LINES=1".len())
                    .any(|window| window == b"FAKE-INPUT-LINES=1")
            );
            assert!(
                !output
                    .windows(FAKE_PASSWORD.len())
                    .any(|window| window == FAKE_PASSWORD.as_bytes()),
                "child echo must be redacted before it reaches the result"
            );
            let event_output = captured.lock().expect("lock captured event output");
            assert!(
                !event_output
                    .windows(FAKE_PASSWORD.len())
                    .any(|window| window == FAKE_PASSWORD.as_bytes()),
                "child echo must be redacted before it reaches events"
            );
        }

        #[test]
        fn redacts_a_partial_secret_suffix_on_stream_end_from_events_and_result() {
            let captured_events = Arc::new(Mutex::new(Vec::new()));
            let output_from_event = Arc::clone(&captured_events);
            let result = run_fake(
                "fake_child_partial_echo_entry",
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                move |event| {
                    if let BackupRestoreProcessEventKind::Output { bytes, .. } = event.kind {
                        output_from_event
                            .lock()
                            .expect("lock event output")
                            .extend(bytes);
                    }
                },
            );

            assert_eq!(result.exit_code, Some(0));
            assert!(result.password_sent);
            assert!(
                result
                    .output
                    .stdout
                    .windows(b"FAKE-OUTPUT-BEFORE-PREFIX".len())
                    .any(|window| window == b"FAKE-OUTPUT-BEFORE-PREFIX")
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(FAKE_SECRET_PREFIX.len())
                    .any(|window| window == FAKE_SECRET_PREFIX.as_bytes()),
                "a trailing partial password echo must not reach the result"
            );
            let captured_events = captured_events.lock().expect("lock captured event output");
            assert!(
                !captured_events
                    .windows(FAKE_SECRET_PREFIX.len())
                    .any(|window| window == FAKE_SECRET_PREFIX.as_bytes()),
                "a trailing partial password echo must not reach events"
            );
        }

        #[test]
        fn redacts_secret_prefix_before_nonsecret_suffix_in_preview_event_and_transcript() {
            let transcript_directory = super::TempDir::new();
            let captured_events = Arc::new(Mutex::new(Vec::new()));
            let events = Arc::clone(&captured_events);
            let result = run_fake_with_password_in_directory(
                "fake_child_redactor_nonprefix_entry",
                REDACTOR_TEST_PASSWORD.to_owned(),
                transcript_directory.path(),
                move |event| {
                    if let BackupRestoreProcessEventKind::Output { bytes, .. } = event.kind {
                        events.lock().expect("lock output events").extend(bytes);
                    }
                },
            );
            let transcript = std::fs::read(&result.output.stdout_transcript_path)
                .expect("read redacted stdout transcript");
            let events = captured_events
                .lock()
                .expect("lock collected output events");
            for output in [
                result.output.stdout.as_slice(),
                events.as_slice(),
                transcript.as_slice(),
            ] {
                assert!(!contains_bytes(output, b"ZXQ7"));
                assert!(contains_bytes(output, b"[REDACTED]X"));
                assert!(contains_bytes(output, b"FAKE-OUTPUT: "));
            }
        }

        #[test]
        fn redacts_secret_prefix_split_across_reads_and_preserves_following_bytes() {
            let transcript_directory = super::TempDir::new();
            let captured_events = Arc::new(Mutex::new(Vec::new()));
            let events = Arc::clone(&captured_events);
            let result = run_fake_with_password_in_directory(
                "fake_child_redactor_split_entry",
                REDACTOR_TEST_PASSWORD.to_owned(),
                transcript_directory.path(),
                move |event| {
                    if let BackupRestoreProcessEventKind::Output { bytes, .. } = event.kind {
                        events.lock().expect("lock output events").extend(bytes);
                    }
                },
            );
            let transcript = std::fs::read(&result.output.stdout_transcript_path)
                .expect("read redacted split-prefix transcript");
            let events = captured_events
                .lock()
                .expect("lock collected output events");
            for output in [
                result.output.stdout.as_slice(),
                events.as_slice(),
                transcript.as_slice(),
            ] {
                assert!(!contains_bytes(output, b"ZXQ7"));
                assert!(contains_bytes(output, b"[REDACTED]X"));
                assert!(contains_bytes(output, b"FAKE-SPLIT: "));
            }
        }

        #[test]
        fn diagnostic_password_substring_without_banner_does_not_send_password() {
            let result = run_fake(
                "fake_child_false_prompt_entry",
                prompt_timeout_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(!result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(b"FAKE-PASSWORD-RECEIVED".len())
                    .any(|window| window == b"FAKE-PASSWORD-RECEIVED")
            );
        }

        #[test]
        fn unexpected_line_after_banner_closes_prompt_window() {
            let result = run_fake(
                "fake_child_intervening_prompt_entry",
                prompt_timeout_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(!result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(b"FAKE-PASSWORD-RECEIVED".len())
                    .any(|window| window == b"FAKE-PASSWORD-RECEIVED")
            );
        }

        #[test]
        fn exact_final_password_prompt_without_newline_is_supported() {
            let result = run_fake(
                "fake_child_prompt_no_newline_entry",
                no_newline_prompt_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(result.password_sent);
            assert_eq!(result.exit_code, Some(0));
            assert!(
                result
                    .output
                    .stdout
                    .windows(b"FAKE-PASSWORD-RECEIVED".len())
                    .any(|window| window == b"FAKE-PASSWORD-RECEIVED")
            );
        }

        #[test]
        fn classic_real_banner_follow_lines_and_trailing_space_prompt_sends_password() {
            let result = run_fake_as(
                "fake_child_classic_real_sequence_entry",
                OracleUtilityKind::Exp,
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(
                result.password_sent,
                "debug stop={:?} runtime={:?} exit={:?} stdout={:?} stderr={:?}",
                result.stop_reason,
                result.runtime_error,
                result.exit_code,
                String::from_utf8_lossy(&result.output.stdout),
                String::from_utf8_lossy(&result.output.stderr)
            );
            assert_eq!(result.exit_code, Some(0));
            assert!(
                result
                    .output
                    .stdout
                    .windows(b"FAKE-AUTH-OK".len())
                    .any(|window| window == b"FAKE-AUTH-OK")
            );
        }

        #[test]
        fn datapump_username_then_password_real_sequence_sends_both() {
            let result = run_fake_as(
                "fake_child_datapump_sequence_entry",
                OracleUtilityKind::Expdp,
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(
                result.password_sent,
                "debug stop={:?} runtime={:?} exit={:?} stdout={:?} stderr={:?}",
                result.stop_reason,
                result.runtime_error,
                result.exit_code,
                String::from_utf8_lossy(&result.output.stdout),
                String::from_utf8_lossy(&result.output.stderr)
            );
            assert_eq!(result.exit_code, Some(0));
            assert!(
                result
                    .output
                    .stdout
                    .windows(b"FAKE-AUTH-OK".len())
                    .any(|window| window == b"FAKE-AUTH-OK")
            );
        }

        #[test]
        fn classic_invalid_password_reprompt_fails_fast_with_oracle_diagnostic() {
            let started = Instant::now();
            let result = run_fake_as(
                "fake_child_classic_invalid_reprompt_entry",
                OracleUtilityKind::Exp,
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::RunnerFailure)
            );
            assert!(
                started.elapsed() < Duration::from_millis(4500),
                "elapsed={:?}",
                started.elapsed()
            );
            assert!(
                result
                    .output
                    .stderr
                    .windows(b"ORA-01017".len())
                    .any(|window| window == b"ORA-01017")
            );
        }

        #[test]
        fn datapump_invalid_password_reprompt_fails_fast_with_oracle_diagnostic() {
            let started = Instant::now();
            let result = run_fake_as(
                "fake_child_datapump_invalid_reprompt_entry",
                OracleUtilityKind::Expdp,
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::RunnerFailure)
            );
            assert!(
                started.elapsed() < Duration::from_millis(4500),
                "elapsed={:?}",
                started.elapsed()
            );
            assert!(
                result
                    .output
                    .stderr
                    .windows(b"ORA-01017".len())
                    .any(|window| window == b"ORA-01017")
            );
        }

        #[test]
        fn prompt_prefix_with_trailing_text_is_not_accepted_without_newline() {
            let result = run_fake(
                "fake_child_prompt_with_extra_text_entry",
                prompt_timeout_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(!result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
        }

        #[test]
        fn no_newline_candidate_is_invalidated_by_later_extra_bytes() {
            let result = run_fake(
                "fake_child_split_extra_no_newline_entry",
                prompt_timeout_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(!result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(b"FAKE-PASSWORD-RECEIVED".len())
                    .any(|window| window == b"FAKE-PASSWORD-RECEIVED")
            );
        }

        #[test]
        fn export_banner_is_not_accepted_for_an_import_utility() {
            let result = run_fake_as(
                "fake_child_incompatible_banner_entry",
                OracleUtilityKind::Imp,
                prompt_timeout_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(!result.password_sent);
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(b"FAKE-PASSWORD-RECEIVED".len())
                    .any(|window| window == b"FAKE-PASSWORD-RECEIVED")
            );
        }

        #[test]
        fn blocked_password_write_does_not_block_execution_timeout_polling() {
            let password = "Q".repeat(4096);
            let started = Instant::now();
            let result = run_fake_with_password(
                "fake_child_no_stdin_read_entry",
                password,
                BackupRestoreProcessConfig {
                    execution_timeout: Duration::from_millis(300),
                    password_prompt_timeout: Duration::from_secs(2),
                },
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert!(
                started.elapsed() < Duration::from_millis(2500),
                "elapsed={:?}, stop={:?}, termination={:?}",
                started.elapsed(),
                result.stop_reason,
                result.local_termination
            );
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::ExecutionTimeout)
            );
            assert!(result.local_termination.client_process_reaped);
        }

        #[test]
        fn blocked_password_write_does_not_block_cancellation_polling() {
            let cancellation = Arc::new(ProcessStartControl::new());
            let cancellation_after_prompt = Arc::clone(&cancellation);
            let started = Instant::now();
            let result = run_fake_with_password(
                "fake_child_no_stdin_read_entry",
                "Q".repeat(4096),
                BackupRestoreProcessConfig {
                    execution_timeout: Duration::from_secs(3),
                    password_prompt_timeout: Duration::from_secs(2),
                },
                cancellation,
                move |event| {
                    if matches!(
                        event.kind,
                        BackupRestoreProcessEventKind::PasswordPromptDetected
                    ) {
                        let cancellation = Arc::clone(&cancellation_after_prompt);
                        thread::spawn(move || {
                            thread::sleep(Duration::from_millis(100));
                            cancellation.request_cancel();
                        });
                    }
                },
            );

            assert!(started.elapsed() < Duration::from_millis(2500));
            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop)
            );
            assert!(result.local_termination.client_process_reaped);
        }

        #[test]
        fn large_output_has_bounded_preview_and_complete_redacted_transcripts() {
            const OUTPUT_BYTES: usize = 3 * 1024 * 1024;
            let transcript_directory = super::TempDir::new();
            let request = fake_request(
                "fake_child_large_output_entry",
                OracleUtilityKind::Exp,
                standard_config(),
                transcript_directory.path(),
            );
            let result = BackupRestoreProcessRunner::run(
                request,
                Arc::new(ProcessStartControl::new()),
                Arc::new(|_| {}),
            )
            .expect("run fake child that writes large output");

            assert_eq!(result.exit_code, Some(0));
            assert!(result.output.stdout_truncated);
            assert!(result.output.stderr_truncated);
            assert_eq!(
                result.output.stdout.len(),
                super::super::MAX_OUTPUT_PREVIEW_BYTES
            );
            assert_eq!(
                result.output.stderr.len(),
                super::super::MAX_OUTPUT_PREVIEW_BYTES
            );
            assert!(result.output.stdout_transcript_complete);
            assert!(result.output.stderr_transcript_complete);
            let stdout_transcript = std::fs::read(&result.output.stdout_transcript_path)
                .expect("read complete stdout transcript");
            let stderr_transcript = std::fs::read(&result.output.stderr_transcript_path)
                .expect("read complete stderr transcript");
            assert!(
                stdout_transcript
                    .windows(OUTPUT_BYTES)
                    .any(|window| { window.iter().all(|byte| *byte == b'P') })
            );
            assert!(
                stderr_transcript
                    .windows(OUTPUT_BYTES)
                    .any(|window| { window.iter().all(|byte| *byte == b'E') })
            );
            assert!(
                stdout_transcript
                    .windows(3)
                    .any(|window| window == [0xff, 0x80, 0xfe])
            );
            assert!(
                stdout_transcript
                    .windows(3)
                    .any(|window| window == [0xff, 0x80, 0xfe])
            );
            assert!(
                !stdout_transcript
                    .windows(FAKE_PASSWORD.len())
                    .any(|window| window == FAKE_PASSWORD.as_bytes()),
                "full password echo must not reach the transcript"
            );
            assert!(
                !stdout_transcript
                    .windows(FAKE_SECRET_PREFIX.len())
                    .any(|window| window == FAKE_SECRET_PREFIX.as_bytes()),
                "partial password echo must not reach the transcript"
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(FAKE_PASSWORD.len())
                    .any(|window| window == FAKE_PASSWORD.as_bytes())
            );
            assert!(
                !result
                    .output
                    .stdout
                    .windows(FAKE_SECRET_PREFIX.len())
                    .any(|window| window == FAKE_SECRET_PREFIX.as_bytes())
            );
            assert!(
                stdout_transcript
                    .windows(b"FAKE-SECRET-ECHO=".len())
                    .any(|window| window == b"FAKE-SECRET-ECHO=")
            );
            assert!(
                stdout_transcript
                    .windows(b"FAKE-PARTIAL-ECHO=".len())
                    .any(|window| window == b"FAKE-PARTIAL-ECHO=")
            );
        }

        #[test]
        fn slow_event_consumer_drops_output_events_without_growing_backlog() {
            let first_output = Arc::new(AtomicBool::new(true));
            let slow_once = Arc::clone(&first_output);
            let result = run_fake(
                "fake_child_large_output_entry",
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                move |event| {
                    if matches!(event.kind, BackupRestoreProcessEventKind::Output { .. })
                        && slow_once.swap(false, Ordering::SeqCst)
                    {
                        thread::sleep(Duration::from_millis(300));
                    }
                },
            );

            assert!(result.output_events_dropped);
        }

        #[test]
        fn preserves_error_output_and_nonzero_exit_code() {
            let result = run_fake(
                "fake_child_error_entry",
                standard_config(),
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert_eq!(result.exit_code, Some(23));
            assert!(
                result
                    .output
                    .stderr
                    .windows(b"FAKE-ERR: simulated utility failure".len())
                    .any(|window| { window == b"FAKE-ERR: simulated utility failure" }),
                "stderr preview was: {}",
                String::from_utf8_lossy(&result.output.stderr)
            );
            assert!(
                result
                    .output
                    .stdout
                    .windows(b"FAKE-PROGRESS: 2 objects processed".len())
                    .any(|window| window == b"FAKE-PROGRESS: 2 objects processed")
            );
        }

        #[test]
        fn execution_timeout_terminates_and_reaps_the_local_process() {
            let result = run_fake(
                "fake_child_timeout_entry",
                BackupRestoreProcessConfig {
                    execution_timeout: Duration::from_millis(300),
                    password_prompt_timeout: Duration::from_secs(2),
                },
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::ExecutionTimeout)
            );
            assert!(!result.password_sent);
            assert!(result.local_termination.job_object_assigned);
            assert!(result.local_termination.terminate_job_object_succeeded);
            assert!(result.local_termination.client_process_reaped);
        }

        #[test]
        fn prompt_timeout_does_not_send_password_and_reaps_local_process() {
            let result = run_fake(
                "fake_child_timeout_entry",
                BackupRestoreProcessConfig {
                    execution_timeout: Duration::from_secs(3),
                    password_prompt_timeout: Duration::from_millis(300),
                },
                Arc::new(ProcessStartControl::new()),
                |_| {},
            );

            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::PasswordPromptTimeout)
            );
            assert!(!result.password_sent);
            assert!(result.local_termination.client_process_reaped);
        }

        #[test]
        fn caller_cancellation_terminates_the_local_job_without_classifying_oracle_state() {
            let cancellation = Arc::new(ProcessStartControl::new());
            let cancel_from_event = Arc::clone(&cancellation);
            let result = run_fake(
                "fake_child_cancel_entry",
                standard_config(),
                cancellation,
                move |event| {
                    if let BackupRestoreProcessEventKind::Output {
                        stream: BackupRestoreProcessStream::Stdout,
                        bytes,
                    } = event.kind
                        && bytes
                            .windows(b"CANCEL_READY".len())
                            .any(|window| window == b"CANCEL_READY")
                    {
                        cancel_from_event.request_cancel();
                    }
                },
            );

            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop)
            );
            assert!(result.local_termination.terminate_job_object_succeeded);
            assert!(result.local_termination.client_process_reaped);
        }

        #[test]
        fn local_job_cancellation_also_terminates_fake_descendants() {
            let cancellation = Arc::new(ProcessStartControl::new());
            let cancel_from_event = Arc::clone(&cancellation);
            let result = run_fake(
                "fake_child_tree_cancel_entry",
                standard_config(),
                cancellation,
                move |event| {
                    if let BackupRestoreProcessEventKind::Output {
                        stream: BackupRestoreProcessStream::Stdout,
                        bytes,
                    } = event.kind
                        && bytes
                            .windows(b"TREE_CANCEL_READY".len())
                            .any(|window| window == b"TREE_CANCEL_READY")
                    {
                        cancel_from_event.request_cancel();
                    }
                },
            );

            assert_eq!(
                result.stop_reason,
                Some(BackupRestoreProcessStopReason::CallerRequestedLocalStop)
            );
            assert!(result.local_termination.terminate_job_object_succeeded);
            let descendant_id = result
                .output
                .stdout
                .split(|byte| *byte == b'\n')
                .find_map(|line| {
                    std::str::from_utf8(line)
                        .ok()?
                        .split_once("DESCENDANT_PID=")?
                        .1
                        .parse::<u32>()
                        .ok()
                })
                .unwrap_or_else(|| {
                    panic!(
                        "fake child reports the descendant PID; output was: {}",
                        String::from_utf8_lossy(&result.output.stdout)
                    )
                });
            assert_process_is_signaled(descendant_id);
        }

        fn terminate_harness_stdout_line() {
            // The libtest harness prints `test <name> ... ` (no newline) to the
            // child's stdout before fake helpers run; terminate that line so
            // the prompt starts a clean line, as on the real tools' stdout.
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\n")
                .expect("terminate harness stdout line");
            stdout.flush().expect("flush harness stdout line");
        }

        fn enter_password_real_classic_sequence() {
            terminate_harness_stdout_line();
            // Shape captured from the real exp.exe 19.3 output: banner block on
            // stderr, then `Password: ` (trailing space, no newline) on stdout.
            // The leading `\n` only terminates the test-harness stdout line.
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 17:52:33 2026\r\n\
                      Version 19.3.0.0.0\r\n\r\n\
                      Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\r\n",
                )
                .expect("write real classic banner block");
            stderr.flush().expect("flush real classic banner block");
            drop(stderr);
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nPassword: ")
                .expect("write real classic password prompt");
            stdout.flush().expect("flush real classic password prompt");
            drop(stdout);

            let password = fake_read_password();
            if password == FAKE_PASSWORD {
                std::io::stdout()
                    .write_all(b"\nFAKE-AUTH-OK\n")
                    .expect("write fake auth marker");
                std::process::exit(0);
            }
            std::process::exit(41);
        }

        fn enter_datapump_username_then_password() {
            terminate_harness_stdout_line();
            // Shape captured from the real expdp.exe 19.3 output: banner block,
            // `UDE-00002` and `Username: ` on stderr, then `Password: ` on stdout.
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 17:51:19 2026\r\n\
                      Version 19.3.0.0.0\r\n\r\n\
                      Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\
                      UDE-00002: invalid username or password\r\n\r\nUsername: ",
                )
                .expect("write real datapump username prompt");
            stderr.flush().expect("flush datapump username prompt");
            drop(stderr);

            let username = fake_read_password();
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nPassword: ")
                .expect("write datapump password prompt");
            stdout.flush().expect("flush datapump password prompt");
            drop(stdout);

            let password = fake_read_password();
            if username == FAKE_USERNAME && password == FAKE_PASSWORD {
                std::io::stdout()
                    .write_all(b"\nFAKE-AUTH-OK\n")
                    .expect("write fake auth marker");
                std::process::exit(0);
            }
            std::process::exit(41);
        }

        fn enter_classic_invalid_password_then_reprompt() {
            terminate_harness_stdout_line();
            // Real exp.exe with a wrong password: `EXP-00056`/`ORA-01017` on
            // stderr, then a fresh `Username: ` prompt and it waits for input.
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 17:52:33 2026\r\n\
                      Version 19.3.0.0.0\r\n\r\n\
                      Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\r\n",
                )
                .expect("write classic invalid banner block");
            stderr.flush().expect("flush classic invalid banner block");
            drop(stderr);
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nPassword: ")
                .expect("write classic invalid password prompt");
            stdout
                .flush()
                .expect("flush classic invalid password prompt");
            drop(stdout);
            let _password = fake_read_password();
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nEXP-00056: ORACLE error 1017 encountered\r\n\
                      ORA-01017: invalid username/password; logon denied\r\nUsername: ",
                )
                .expect("write classic invalid reprompt");
            stderr.flush().expect("flush classic invalid reprompt");
            drop(stderr);
            wait_without_prompt();
        }

        fn enter_datapump_invalid_password_then_reprompt() {
            terminate_harness_stdout_line();
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nExport: Release 19.0.0.0.0 - Production on Tue Dec 8 17:51:19 2026\r\n\
                      Version 19.3.0.0.0\r\n\r\n\
                      Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.\r\n\
                      UDE-00002: invalid username or password\r\n\r\nUsername: ",
                )
                .expect("write datapump invalid username prompt");
            stderr
                .flush()
                .expect("flush datapump invalid username prompt");
            drop(stderr);
            let _username = fake_read_password();
            let mut stdout = std::io::stdout().lock();
            stdout
                .write_all(b"\nPassword: ")
                .expect("write datapump invalid password prompt");
            stdout
                .flush()
                .expect("flush datapump invalid password prompt");
            drop(stdout);
            let _password = fake_read_password();
            let mut stderr = std::io::stderr().lock();
            stderr
                .write_all(
                    b"\r\nUDE-01017: operation generated ORACLE error 1017\r\n\
                      ORA-01017: invalid username/password; logon denied\r\n\r\nUsername: ",
                )
                .expect("write datapump invalid reprompt");
            stderr.flush().expect("flush datapump invalid reprompt");
            drop(stderr);
            wait_without_prompt();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_classic_real_sequence_entry() {
            enter_password_real_classic_sequence();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_classic_invalid_reprompt_entry() {
            enter_classic_invalid_password_then_reprompt();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_datapump_invalid_reprompt_entry() {
            enter_datapump_invalid_password_then_reprompt();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_datapump_sequence_entry() {
            enter_datapump_username_then_password();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_prompt_entry() {
            enter_password_and_emit_fake_echo();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_partial_echo_entry() {
            enter_password_and_emit_partial_fake_echo();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_redactor_nonprefix_entry() {
            emit_nonprefix_following_fake_echo();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_redactor_split_entry() {
            emit_split_nonprefix_fake_echo();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_false_prompt_entry() {
            emit_prompt_lines_then_wait_for_input(
                b"ORA diagnostic mentions Password: but is not a prompt\n",
            );
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_intervening_prompt_entry() {
            emit_prompt_lines_then_wait_for_input(
                b"\nExport: Release 19.0.0.0.0 - Production\n\
                  NOTICE: intermediate output\n\
                  Password:\n",
            );
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_prompt_no_newline_entry() {
            emit_candidate_prompt_waiting_for_confirmation();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_prompt_with_extra_text_entry() {
            emit_prompt_lines_then_wait_for_input(
                b"\nExport: Release 19.0.0.0.0 - Production\nPassword: extra text\n",
            );
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_split_extra_no_newline_entry() {
            emit_candidate_prompt_then_extra_text();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_incompatible_banner_entry() {
            emit_prompt_lines_then_wait_for_input(
                b"\nExport: Release 19.0.0.0.0 - Production\nPassword:\n",
            );
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_no_stdin_read_entry() {
            announce_prompt_and_exit_later_without_reading_stdin();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_large_output_entry() {
            emit_large_fake_output();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_error_entry() {
            emit_fake_error_and_exit();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_timeout_entry() {
            wait_without_prompt();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_cancel_entry() {
            announce_and_wait_for_cancel();
        }

        #[test]
        #[ignore = "fake child entry point; run only from process-runner tests"]
        fn fake_child_tree_cancel_entry() {
            spawn_descendant_then_wait();
        }

        #[test]
        #[ignore = "fake descendant entry point; run only from process-runner tests"]
        fn fake_child_descendant_entry() {
            wait_without_prompt();
        }
    }
}
