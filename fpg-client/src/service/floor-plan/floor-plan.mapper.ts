import {
  GENERATION_EVENT_NAMES, JOB_STATES, OPENING_TYPES, ROOM_ROLES,
  type FloorPlan, type FloorPlanGenerationRequest, type FloorPlanJobStatus,
  type FloorPlanResult, type GenerationJobDescriptor, type GenerationSseEvent, type GenerationPreview,
} from "../../types";
import type { ApiGenerationRequest } from "./floor-plan.api.types";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown, path: string): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error(`Invalid ${path}`); return value;
};
const text = (value: unknown, path: string): string => {
  if (typeof value !== "string") throw new Error(`Invalid ${path}`); return value;
};
const number = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ${path}`); return value;
};
const nullableText = (value: unknown, path: string): string | null =>
  value === null || value === undefined ? null : text(value, path);
const points = (value: unknown, path: string) => {
  const boundary = object(value, path); if (!Array.isArray(boundary.points) || boundary.points.length < 3) throw new Error(`Invalid ${path}.points`);
  return { points: boundary.points.map((item, index) => {
    const point = object(item, `${path}.points[${index}]`);
    return { x: number(point.x, "point.x"), y: number(point.y, "point.y") };
  }) };
};

export const toFloorPlanApiRequest = (request: FloorPlanGenerationRequest): ApiGenerationRequest => ({
  floor_limits: { max_width: Math.round(request.floorLimits.maxWidth), max_length: Math.round(request.floorLimits.maxLength) },
  aspect_ratio: request.aspectRatio,
  rooms: request.rooms.map((room) => ({
    room_type: room.roomType, ...(room.id !== undefined ? { id: room.id } : {}),
    ...(room.name !== undefined ? { name: room.name } : {}),
    ...(room.requestedSize !== undefined ? { requested_size: room.requestedSize } : {}),
  })),
});

export const parseFloorPlan = (value: unknown): FloorPlan => {
  const plan = object(value, "floor_plan");
  if (!Array.isArray(plan.rooms) || !Array.isArray(plan.openings)) throw new Error("Invalid floor plan collections");
  const roles = new Set<string>(ROOM_ROLES); const openingTypes = new Set<string>(OPENING_TYPES);

  return {
    boundary: points(plan.boundary, "floor_plan.boundary"),
    rooms: plan.rooms.map((value) => {
      const room = object(value, "floor_plan.rooms[]"); const role = room.role === undefined ? "standard" : text(room.role, "room.role");
      if (!roles.has(role)) throw new Error("Invalid room.role");
      const metadata = room.metadata === undefined ? {} : object(room.metadata, "room.metadata");
      return { id: text(room.id, "room.id"), roomType: text(room.room_type, "room.room_type"),
        name: text(room.name, "room.name"), boundary: points(room.boundary, "room.boundary"),
        role: role as FloorPlan["rooms"][number]["role"], parentRoomId: nullableText(room.parent_room_id, "room.parent_room_id"),
        metadata: { sourceRoomIds: Array.isArray(metadata.source_room_ids) ? metadata.source_room_ids.map((id) => text(id, "source id")) : [],
          appliedTransformations: Array.isArray(metadata.applied_transformations) ? metadata.applied_transformations.map((id) => text(id, "transformation")) : [] } };
    }),
    openings: plan.openings.map((value) => {
      const opening = object(value, "floor_plan.openings[]"); const openingType = text(opening.opening_type, "opening.type");
      const purpose = text(opening.purpose, "opening.purpose");
      if (!openingTypes.has(openingType)) throw new Error("Invalid opening");
      const start = object(opening.start, "opening.start"); const end = object(opening.end, "opening.end");
      return { id: text(opening.id, "opening.id"), openingType: openingType as FloorPlan["openings"][number]["openingType"],
        purpose,
        start: { x: number(start.x, "start.x"), y: number(start.y, "start.y") },
        end: { x: number(end.x, "end.x"), y: number(end.y, "end.y") },
        connectedRoomIds: Array.isArray(opening.connected_room_ids) ? opening.connected_room_ids.map((id) => text(id, "room id")) : [] };
    }),
    identityRedirects: isRecord(plan.identity_redirects) ? Object.fromEntries(Object.entries(plan.identity_redirects).map(([key, value]) => [key, text(value, "redirect")])) : {},
    appliedTransformations: Array.isArray(plan.applied_transformations) ? plan.applied_transformations.map((item) => text(item, "transformation")) : [],
  };
};

const bool = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`Invalid ${path}`); return value;
};
const integer = (value: unknown, path: string): number => {
  const n = number(value, path); if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Invalid ${path}`); return n;
};
const optionalInteger = (value: unknown, path: string): number | null =>
  value === null || value === undefined ? null : integer(value, path);
const parseError = (value: unknown) => {
  if (value === null || value === undefined) return null;
  const error = object(value, "error");
  return { code: text(error.code, "error.code"), message: text(error.message, "error.message"), stage: nullableText(error.stage, "error.stage") };
};
export const parseResult = (value: unknown): FloorPlanResult => {
  const result = object(value, "result");
  if (result.project_units_per_meter !== 10) throw new Error("Invalid project units");
  return { floorPlan: parseFloorPlan(result.floor_plan), score: number(result.score, "result.score"),
    passedCritical: bool(result.passed_critical, "result.passed_critical"), candidateNumber: integer(result.candidate_number, "candidate_number"),
    attemptNumber: integer(result.attempt_number, "attempt_number"), executionSummary: object(result.execution_summary, "execution_summary") };
};
export const parseJobDescriptor = (value: unknown): GenerationJobDescriptor => {
  const job = object(value, "job"); const state = text(job.state, "job.state");
  if (!new Set<string>(JOB_STATES).has(state)) throw new Error("Invalid job state");
  return { jobId: text(job.job_id, "job.job_id"), state: state as GenerationJobDescriptor["state"],
    statusUrl: text(job.status_url, "job.status_url"), eventsUrl: text(job.events_url, "job.events_url"),
    cancellationUrl: text(job.cancellation_url, "job.cancellation_url") };
};
export const parseJobStatus = (value: unknown): FloorPlanJobStatus => {
  const job = object(value, "job status"); const state = text(job.state, "job.state");
  if (!new Set<string>(JOB_STATES).has(state)) throw new Error("Invalid job state");
  const outcome = nullableText(job.outcome, "outcome");
  if (outcome !== null && !["ideal_plan_found", "best_plan_returned", "no_floor_plan_found"].includes(outcome)) throw new Error("Invalid outcome");
  return { jobId: text(job.job_id, "job.job_id"), state: state as FloorPlanJobStatus["state"],
    createdAt: text(job.created_at, "job.created_at"), updatedAt: text(job.updated_at, "job.updated_at"),
    outcome: outcome as FloorPlanJobStatus["outcome"], stopReason: nullableText(job.stop_reason, "stop_reason"),
    bestPlan: job.best_plan == null ? null : parseResult(job.best_plan), error: parseError(job.error) };
};
export const parseGenerationEvent = (value: unknown): GenerationSseEvent => {
  const event = object(value, "SSE event"); const eventType = text(event.type, "type");
  if (!new Set<string>(GENERATION_EVENT_NAMES).has(eventType) || event.version !== 1) throw new Error("Invalid event type or version");
  const stage = nullableText(event.stage, "stage");
  const trialNumber = optionalInteger(event.trial_number, "trial_number");
  const candidateNumber = optionalInteger(event.candidate_number, "candidate_number");
  const attemptNumber = optionalInteger(event.attempt_number, "attempt_number");
  if (["stage.started", "stage.finished", "attempt.stage_finished"].includes(eventType) && !stage) throw new Error("Missing stage");
  if (["candidate.started", "candidate.evaluated", "candidate.preview"].includes(eventType) && !trialNumber) throw new Error("Missing trial");
  if (["candidate.accepted", "attempt.started", "attempt.stage_finished", "attempt.preview", "attempt.finished", "attempt.failed"].includes(eventType) && !candidateNumber) throw new Error("Missing candidate");
  if (eventType.startsWith("attempt.") && !attemptNumber) throw new Error("Missing attempt");
  if (eventType === "candidate.evaluated" && !["completed", "rejected", "failed"].includes(text(event.status, "status"))) throw new Error("Invalid candidate status");
  if (eventType === "candidate.accepted" && !["threshold", "fallback"].includes(text(event.reason, "reason"))) throw new Error("Invalid candidate reason");
  if (eventType === "attempt.started" && !Number.isSafeInteger(number(event.seed, "seed"))) throw new Error("Invalid seed");
  if (eventType === "candidate.evaluated" && event.score != null) number(event.score, "score");
  if (event.duration_ms != null && (!Number.isSafeInteger(number(event.duration_ms, "duration_ms")) || (event.duration_ms as number) < 0)) throw new Error("Invalid duration");
  if (eventType === "attempt.finished") { number(event.score, "score"); bool(event.passed_critical, "passed_critical"); }
  if (["attempt.finished", "attempt.failed", "attempt.stage_finished"].includes(eventType)) number(event.duration_ms, "duration_ms");
  const error = parseError(event.error);
  if (eventType === "attempt.failed" && !error) throw new Error("Missing error");
  const jobId = text(event.job_id, "job_id");
  const snapshot = eventType === "job.finished" ? parseJobStatus(event.snapshot) : null;
  if (snapshot && !["completed", "failed", "cancelled"].includes(snapshot.state)) throw new Error("Nonterminal job.finished snapshot");
  const candidateStatus = eventType === "candidate.evaluated"
    ? event.status as GenerationSseEvent["candidateStatus"] : null;
  const acceptanceReason = eventType === "candidate.accepted"
    ? event.reason as GenerationSseEvent["acceptanceReason"] : null;
  const score = eventType === "candidate.evaluated" || eventType === "attempt.finished"
    ? event.score == null ? null : number(event.score, "score") : null;
  const durationMs = event.duration_ms == null ? null : number(event.duration_ms, "duration_ms");
  const passedCritical = eventType === "attempt.finished" ? bool(event.passed_critical, "passed_critical") : null;
  if (snapshot && snapshot.jobId !== jobId) throw new Error("Snapshot job mismatch");
  let preview: GenerationPreview | null = null;
  if (eventType === "candidate.preview") {
    const phase = event.phase;
    if (phase !== "search" && phase !== "accepted") throw new Error("Invalid preview phase");
    if (trialNumber === null || !Array.isArray(event.points) || event.points.length < 1 || event.points.length > 64) throw new Error("Invalid candidate preview");
    const seen = new Set<string>();
    const hints = event.points.map((value, hintIndex) => {
      const point = object(value, "preview point");
      const roomId = text(point.room_id, "room_id");
      if (!roomId || seen.has(roomId)) throw new Error("Invalid preview room identity");
      seen.add(roomId);
      return { roomId, roomType: nullableText(point.room_type, "room_type"), hintIndex,
        x: number(point.x, "x"), y: number(point.y, "y") };
    });
    preview = { kind: "candidate", trialNumber, phase, hints, rejected: false };
  } else if (eventType === "attempt.preview") {
    if (candidateNumber === null || attemptNumber === null ||
        (stage !== "initial" && stage !== "refinement" && stage !== "post_processing" && stage !== "openings")) throw new Error("Invalid attempt preview");
    const refinementRound = optionalInteger(event.refinement_round, "refinement_round");
    if (stage === "refinement" && refinementRound === null) throw new Error("Missing refinement round");
    preview = { kind: "attempt", candidateNumber, attemptNumber, stage, refinementRound, floorPlan: parseFloorPlan(event.floor_plan) };
  }
  return { jobId, sequence: integer(event.sequence, "sequence"), timestamp: text(event.timestamp, "timestamp"),
    eventType: eventType as GenerationSseEvent["eventType"], stage, trialNumber, candidateNumber, attemptNumber, error,
    result: eventType === "best_plan.updated" ? parseResult(event.result) : null,
    snapshot, candidateStatus, acceptanceReason, score, durationMs, passedCritical, preview };
};
