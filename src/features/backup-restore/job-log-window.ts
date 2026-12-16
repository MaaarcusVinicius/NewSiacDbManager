/**
 * Opening the job log as a detached Tauri window (issue #14).
 *
 * The log used to be a modal `<dialog>`, which blocked the main window and
 * pinned the log to a small fixed size. A separate, non-modal, freely
 * resizable `WebviewWindow` keeps the log loose from the main window: the
 * user keeps operating the app while following the job, and can drag the
 * borders to any size. There is intentionally no `parent`: an owned window
 * on Windows stays above its owner, hides when the owner is minimized and
 * is destroyed with it — the opposite of "solto do projeto".
 */

export const JOB_LOG_WINDOW_WIDTH = 1180;
export const JOB_LOG_WINDOW_HEIGHT = 760;
export const JOB_LOG_WINDOW_MIN_WIDTH = 640;
export const JOB_LOG_WINDOW_MIN_HEIGHT = 420;

export interface JobLogWindowOptions {
  url: string;
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  resizable: boolean;
  center: boolean;
  preventOverflow: boolean;
  focus: boolean;
}

/** Tauri labels accept only `a-zA-Z-/:_`; job ids are sanitized defensively. */
export function jobLogWindowLabel(jobId: string): string {
  const safe = jobId.replace(/[^a-zA-Z0-9_-]/g, "-");
  return `job-log-${safe || "job"}`;
}

export function buildJobLogWindowOptions(jobId: string): JobLogWindowOptions {
  return {
    url: `index.html?view=job-log&jobId=${encodeURIComponent(jobId)}`,
    title: `Log do job ${jobId}`,
    // Comfortable reading size relative to the 1440x960 main window; the
    // user can then resize freely (resizable, minimum only, no maximum).
    width: JOB_LOG_WINDOW_WIDTH,
    height: JOB_LOG_WINDOW_HEIGHT,
    minWidth: JOB_LOG_WINDOW_MIN_WIDTH,
    minHeight: JOB_LOG_WINDOW_MIN_HEIGHT,
    resizable: true,
    center: true,
    preventOverflow: true,
    focus: true,
  };
}

/** Minimal surface of `WebviewWindow` used here (real API or a test fake). */
export interface JobLogWindowHandle {
  once: (event: string, handler: (event: unknown) => void) => unknown;
  unminimize: () => Promise<void>;
  setFocus: () => Promise<void>;
}

export interface JobLogWindowApi {
  WebviewWindow: {
    new (label: string, options: JobLogWindowOptions): JobLogWindowHandle;
    getByLabel: (label: string) => Promise<JobLogWindowHandle | null>;
  };
}

type JobLogWindowLoader = () => Promise<JobLogWindowApi>;

const loadTauriWindowApi: JobLogWindowLoader = async () => {
  // Outside a Tauri webview (plain browser dev, jsdom) `invoke` has no
  // backend and the created/error events would never fire; fail fast so
  // the caller opens the inline fallback panel instead of hanging.
  if (
    typeof window === "undefined" ||
    !("__TAURI_INTERNALS__" in window)
  ) {
    throw new Error("Tauri window API unavailable");
  }
  const mod = await import("@tauri-apps/api/webviewWindow");
  return mod as unknown as JobLogWindowApi;
};

/**
 * Opens (or focuses, when already open) the detached log window for a job.
 * Resolves `false` when Tauri windows are unavailable (plain browser dev,
 * jsdom tests, missing permission) so the caller can fall back to an inline
 * non-modal panel — never back to a blocking modal dialog.
 */
export async function openJobLogWindow(
  jobId: string,
  loadApi: JobLogWindowLoader = loadTauriWindowApi,
): Promise<boolean> {
  try {
    const { WebviewWindow } = await loadApi();
    const label = jobLogWindowLabel(jobId);

    const existing = await WebviewWindow.getByLabel(label).catch(() => null);
    if (existing) {
      await existing.unminimize().catch(() => undefined);
      await existing.setFocus().catch(() => undefined);
      return true;
    }

    const win = new WebviewWindow(label, buildJobLogWindowOptions(jobId));
    return await new Promise<boolean>((resolve) => {
      win.once("tauri://created", () => resolve(true));
      win.once("tauri://error", () => resolve(false));
    });
  } catch {
    return false;
  }
}
