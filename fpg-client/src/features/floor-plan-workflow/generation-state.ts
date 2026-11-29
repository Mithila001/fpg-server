import type { FloorPlanJobStatus, FloorPlanResult, GenerationConnectionState, GenerationJobDescriptor, GenerationSseEvent, GenerationPreview, GenerationTimelineEntry } from "../../types";

export type GenerationViewState = "idle" | FloorPlanJobStatus["state"] | "expired";
export interface GenerationStatistics {
  evaluated: number;
  rejected: number;
  candidateFailures: number;
  accepted: number;
  attempts: number;
  finishedAttempts: number;
  eligibleAttempts: number;
  failedAttempts: number;
  bestCandidateScore: number | null;
  lastCandidateScore: number | null;
}
const initialStatistics: GenerationStatistics = {
  evaluated: 0, rejected: 0, candidateFailures: 0, accepted: 0, attempts: 0,
  finishedAttempts: 0, eligibleAttempts: 0, failedAttempts: 0, bestCandidateScore: null, lastCandidateScore: null,
};
export interface GenerationRunState {
  view: GenerationViewState; descriptor: GenerationJobDescriptor | null; connection: GenerationConnectionState;
  lastSequence: number; lastEventTimestamp: string | null; message: string; stage: string | null; trialNumber: number | null;
  candidateNumber: number | null; attemptNumber: number | null; bestPlan: FloorPlanResult | null;
  status: FloorPlanJobStatus | null; timeline: GenerationTimelineEntry[]; warning: string | null;
  statistics: GenerationStatistics;
  preview: GenerationPreview | null;
}
export const initialGenerationState: GenerationRunState = {
  view: "idle", descriptor: null, connection: "idle", lastSequence: 0, lastEventTimestamp: null, message: "", stage: null,
  trialNumber: null, candidateNumber: null, attemptNumber: null, bestPlan: null, status: null, timeline: [], warning: null,
  statistics: initialStatistics, preview: null,
};
const terminal = new Set(["completed", "failed", "cancelled"]);
const statusMessage = (status: FloorPlanJobStatus): string => {
  if (status.error) return status.error.message;
  if (status.state === "cancelled") return "Generation was cancelled.";
  if (status.state === "failed") return "Generation failed.";
  if (status.state === "completed") return status.outcome === "ideal_plan_found" ? "Ideal plan found." :
    status.outcome === "best_plan_returned" ? "Best available plan returned." : "No floor plan was found.";
  if (status.state === "cancellation_requested") return "Stopping generation…";
  return status.state === "queued" ? "Waiting in the generation queue…" : "Generating floor plans…";
};
const stageLabels: Record<string, string> = {
  configuration: "Preparing configuration", preprocessing: "Preparing room requirements",
  candidate_search: "Exploring room layouts", candidate_circulation: "Checking circulation",
  candidate_specification: "Preparing candidate constraints", candidate_scoring: "Evaluating candidate",
  initial: "Solving room geometry", refinement: "Refining room geometry", refinement_a: "Refining room geometry",
  post_processing: "Improving room shapes", openings: "Placing doors and windows", scoring: "Evaluating floor plan",
};
const eventMessage = (event: GenerationSseEvent): string => {
  switch (event.eventType) {
    case "job.queued": return "Waiting in the generation queue…";
    case "job.started": return "Generation started.";
    case "job.cancellation_requested": return "Stopping generation…";
    case "candidate.started": return "Exploring a new candidate.";
    case "candidate.evaluated": return event.candidateStatus === "completed" ? "Candidate evaluated." :
      event.candidateStatus === "rejected" ? "Candidate rejected. Exploring alternatives." : "Candidate evaluation failed.";
    case "candidate.preview": return event.preview?.kind === "candidate" && event.preview.phase === "accepted" ? "Selected candidate layout." : "Exploring room positions.";
    case "attempt.preview": return "Stage geometry available.";
    case "candidate.accepted": return event.acceptanceReason === "fallback" ? "Trying the best remaining candidate." : "Promising candidate selected.";
    case "attempt.started": return "Starting a solver attempt.";
    case "attempt.finished": return event.passedCritical ? "Attempt passed critical checks." : "Attempt did not pass critical checks.";
    case "attempt.failed": return "Attempt unsuccessful. Searching for alternatives.";
    case "best_plan.updated": return "A better eligible plan was found.";
    case "job.finished": return event.snapshot ? statusMessage(event.snapshot) : "Generation finished.";
    default: return stageLabels[event.stage ?? ""] ?? (event.stage ?? "Processing").replaceAll("_", " ");
  }
};
const updateStatistics = (stats: GenerationStatistics, event: GenerationSseEvent): GenerationStatistics => {
  switch (event.eventType) {
    case "candidate.evaluated": return {
      ...stats, evaluated: stats.evaluated + 1,
      rejected: stats.rejected + Number(event.candidateStatus === "rejected"),
      candidateFailures: stats.candidateFailures + Number(event.candidateStatus === "failed"),
      lastCandidateScore: event.score,
      bestCandidateScore: event.candidateStatus === "completed" && event.score !== null
        ? Math.max(stats.bestCandidateScore ?? event.score, event.score) : stats.bestCandidateScore,
    };
    case "candidate.accepted": return { ...stats, accepted: stats.accepted + 1 };
    case "attempt.started": return { ...stats, attempts: stats.attempts + 1 };
    case "attempt.finished": return { ...stats, finishedAttempts: stats.finishedAttempts + 1,
      eligibleAttempts: stats.eligibleAttempts + Number(event.passedCritical === true) };
    case "attempt.failed": return { ...stats, failedAttempts: stats.failedAttempts + 1 };
    default: return stats;
  }
};
const nextPreview = (current: GenerationPreview | null, event: GenerationSseEvent): GenerationPreview | null => {
  if (event.preview) return event.preview;
  switch (event.eventType) {
    case "candidate.started": return current?.kind === "candidate" && current.phase === "search" ? current : null;
    case "candidate.evaluated": return current?.kind === "candidate" && current.trialNumber === event.trialNumber
      ? { ...current, rejected: event.candidateStatus !== "completed" } : current;
    case "candidate.accepted": return null;
    case "attempt.started": return current?.kind === "candidate" && current.phase === "accepted" && current.trialNumber === event.candidateNumber ? current : null;
    case "attempt.failed":
    case "attempt.finished":
    case "best_plan.updated":
    case "job.finished":
    case "job.cancellation_requested": return null;
    default: return current;
  }
};
export type GenerationAction =
  | { type: "job_created"; descriptor: GenerationJobDescriptor }
  | { type: "connection"; connection: GenerationConnectionState }
  | { type: "event"; event: GenerationSseEvent }
  | { type: "status"; status: FloorPlanJobStatus }
  | { type: "expired"; message: string }
  | { type: "reset" };
export const generationReducer = (state: GenerationRunState, action: GenerationAction): GenerationRunState => {
  switch (action.type) {
    case "reset": return initialGenerationState;
    case "connection": return { ...state, connection: terminal.has(state.view) || state.view === "expired" ? "closed" : action.connection };
    case "expired": return { ...state, view: "expired", connection: "closed", descriptor: null, warning: action.message, message: action.message, preview: null };
    case "job_created": return { ...initialGenerationState, view: action.descriptor.state, descriptor: action.descriptor, connection: "connecting", message: "Waiting in the generation queue…" };
    case "status": {
      const status = action.status;
      if (state.descriptor?.jobId !== status.jobId ||
          (terminal.has(state.view) && !terminal.has(status.state)) ||
          (state.status && status.updatedAt < state.status.updatedAt) ||
          (state.lastEventTimestamp && status.updatedAt < state.lastEventTimestamp)) return state;
      return { ...state, status, view: status.state, bestPlan: status.bestPlan ?? state.bestPlan,
        connection: terminal.has(status.state) ? "closed" : state.connection,
        preview: terminal.has(status.state) || status.state === "cancellation_requested" ? null : state.preview,
        message: terminal.has(status.state) || status.state !== state.view ? statusMessage(status) : state.message };
    }
    case "event": {
      const event = action.event;
      if (event.jobId !== state.descriptor?.jobId || event.sequence !== state.lastSequence + 1) return state;
      const historical = terminal.has(state.view) || !!(state.status && event.timestamp < state.status.updatedAt);
      const view = historical ? state.view : event.eventType === "job.queued" ? "queued" :
        event.eventType === "job.started" ? "running" : event.eventType === "job.cancellation_requested" ? "cancellation_requested" : state.view;
      const stage = event.eventType === "candidate.started" ? "candidate_search" :
        event.eventType === "attempt.started" ? "initial" : event.stage ?? state.stage;
      const next: GenerationRunState = { ...state, view, lastSequence: event.sequence, lastEventTimestamp: event.timestamp,
        stage, trialNumber: event.trialNumber ?? state.trialNumber,
        candidateNumber: event.eventType === "candidate.started" ? null : event.candidateNumber ?? state.candidateNumber,
        attemptNumber: event.eventType === "candidate.started" || event.eventType === "candidate.accepted" ? null : event.attemptNumber ?? state.attemptNumber,
        bestPlan: event.result && (!state.bestPlan || event.result.score > state.bestPlan.score) ? event.result : state.bestPlan,
        warning: historical ? state.warning : event.eventType === "candidate.started" || event.eventType === "attempt.started" || event.eventType === "best_plan.updated" ? null : event.error?.message ?? state.warning,
        message: terminal.has(state.view) ? state.message : eventMessage(event),
        statistics: updateStatistics(state.statistics, event),
        preview: terminal.has(state.view) || view === "cancellation_requested" ? null : nextPreview(state.preview, event),
        timeline: [...state.timeline, { sequence: event.sequence, eventType: event.eventType, timestamp: event.timestamp }].slice(-150) };
      return event.snapshot ? generationReducer(next, { type: "status", status: event.snapshot }) : next;
    }
  }
};
const STORAGE_KEY = "fpg.current-run.v3";
export const loadPersistedGeneration = (): GenerationRunState | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY); if (!value) return null;
    const parsed = JSON.parse(value) as GenerationRunState;
    if (!Number.isSafeInteger(parsed.lastSequence) || parsed.lastSequence < 0 || !parsed.descriptor?.jobId) return null;
    if (parsed.statistics) return { ...parsed, preview: parsed.preview ?? null };
    // Rebuild counters by replaying the retained event history for an active pre-upgrade job.
    return { ...parsed, preview: null, statistics: initialStatistics, lastSequence: terminal.has(parsed.view) ? parsed.lastSequence : 0,
      timeline: terminal.has(parsed.view) ? parsed.timeline : [], lastEventTimestamp: null };
  } catch { return null; }
};
export const persistGeneration = (state: GenerationRunState): void => {
  try { if (state.view === "idle") localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* Storage may be unavailable. */ }
};
