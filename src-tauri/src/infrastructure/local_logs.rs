use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use serde::Serialize;
use thiserror::Error;

pub const MAX_LOG_FILES: usize = 8;
pub const MAX_LOG_TAIL_BYTES: u64 = 16 * 1024;
pub const MAX_LOG_TAIL_LINES: usize = 200;

const APP_LOG_FILE: &str = "new-siac-db-manager.log";
const ALLOWED_AUDIT_LOG_FILES: &[&str] = &[
    "agenda-audit.jsonl",
    "backup-restore-audit.jsonl",
    "company-operations-audit.jsonl",
    "dba-audit.jsonl",
    "financial-audit.jsonl",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLogFile {
    pub name: String,
    pub modified_at_unix_ms: Option<u64>,
    pub size_bytes: u64,
    pub truncated: bool,
    pub content: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLogsSnapshot {
    pub files: Vec<LocalLogFile>,
}

#[derive(Debug, Error)]
pub enum LocalLogsError {
    #[error("could not read the local log directory")]
    ReadDirectoryFailed,
}

struct LogCandidate {
    name: String,
    path: PathBuf,
    size_bytes: u64,
    modified_at_unix_ms: Option<u64>,
}

fn is_allowed_log_file(name: &str) -> bool {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name == "." || name == ".." {
        return false;
    }

    if ALLOWED_AUDIT_LOG_FILES.contains(&name) {
        return true;
    }

    name == APP_LOG_FILE
        || name
            .strip_prefix(APP_LOG_FILE)
            .is_some_and(|suffix| suffix.starts_with('.'))
}

fn read_log_tail(
    path: &Path,
    size_bytes: u64,
    max_bytes: u64,
    max_lines: usize,
) -> std::io::Result<(String, bool)> {
    let mut file = File::open(path)?;
    let truncated_by_bytes = size_bytes > max_bytes;
    if truncated_by_bytes {
        file.seek(SeekFrom::Start(size_bytes - max_bytes))?;
    }

    let mut buffer = Vec::new();
    (&mut file).take(max_bytes).read_to_end(&mut buffer)?;
    let text = String::from_utf8_lossy(&buffer);
    let content = if truncated_by_bytes {
        match text.find('\n') {
            Some(index) => &text[index + 1..],
            None => "",
        }
    } else {
        &text
    };

    let lines = content.lines().collect::<Vec<_>>();
    let (kept_lines, truncated_by_lines) = if lines.len() > max_lines {
        (&lines[lines.len() - max_lines..], true)
    } else {
        (&lines[..], false)
    };

    Ok((
        kept_lines.join("\n"),
        truncated_by_bytes || truncated_by_lines,
    ))
}

/// Reads the tail of the most recently modified, non-empty application logs
/// and audit files inside the backend-owned log directory. Only whitelisted
/// file names are considered; no path is accepted from the caller.
pub fn read_local_logs(log_dir: &Path) -> Result<LocalLogsSnapshot, LocalLogsError> {
    let entries = match std::fs::read_dir(log_dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(LocalLogsSnapshot { files: Vec::new() });
        }
        Err(_) => return Err(LocalLogsError::ReadDirectoryFailed),
    };

    let mut candidates = Vec::new();
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !is_allowed_log_file(&name) {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if !metadata.is_file() || metadata.len() == 0 {
            continue;
        }

        let modified_at_unix_ms = metadata
            .modified()
            .ok()
            .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
            .map(|duration| u64::try_from(duration.as_millis()).unwrap_or(u64::MAX));
        candidates.push(LogCandidate {
            name,
            path: entry.path(),
            size_bytes: metadata.len(),
            modified_at_unix_ms,
        });
    }

    candidates.sort_by(|left, right| {
        right
            .modified_at_unix_ms
            .cmp(&left.modified_at_unix_ms)
            .then_with(|| left.name.cmp(&right.name))
    });

    let mut files = Vec::new();
    for candidate in candidates.into_iter().take(MAX_LOG_FILES) {
        let Ok((content, truncated)) = read_log_tail(
            &candidate.path,
            candidate.size_bytes,
            MAX_LOG_TAIL_BYTES,
            MAX_LOG_TAIL_LINES,
        ) else {
            continue;
        };
        files.push(LocalLogFile {
            name: candidate.name,
            modified_at_unix_ms: candidate.modified_at_unix_ms,
            size_bytes: candidate.size_bytes,
            truncated,
            content,
        });
    }

    Ok(LocalLogsSnapshot { files })
}

#[cfg(test)]
mod tests {
    use std::{
        fs,
        path::{Path, PathBuf},
        sync::atomic::{AtomicU64, Ordering},
        time::{Duration, SystemTime, UNIX_EPOCH},
    };

    use super::{
        MAX_LOG_FILES, MAX_LOG_TAIL_BYTES, MAX_LOG_TAIL_LINES, is_allowed_log_file, read_local_logs,
    };

    static TEST_DIRECTORY_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TestLogDirectory {
        path: PathBuf,
    }

    impl TestLogDirectory {
        fn new() -> Self {
            let suffix = TEST_DIRECTORY_COUNTER.fetch_add(1, Ordering::Relaxed);
            let timestamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "new-siac-local-logs-{}-{timestamp}-{suffix}",
                std::process::id()
            ));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }

        fn path(&self) -> &Path {
            &self.path
        }

        fn write(&self, name: &str, content: &str) -> PathBuf {
            let path = self.path.join(name);
            fs::write(&path, content).unwrap();
            path
        }
    }

    impl Drop for TestLogDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn whitelist_accepts_app_logs_and_known_audit_files_only() {
        for allowed in [
            "new-siac-db-manager.log",
            "new-siac-db-manager.log.2026-12-16",
            "dba-audit.jsonl",
            "financial-audit.jsonl",
            "company-operations-audit.jsonl",
            "backup-restore-audit.jsonl",
            "agenda-audit.jsonl",
        ] {
            assert!(
                is_allowed_log_file(allowed),
                "expected {allowed} to be allowed"
            );
        }

        for rejected in [
            "",
            ".",
            "..",
            "../dba-audit.jsonl",
            r"..\dba-audit.jsonl",
            "dba-audit.jsonl.bak",
            "dba-audit.jsonl.tmp",
            "new-siac-db-manager.sqlite3",
            "new-siac-db-manager.log-copy",
            "backup-restore-1.stderr.transcript",
            "evil.log",
        ] {
            assert!(
                !is_allowed_log_file(rejected),
                "expected {rejected:?} to be rejected"
            );
        }
    }

    #[test]
    fn reads_only_allowed_non_empty_files_sorted_by_modification() {
        let directory = TestLogDirectory::new();
        let older = directory.write("dba-audit.jsonl", "{\"action\":\"drop_user\"}\n");
        let newer = directory.write(
            "new-siac-db-manager.log.2026-12-16",
            "{\"code\":\"DBA_DROP_FAILED\"}\n",
        );
        directory.write("ignored.log", "should not appear\n");
        directory.write("empty-audit.jsonl", "");
        fs::create_dir(directory.path().join("financial-audit.jsonl")).unwrap();

        let older_time = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let newer_time = UNIX_EPOCH + Duration::from_secs(1_700_000_100);
        fs::File::options()
            .write(true)
            .open(&older)
            .unwrap()
            .set_modified(older_time)
            .unwrap();
        fs::File::options()
            .write(true)
            .open(&newer)
            .unwrap()
            .set_modified(newer_time)
            .unwrap();

        let snapshot = read_local_logs(directory.path()).unwrap();

        assert_eq!(snapshot.files.len(), 2);
        assert_eq!(snapshot.files[0].name, "new-siac-db-manager.log.2026-12-16");
        assert_eq!(snapshot.files[0].content, "{\"code\":\"DBA_DROP_FAILED\"}");
        assert!(!snapshot.files[0].truncated);
        assert_eq!(snapshot.files[1].name, "dba-audit.jsonl");
        assert_eq!(snapshot.files[1].content, "{\"action\":\"drop_user\"}");
        assert!(
            snapshot.files[0].modified_at_unix_ms.unwrap()
                > snapshot.files[1].modified_at_unix_ms.unwrap()
        );
    }

    #[test]
    fn limits_large_files_to_the_tail_on_line_boundaries() {
        let directory = TestLogDirectory::new();
        let mut content = String::new();
        for index in 0..4000 {
            content.push_str(&format!("log-line-{index:05}-abcdefghij\n"));
        }
        directory.write("dba-audit.jsonl", &content);

        let snapshot = read_local_logs(directory.path()).unwrap();
        let file = &snapshot.files[0];

        assert!(file.truncated);
        assert!(file.size_bytes > MAX_LOG_TAIL_BYTES);
        assert!(file.content.len() <= MAX_LOG_TAIL_BYTES as usize);
        assert!(file.content.starts_with("log-line-"));
        assert!(file.content.ends_with("log-line-03999-abcdefghij"));
        assert!(!file.content.contains("\n\n"));
    }

    #[test]
    fn limits_line_count_when_many_short_lines_exist() {
        let directory = TestLogDirectory::new();
        let content = (0..(MAX_LOG_TAIL_LINES + 25))
            .map(|index| format!("{index}\n"))
            .collect::<String>();
        directory.write("dba-audit.jsonl", &content);

        let snapshot = read_local_logs(directory.path()).unwrap();
        let file = &snapshot.files[0];

        assert!(file.truncated);
        assert_eq!(file.content.lines().count(), MAX_LOG_TAIL_LINES);
        assert_eq!(file.content.lines().next(), Some("25"));
        assert_eq!(
            file.content.lines().last(),
            Some((MAX_LOG_TAIL_LINES + 24).to_string().as_str())
        );
    }

    #[test]
    fn caps_the_number_of_returned_files() {
        let directory = TestLogDirectory::new();
        for index in 0..(MAX_LOG_FILES + 3) {
            directory.write(
                &format!("new-siac-db-manager.log.2026-12-{:02}", index + 1),
                &format!("log {index}\n"),
            );
        }

        let snapshot = read_local_logs(directory.path()).unwrap();

        assert_eq!(snapshot.files.len(), MAX_LOG_FILES);
    }

    #[test]
    fn missing_directory_returns_an_empty_snapshot() {
        let directory = TestLogDirectory::new();
        let missing = directory.path().join("missing");

        let snapshot = read_local_logs(&missing).unwrap();

        assert!(snapshot.files.is_empty());
    }
}
