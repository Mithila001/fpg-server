import type { FloorPlanJobStatus, FloorPlanResult, GenerationConnectionState, GenerationJobDescriptor, GenerationSseEvent, GenerationTimelineEntry } from "../../types";

export type GenerationViewState = "idle" | FloorPlanJobStatus["state"] | "expired";
export interface GenerationRunState {
  view: GenerationViewState; descriptor: GenerationJobDescriptor | null; connection: GenerationConnectionState;
  lastSequence: number; lastEventTimestamp: string | null; message: string; stage: string | null; trialNumber: number | null;
  candidateNumber: number | null; attemptNumber: number | null; bestPlan: FloorPlanResult | null;
  status: FloorPlanJobStatus | null; timeline: GenerationTimelineEntry[]; warning: string | null;
}
export const initialGenerationState: GenerationRunState = {
  view: "idle", descriptor: null, connection: "idle", lastSequence: 0, lastEventTimestamp: null, message: "", stage: null,
  trialNumber: null, candidateNumber: null, attemptNumber: null, bestPlan: null, status: null, timeline: [], warning: null,
};
const terminal = new Set(["completed", "failed", "cancelled"]);
const statusMessage = (status: FloorPlanJobStatus): string => {
  if (status.error) return status.error.message;
  if (status.state === "cancelled") return "Generation was cancelled.";
  if (status.state === "failed") return "Generation failed.";
  if (status.state === "completed") return status.outcome === "ideal_plan_found" ? "Ideal plan found." :
    status.outcome === "best_plan_returned" ? "Best available plan returned." : "No floor plan was found.";
  if (status.state === "cancellation_requested") return "Stopping generation?";
  return status.state === "queued" ? "Waiting in the generation queue?" : "Generating floor plans?";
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
    case "connection": return { ...state, connection: action.connection };
    case "expired": return { ...state, view: "expired", connection: "closed", descriptor: null, warning: action.message, message: action.message };
    case "job_created": return { ...initialGenerationState, view: action.descriptor.state, descriptor: action.descriptor, connection: "connecting", message: "Waiting in the generation queue?" };
    case "status": {
      const status = action.status;
      if (state.descriptor?.jobId !== status.jobId || (state.status && status.updatedAt < state.status.updatedAt) || (state.lastEventTimestamp && status.updatedAt < state.lastEventTimestamp)) return state;
      return { ...state, status, view: status.state, bestPlan: status.bestPlan ?? state.bestPlan,
        connection: terminal.has(status.state) ? "closed" : state.connection, message: statusMessage(status) };
    }
    case "event": {
      const event = action.event;
      if (event.jobId !== state.descriptor?.jobId || event.sequence <= state.lastSequence) return state;
      const view = state.status && event.timestamp < state.status.updatedAt ? state.view : event.eventType === "job.queued" ? "queued" : event.eventType === "job.started" ? "running" :
        event.eventType === "job.cancellation_requested" ? "cancellation_requested" : state.view;
      const next: GenerationRunState = { ...state, view, lastSequence: event.sequence, lastEventTimestamp: event.timestamp,
        stage: event.stage ?? state.stage, trialNumber: event.trialNumber ?? state.trialNumber,
        candidateNumber: event.candidateNumber ?? state.candidateNumber, attemptNumber: event.attemptNumber ?? state.attemptNumber,
        bestPlan: state.status && event.timestamp < state.status.updatedAt ? state.bestPlan : event.result ?? state.bestPlan, warning: event.error?.message ?? state.warning,
        message: event.eventType.replaceAll(".", " ").replaceAll("_", " "),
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
    return Number.isSafeInteger(parsed.lastSequence) && parsed.lastSequence >= 0 && parsed.descriptor?.jobId ? parsed : null;
  } catch { return null; }
};
export const persistGeneration = (state: GenerationRunState): void => {
  try { if (state.view === "idle") localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* Storage may be unavailable. */ }
};
