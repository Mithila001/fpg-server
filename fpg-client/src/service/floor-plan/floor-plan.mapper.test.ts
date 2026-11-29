import { describe, expect, it } from "vitest";
import { parseGenerationEvent, parseJobStatus } from "./floor-plan.mapper";

const geometry = { boundary: { points: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }] },
  rooms: [{ id: "r", room_type: "bedroom", name: "Bedroom", boundary: { points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }] } }],
  openings: [{ id: "d", opening_type: "door", purpose: "main_entrance", start: { x: 3, y: 0 }, end: { x: 11, y: 0 }, connected_room_ids: ["r"] }] };
const result = { floor_plan: geometry, score: 88.5, passed_critical: true, candidate_number: 2, attempt_number: 3, project_units_per_meter: 10, execution_summary: {} };
const snapshot = { job_id: "job", state: "completed", created_at: "a", updated_at: "b", outcome: "best_plan_returned", stop_reason: "limit", best_plan: result, error: null };
const base = { version: 1, job_id: "job", sequence: 1, timestamp: "now" };
describe("current generation contract", () => {
  it("maps the snapshot and geometry without relying on optional core metadata", () => {
    const status = parseJobStatus(snapshot);
    expect(status.bestPlan?.score).toBe(88.5);
    expect(status.bestPlan?.floorPlan.openings[0]?.start.x).toBe(3);
    expect(status.bestPlan?.floorPlan.rooms[0]?.role).toBe("standard");
    expect(status.outcome).toBe("best_plan_returned");
  });
  it("accepts all sixteen event variants and validates their required payload", () => {
    const variants = [
      { type: "job.queued" }, { type: "job.started" }, { type: "job.cancellation_requested" },
      { type: "stage.started", stage: "preprocessing" }, { type: "stage.finished", stage: "preprocessing" },
      { type: "candidate.started", trial_number: 1 }, { type: "candidate.evaluated", trial_number: 1, status: "completed" },
      { type: "candidate.accepted", candidate_number: 1, reason: "fallback" },
      { type: "candidate.preview", trial_number: 1, phase: "search", points: [{ room_id: "r", room_type: "bedroom", x: 5, y: 6 }] },
      { type: "attempt.preview", candidate_number: 1, attempt_number: 1, stage: "initial", floor_plan: geometry },
      { type: "attempt.started", candidate_number: 1, attempt_number: 1, seed: 4 },
      { type: "attempt.stage_finished", candidate_number: 1, attempt_number: 1, stage: "solve", duration_ms: 5 },
      { type: "attempt.finished", candidate_number: 1, attempt_number: 1, duration_ms: 5, score: 2, passed_critical: true },
      { type: "attempt.failed", candidate_number: 1, attempt_number: 1, duration_ms: 5, error: { code: "failed", message: "failed", stage: null } },
      { type: "best_plan.updated", result }, { type: "job.finished", snapshot },
    ];
    for (const variant of variants) expect(parseGenerationEvent({ ...base, ...variant }).eventType).toBe(variant.type);
    expect(() => parseGenerationEvent({ ...base, type: "best_plan.updated", result: { ...result, score: "bad" } })).toThrow();
    expect(() => parseGenerationEvent({ ...base, type: "attempt.started" })).toThrow();
  });
});
