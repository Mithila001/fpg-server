import type { Point, Polygon } from "./geometry";
import type { ProjectLength } from "./measurement";
import type { components } from "../service/openapi.generated";

export const ROOM_TYPES = [
  "bedroom", "bathroom", "attached_bathroom", "living_room", "kitchen",
  "dining_room", "hallway", "veranda", "garage",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export interface FloorLimits { maxWidth: ProjectLength; maxLength: ProjectLength }
export interface GenerationRoom {
  roomType: RoomType;
  id?: string | null;
  name?: string | null;
  requestedSize?: string | null;
}
export interface FloorPlanGenerationRequest {
  floorLimits: FloorLimits;
  aspectRatio: number | string;
  rooms: GenerationRoom[];
}

export const ROOM_ROLES = ["standard", "solver_placeholder"] as const;
export type RoomRole = (typeof ROOM_ROLES)[number];
export interface RoomMetadata { sourceRoomIds: string[]; appliedTransformations: string[] }
export interface FloorPlanRoom {
  id: string; roomType: string; name: string; boundary: Polygon; role: RoomRole;
  parentRoomId: string | null; metadata: RoomMetadata;
}
export const OPENING_TYPES = ["door", "window"] as const;
export type OpeningType = (typeof OPENING_TYPES)[number];
export const OPENING_PURPOSES = ["room_connection", "main_entrance", "secondary_entrance", "daylight"] as const;
export type OpeningPurpose = (typeof OPENING_PURPOSES)[number];
export interface FloorPlanOpening {
  id: string; openingType: OpeningType; purpose: string; start: Point; end: Point;
  connectedRoomIds: string[];
}
export interface FloorPlan {
  boundary: Polygon; rooms: FloorPlanRoom[]; openings: FloorPlanOpening[];
  identityRedirects: Record<string, string>; appliedTransformations: string[];
}

export interface FloorPlanResult {
  floorPlan: FloorPlan; score: number; passedCritical: boolean;
  candidateNumber: number; attemptNumber: number; executionSummary: Record<string, unknown>;
}
export type FloorPlanJobState = components["JobSnapshot"]["state"];
export const JOB_STATES = ["queued", "running", "cancellation_requested", "completed", "failed", "cancelled"] as const satisfies readonly FloorPlanJobState[];
export interface GenerationJobDescriptor {
  jobId: string; state: FloorPlanJobState; statusUrl: string; eventsUrl: string; cancellationUrl: string;
}
export interface GenerationErrorPayload { code: string; message: string; stage: string | null }
export interface FloorPlanJobStatus {
  jobId: string; state: FloorPlanJobState; createdAt: string; updatedAt: string;
  outcome: "ideal_plan_found" | "best_plan_returned" | "no_floor_plan_found" | null;
  stopReason: string | null; bestPlan: FloorPlanResult | null; error: GenerationErrorPayload | null;
}
export type GenerationEventName = NonNullable<components["JobEvent"]["type"]>;
export const GENERATION_EVENT_NAMES = ["job.queued", "job.started", "job.cancellation_requested", "stage.started", "stage.finished", "candidate.started", "candidate.evaluated", "candidate.preview", "candidate.accepted", "attempt.started", "attempt.stage_finished", "attempt.preview", "attempt.finished", "attempt.failed", "best_plan.updated", "job.finished"] as const satisfies readonly GenerationEventName[];
export interface CandidateHint { roomId: string; x: ProjectLength; y: ProjectLength; roomType: string | null; hintIndex: number }
export type GenerationPreview =
  | { kind: "candidate"; trialNumber: number; phase: "search" | "accepted"; hints: CandidateHint[]; rejected: boolean }
  | { kind: "attempt"; candidateNumber: number; attemptNumber: number; stage: components["AttemptPreview"]["stage"]; refinementRound: number | null; floorPlan: FloorPlan };
export interface GenerationSseEvent {
  jobId: string; sequence: number; eventType: GenerationEventName; timestamp: string;
  stage: string | null; trialNumber: number | null; candidateNumber: number | null; attemptNumber: number | null;
  error: GenerationErrorPayload | null; result: FloorPlanResult | null; snapshot: FloorPlanJobStatus | null;
  candidateStatus: components["CandidateEvaluated"]["status"] | null;
  score: number | null; passedCritical: boolean | null; durationMs: number | null;
  acceptanceReason: components["CandidateAccepted"]["reason"] | null;
  preview: GenerationPreview | null;
}
export type GenerationConnectionState = "idle" | "connecting" | "open" | "reconnecting" | "closed";
export interface GenerationTimelineEntry { sequence: number; eventType: GenerationEventName; timestamp: string }
