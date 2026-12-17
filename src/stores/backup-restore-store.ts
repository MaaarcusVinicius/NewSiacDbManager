import { create } from "zustand";
import {
  cancelBackupRestoreJob,
  dismissBackupRestoreJob,
  getBackupRestoreCapabilities,
  listBackupRestoreJobs,
  startBackupRestoreJob,
  type BackupRestoreCapabilities,
  type BackupRestoreJobSnapshot,
  type StartBackupRestoreJobRequest,
} from "@/infrastructure/tauri/commands";
import {
  listenBackupRestoreJobEvent,
  type BackupRestoreJobEventPayload,
} from "@/infrastructure/tauri/events";

interface BackupRestoreState {
  jobsById: Record<string, BackupRestoreJobSnapshot>;
  jobOrder: string[];
  capabilities: BackupRestoreCapabilities | null;
  capabilitiesLoaded: boolean;
  hydrated: boolean;
  listening: boolean;
  hydrate: () => Promise<void>;
  loadCapabilities: () => Promise<void>;
  startJob: (request: StartBackupRestoreJobRequest) => Promise<BackupRestoreJobSnapshot>;
  cancelJob: (jobId: string) => Promise<void>;
  dismissJob: (jobId: string) => Promise<void>;
  applyEvent: (event: BackupRestoreJobEventPayload) => void;
  beginListening: () => Promise<void>;
}

function jobIdSequence(jobId: string): number {
  const match = /-(\d+)$/.exec(jobId);
  return match ? Number(match[1]) : 0;
}

/** Newest attempts first: 3rd attempt on top, then 2nd, then 1st. */
function sortJobIds(jobsById: Record<string, BackupRestoreJobSnapshot>): string[] {
  return Object.values(jobsById)
    .sort(
      (a, b) =>
        b.startedAtUnixMs - a.startedAtUnixMs ||
        jobIdSequence(b.jobId) - jobIdSequence(a.jobId) ||
        b.jobId.localeCompare(a.jobId),
    )
    .map((job) => job.jobId);
}

function mergeSnapshot(
  current: BackupRestoreJobSnapshot | undefined,
  incoming: BackupRestoreJobSnapshot,
): BackupRestoreJobSnapshot {
  if (!current || incoming.sequence >= current.sequence) return incoming;
  return current;
}

function fromEvent(
  current: BackupRestoreJobSnapshot | undefined,
  event: BackupRestoreJobEventPayload,
): BackupRestoreJobSnapshot | undefined {
  if (!current) {
    return undefined;
  }
  if (event.sequence < current.sequence) return current;
  return {
    ...current,
    state: event.state,
    sequence: event.sequence,
    stage: event.stage,
    safeOutput: event.safeOutput ?? current.safeOutput ?? null,
    diagnostic: event.diagnostic ?? current.diagnostic ?? null,
    progressPercent: event.progressPercent ?? current.progressPercent ?? null,
    finishedAtUnixMs:
      event.state === "success" ||
      event.state === "completed_with_warnings" ||
      event.state === "failed" ||
      event.state === "cancelled_confirmed"
        ? event.timestampUnixMs
        : current.finishedAtUnixMs ?? null,
  };
}

let unlistenBackupRestore: (() => void) | null = null;
let hydrateInFlight: Promise<void> | null = null;

export const useBackupRestoreStore = create<BackupRestoreState>((set, get) => ({
  jobsById: {},
  jobOrder: [],
  capabilities: null,
  capabilitiesLoaded: false,
  hydrated: false,
  listening: false,

  hydrate: async () => {
    if (hydrateInFlight) {
      return hydrateInFlight;
    }
    hydrateInFlight = (async () => {
      const jobs = await listBackupRestoreJobs();
      set((state) => {
        const jobsById = { ...state.jobsById };
        for (const job of jobs) {
          jobsById[job.jobId] = mergeSnapshot(jobsById[job.jobId], job);
        }
        return { jobsById, jobOrder: sortJobIds(jobsById), hydrated: true };
      });
    })();
    try {
      await hydrateInFlight;
    } finally {
      hydrateInFlight = null;
    }
  },

  loadCapabilities: async () => {
    const capabilities = await getBackupRestoreCapabilities();
    set({ capabilities, capabilitiesLoaded: true });
  },

  startJob: async (request) => {
    const response = await startBackupRestoreJob(request);
    set((state) => {
      const jobsById = {
        ...state.jobsById,
        [response.snapshot.jobId]: mergeSnapshot(
          state.jobsById[response.snapshot.jobId],
          response.snapshot,
        ),
      };
      return { jobsById, jobOrder: sortJobIds(jobsById) };
    });
    return response.snapshot;
  },

  cancelJob: async (jobId) => {
    const snapshot = await cancelBackupRestoreJob(jobId);
    set((state) => {
      const jobsById = { ...state.jobsById, [snapshot.jobId]: mergeSnapshot(state.jobsById[snapshot.jobId], snapshot) };
      return { jobsById, jobOrder: sortJobIds(jobsById) };
    });
  },

  dismissJob: async (jobId) => {
    await dismissBackupRestoreJob(jobId);
    set((state) => {
      if (!state.jobsById[jobId]) return state;
      const jobsById = { ...state.jobsById };
      delete jobsById[jobId];
      return {
        jobsById,
        jobOrder: state.jobOrder.filter((entry) => entry !== jobId),
      };
    });
  },

  applyEvent: (event) => {
    if (!get().jobsById[event.jobId]) {
      // Unknown job (event raced ahead of the start response): rehydrate from
      // the backend instead of silently dropping the event's job.
      void get().hydrate().catch(() => undefined);
    }
    set((state) => {
      const current = state.jobsById[event.jobId];
      if (!current) {
        return state;
      }
      const next = fromEvent(current, event);
      if (!next || next === current) return state;
      const jobsById = { ...state.jobsById, [event.jobId]: next };
      return { jobsById, jobOrder: sortJobIds(jobsById) };
    });
  },

  beginListening: async () => {
    if (get().listening || unlistenBackupRestore) return;
    // Only mark listening after the subscription succeeds, so a failed
    // attempt can be retried instead of sticking forever.
    unlistenBackupRestore = await listenBackupRestoreJobEvent((event) => {
      get().applyEvent(event);
    });
    set({ listening: true });
    if (!get().hydrated) {
      await get().hydrate().catch(() => undefined);
    }
  },
}));

export function resetBackupRestoreStoreForTests() {
  if (unlistenBackupRestore) {
    unlistenBackupRestore();
    unlistenBackupRestore = null;
  }
  hydrateInFlight = null;
  useBackupRestoreStore.setState({
    jobsById: {},
    jobOrder: [],
    capabilities: null,
    capabilitiesLoaded: false,
    hydrated: false,
    listening: false,
  });
}
