import { describe, expect, it } from "vitest";
import { parseGenerationEvent } from "../../service/floor-plan/floor-plan.mapper";
import type { GenerationPreview } from "../../types";
import { enqueuePreview, markCandidateOutcome, MAX_PENDING_PREVIEWS } from "./preview-buffer";

const envelope = { version: 1, job_id: "job", sequence: 1, timestamp: "now" };
const candidate = (trial: number, phase: "search" | "accepted" = "search"): GenerationPreview =>
  parseGenerationEvent({ ...envelope, type: "candidate.preview", trial_number: trial, phase,
    points: [{ room_id: "bedroom-1", room_type: "bedroom", x: trial, y: 20 }] }).preview!;
const attempt = (stage: "initial" | "refinement" | "post_processing" | "openings"): GenerationPreview =>
  parseGenerationEvent({ ...envelope, type: "attempt.preview", candidate_number: 1, attempt_number: 1, stage,
    refinement_round: stage === "refinement" ? 1 : null,
    floor_plan: { boundary: { points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }] }, rooms: [], openings: [] } }).preview!;

describe("bounded live spatial presentation", () => {
  it("coalesces rapid search samples but retains distinct successful solver stages", () => {
    const first = candidate(1);
    const latest = candidate(2);
    const accepted = candidate(2, "accepted");
    const initial = attempt("initial");
    const refined = attempt("refinement");
    let queue = enqueuePreview([], first);
    queue = enqueuePreview(queue, latest);
    expect(queue).toEqual([latest]);
    for (const frame of [accepted, initial, refined]) queue = enqueuePreview(queue, frame);
    expect(queue).toEqual([latest, accepted, initial, refined]);
    const openings = attempt("openings");
    queue = enqueuePreview(queue, openings);
    expect(queue.length).toBe(MAX_PENDING_PREVIEWS);
    expect(queue).toEqual([accepted, initial, refined, openings]);
  });
  it("marks only the matching sampled trial as rejected", () => {
    const one = candidate(1);
    const two = candidate(2);
    const event = parseGenerationEvent({ ...envelope, type: "candidate.evaluated", trial_number: 2, status: "rejected", score: 0 });
    expect(markCandidateOutcome(one, event)).toBe(one);
    expect(markCandidateOutcome(two, event)).toMatchObject({ rejected: true });
  });
});
