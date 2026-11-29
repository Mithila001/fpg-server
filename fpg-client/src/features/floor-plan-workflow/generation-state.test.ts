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

describe("generation statistics", () => {
  it("counts evaluated candidates and attempts only once across replay", () => {
    let state = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const payloads = [
      { type: "candidate.evaluated", trial_number: 1, status: "completed", score: 76 },
      { type: "candidate.evaluated", trial_number: 2, status: "rejected", score: 0 },
      { type: "candidate.accepted", candidate_number: 1, reason: "fallback" },
      { type: "attempt.started", candidate_number: 1, attempt_number: 1, seed: 0 },
      { type: "attempt.finished", candidate_number: 1, attempt_number: 1, score: 80, passed_critical: true, duration_ms: 100 },
    ];
    for (const [index, payload] of payloads.entries()) {
      const event = parseGenerationEvent({ ...payload, version: 1, job_id: "job", sequence: index + 1, timestamp: "now" });
      state = generationReducer(state, { type: "event", event });
      state = generationReducer(state, { type: "event", event });
    }
    expect(state.statistics).toMatchObject({ evaluated: 2, rejected: 1, accepted: 1, attempts: 1, finishedAttempts: 1, eligibleAttempts: 1, bestCandidateScore: 76 });
  });
  it("does not advance the cursor for a gap", () => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    expect(generationReducer(created, { type: "event", event: event(2) })).toBe(created);
  });
});

describe("provisional spatial events", () => {
  it("does not promote preview geometry to a result and clears on terminal", () => {
    const created = generationReducer(initialGenerationState, { type: "job_created", descriptor });
    const preview = parseGenerationEvent({ version: 1, job_id: "job", sequence: 1, timestamp: "a",
      type: "attempt.preview", candidate_number: 1, attempt_number: 1, stage: "initial",
      floor_plan: { boundary: { points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }] }, rooms: [], openings: [] } });
    const live = generationReducer(created, { type: "event", event: preview });
    expect(live.preview?.kind).toBe("attempt");
    expect(live.bestPlan).toBeNull();
    const finished = parseGenerationEvent({ version: 1, job_id: "job", sequence: 2, timestamp: "a",
      type: "attempt.finished", candidate_number: 1, attempt_number: 1, score: 50,
      passed_critical: false, duration_ms: 10 });
    const afterFinish = generationReducer(live, { type: "event", event: finished });
    expect(afterFinish.preview).toBe(live.preview);
    expect(afterFinish.bestPlan).toBeNull();
    const next = generationReducer(afterFinish, { type: "event", event: { ...event(3), timestamp: "a" } });
    expect(next.preview).toBe(live.preview);
    const status = parseJobStatus({ job_id: "job", state: "completed", created_at: "a", updated_at: "b", outcome: "no_floor_plan_found", best_plan: null, error: null });
    expect(generationReducer(next, { type: "status", status }).preview).toBeNull();
  });
});
