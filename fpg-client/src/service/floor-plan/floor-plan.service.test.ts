import { describe, expect, it, vi } from "vitest";
import { cancelFloorPlanGeneration, subscribeToFloorPlanEvents } from "./floor-plan.service";
class FakeEventSource {
  onopen: (() => void) | null = null; onerror: (() => void) | null = null;
  listeners = new Map<string, (event: MessageEvent<string>) => void>(); close = vi.fn();
  addEventListener(type: string, listener: EventListenerOrEventListenerObject) { this.listeners.set(type, listener as (event: MessageEvent<string>) => void); }
  emit(payload: object, id: string) { this.listeners.get("job_event")?.({ data: JSON.stringify(payload), lastEventId: id } as MessageEvent<string>); }
}
const base = { version: 1, job_id: "job", timestamp: "now" };
describe("generation transport", () => {
  it("replays from the cursor, deduplicates, and rejects gaps", () => {
    const source = new FakeEventSource(); const received: number[] = []; const onGap = vi.fn(); let url = "";
    const sub = subscribeToFloorPlanEvents({ jobId: "job", eventsUrl: "/events" }, { onEvent: (event) => received.push(event.sequence), onGap },
      { after: 3, eventSourceFactory: (value) => { url = value; return source as unknown as EventSource; } });
    expect(new URL(url).searchParams.get("after")).toBe("3");
    source.emit({ ...base, sequence: 4, type: "job.started" }, "4");
    source.emit({ ...base, sequence: 4, type: "job.started" }, "4");
    source.emit({ ...base, sequence: 6, type: "job.started" }, "6");
    expect(received).toEqual([4]); expect(onGap).toHaveBeenCalledOnce(); expect(sub.closed).toBe(true);
  });
  it("parses the snapshot returned by cancellation", async () => {
    const fetchImplementation = vi.fn().mockResolvedValue(new Response(JSON.stringify({ job_id: "job", state: "cancelled", created_at: "a", updated_at: "b", outcome: "no_floor_plan_found", best_plan: null, error: null }), { status: 200, headers: { "content-type": "application/json" } }));
    const status = await cancelFloorPlanGeneration({ jobId: "job", cancellationUrl: "/job" }, { fetchImplementation });
    expect(status.state).toBe("cancelled");
  });
});
