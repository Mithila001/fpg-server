// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGeneration } from "./use-generation";
import { generationReducer, initialGenerationState, persistGeneration } from "./generation-state";
import { parseJobStatus } from "../../service/floor-plan/floor-plan.mapper";
import { getFloorPlanJob, subscribeToFloorPlanEvents } from "../../service/floor-plan";
vi.mock("../../service/floor-plan", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../service/floor-plan")>(),
  getFloorPlanJob: vi.fn(), subscribeToFloorPlanEvents: vi.fn(),
}));
const job = { jobId: "job", state: "running" as const, statusUrl: "/job", eventsUrl: "/events", cancellationUrl: "/job" };
const status = (state: "running" | "completed") => parseJobStatus({ job_id: "job", state, created_at: "2026-01-01", updated_at: "2026-01-02", outcome: state === "completed" ? "no_floor_plan_found" : null, best_plan: null, error: null });
describe("generation recovery", () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
  it("reconciles a restored job and resumes from its last committed sequence", async () => {
    const saved = { ...generationReducer(initialGenerationState, { type: "job_created", descriptor: job }), lastSequence: 4 };
    persistGeneration(saved);
    vi.mocked(getFloorPlanJob).mockResolvedValue(status("running"));
    const close = vi.fn();
    vi.mocked(subscribeToFloorPlanEvents).mockReturnValue({ closed: false, close });
    const { unmount } = renderHook(() => useGeneration(vi.fn()));
    await waitFor(() => expect(subscribeToFloorPlanEvents).toHaveBeenCalled());
    expect(vi.mocked(subscribeToFloorPlanEvents).mock.calls[0][2]?.after).toBe(4);
    unmount(); expect(close).toHaveBeenCalled();
  });
  it("reopens a stream after a protocol error using the validated cursor", async () => {
    persistGeneration({ ...generationReducer(initialGenerationState, { type: "job_created", descriptor: job }), lastSequence: 4 });
    vi.mocked(getFloorPlanJob).mockResolvedValue(status("running"));
    const close = vi.fn();
    vi.mocked(subscribeToFloorPlanEvents).mockReturnValue({ closed: false, close });
    const { unmount } = renderHook(() => useGeneration(vi.fn()));
    await waitFor(() => expect(subscribeToFloorPlanEvents).toHaveBeenCalledTimes(1));
    const handlers = vi.mocked(subscribeToFloorPlanEvents).mock.calls[0][1];
    act(() => handlers.onError?.(new Error("Malformed event")));
    await waitFor(() => expect(subscribeToFloorPlanEvents).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(vi.mocked(subscribeToFloorPlanEvents).mock.calls[1][2]?.after).toBe(4);
    expect(close).toHaveBeenCalled();
    unmount();
  });
  it("reconciles a terminal job after a disconnect", async () => {
    persistGeneration(generationReducer(initialGenerationState, { type: "job_created", descriptor: job }));
    vi.mocked(getFloorPlanJob).mockResolvedValueOnce(status("running")).mockResolvedValue(status("completed"));
    const close = vi.fn(); vi.mocked(subscribeToFloorPlanEvents).mockReturnValue({ closed: false, close });
    const { result } = renderHook(() => useGeneration(vi.fn()));
    await waitFor(() => expect(subscribeToFloorPlanEvents).toHaveBeenCalled());
    const handlers = vi.mocked(subscribeToFloorPlanEvents).mock.calls[0][1];
    act(() => handlers.onConnectionChange?.("reconnecting"));
    await waitFor(() => expect(result.current.generation.view).toBe("completed"));
    expect(close).toHaveBeenCalled();
  });
});
