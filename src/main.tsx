import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { AppProviders } from "@/app/providers";
import { ToastViewport } from "@/components/ui/toast";
import { JobLogWindow } from "@/features/backup-restore/JobLogWindow";
import { initializeFontPreference } from "@/features/appearance/font-preferences";
import { initializeThemePreference } from "@/features/appearance/theme-preferences";
import "@/styles/index.css";

initializeThemePreference();
initializeFontPreference();

// Detached job-log windows (issue #14) reuse this same entry point with
// `?view=job-log&jobId=...`; the main window has no query string.
const entryParams = new URLSearchParams(window.location.search);
const jobLogJobId =
  entryParams.get("view") === "job-log" ? entryParams.get("jobId") : null;

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("The application root element was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <AppProviders>
      {jobLogJobId ? (
        <>
          <JobLogWindow jobId={jobLogJobId} />
          <ToastViewport />
        </>
      ) : (
        <App />
      )}
    </AppProviders>
  </StrictMode>,
);
