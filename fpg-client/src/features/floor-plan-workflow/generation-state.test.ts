// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { parseGenerationEvent, parseJobStatus } from "../../service/floor-plan/floor-plan.mapper";
import { generationReducer, initialGenerationState, loadPersistedGeneration, persistGeneration } from "./generation-state";
const descriptor = { jobId: "job", state: "queued" as const, statusUrl: "/s", eventsUrl: "/e", cancellationUrl: "/c" };
const event = (sequence: number) => parseGenerationEvent({ version: 1, job_id: "job", sequence, timestamp: "now", type: "candidate.started", trial_number: sequence });
describe("generation state", () => {
  beforeEach(() => localStorage.clear());
  it("deduplicates events per job and persists the replay cursor", () => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const first = generationReducer(created, { type: "event", event: event(1) });
    expect(generationReducer(first, { type: "event", event: event(1) })).toBe(first);
    persistGeneration(first); expect(loadPersistedGeneration()?.lastSequence).toBe(1);
  });
  it("reconciles a terminal no-plan snapshot", () => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const status = parseJobStatus({ job_id: "job", state: "completed", created_at: "a", updated_at: "b", outcome: "no_floor_plan_found", best_plan: null, error: null });
    const state = generationReducer(created, { type: "status", status });
    expect(state.view).toBe("completed"); expect(state.message).toContain("No floor plan");
  });
  it("keeps the latest eligible plan when an older REST response arrives", () => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const result = { floor_plan: { boundary: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }, rooms: [], openings: [] }, score: 80, passed_critical: true, candidate_number: 1, attempt_number: 1, project_units_per_meter: 10, execution_summary: {} };
    const update = parseGenerationEvent({ version: 1, job_id: "job", sequence: 1, timestamp: "2026-01-02", type: "best_plan.updated", result });
    const live = generationReducer(created, { type: "event", event: update });
    const stale = parseJobStatus({ job_id: "job", state: "running", created_at: "2026-01-01", updated_at: "2026-01-01", best_plan: null, error: null });
    expect(generationReducer(live, { type: "status", status: stale }).bestPlan?.score).toBe(80);
  });
  it.each([
    ["completed", "ideal_plan_found", "Ideal plan found."],
    ["completed", "best_plan_returned", "Best available plan returned."],
    ["cancelled", "no_floor_plan_found", "Generation was cancelled."],
    ["failed", "no_floor_plan_found", "Generation failed."],
  ] as const)("reports %s / %s", (state, outcome, message) => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const status = parseJobStatus({ job_id: "job", state, created_at: "a", updated_at: "b", outcome, best_plan: null, error: null });
    expect(generationReducer(created, { type: "status", status }).message).toBe(message);
  });
});
