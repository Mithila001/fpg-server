// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGenerationEvent } from "../../service/floor-plan/floor-plan.mapper";
import { PREVIEW_INTERVAL_MS } from "./preview-buffer";
import { usePreviewPresentation } from "./use-preview-presentation";

const envelope = { version: 1, job_id: "job", sequence: 1, timestamp: "now" };
const candidate = (trial: number) => parseGenerationEvent({ ...envelope, type: "candidate.preview",
  trial_number: trial, phase: "search", points: [{ room_id: "r", x: trial, y: 10 }] });
const stage = (name: "initial" | "refinement" | "post_processing" | "openings") => parseGenerationEvent({
  ...envelope, type: "attempt.preview", candidate_number: 1, attempt_number: 1, stage: name,
  refinement_round: name === "refinement" ? 1 : null,
  floor_plan: { boundary: { points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }] }, rooms: [], openings: [] },
});
describe("live preview presentation", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("presents successive real stages in a burst and clears immediately on cancellation", () => {
    const { result, unmount } = renderHook(() => usePreviewPresentation(null));
    act(() => {
      result.current.observe(candidate(1));
      result.current.observe(candidate(2));
      result.current.observe(stage("initial"));
      result.current.observe(stage("refinement"));
      result.current.observe(stage("openings"));
    });
    expect(result.current.preview).toMatchObject({ kind: "candidate", trialNumber: 1 });
    act(() => { vi.advanceTimersByTime(PREVIEW_INTERVAL_MS); });
    expect(result.current.preview).toMatchObject({ kind: "candidate", trialNumber: 2 });
    act(() => { vi.advanceTimersByTime(PREVIEW_INTERVAL_MS); });
    expect(result.current.preview).toMatchObject({ kind: "attempt", stage: "initial" });
    act(() => { vi.advanceTimersByTime(PREVIEW_INTERVAL_MS); });
    expect(result.current.preview).toMatchObject({ kind: "attempt", stage: "refinement" });
    act(() => result.current.observe(parseGenerationEvent({ ...envelope, type: "job.cancellation_requested" })));
    expect(result.current.preview).toBeNull();
    act(() => { vi.runAllTimers(); });
    expect(result.current.preview).toBeNull();
    unmount();
  });

  it("keeps a sampled rejection visible and never clears it on ordinary stage events", () => {
    const { result, unmount } = renderHook(() => usePreviewPresentation(null));
    act(() => {
      result.current.observe(candidate(1));
      result.current.observe(parseGenerationEvent({ ...envelope, type: "candidate.evaluated", trial_number: 1, status: "rejected", score: 0 }));
      result.current.observe(parseGenerationEvent({ ...envelope, type: "candidate.started", trial_number: 2 }));
    });
    expect(result.current.preview).toMatchObject({ kind: "candidate", trialNumber: 1, rejected: true });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
