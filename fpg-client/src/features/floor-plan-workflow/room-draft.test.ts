// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { UsableLand } from "../../types";
import type { FloorPlanRequirements } from "./workflow.types";
import { loadRoomDraft, persistRoomDraft, requirementsFit } from "./room-draft";

const usable: UsableLand = { width: 120, length: 100, area: 12000, boundary: { points: [] },
  floorWidthAlignment: "parallel_to_entry_road", entryRoadEdgeIndex: 0 };
const draft: FloorPlanRequirements = {
  floorWidth: 110, floorLength: 90,
  rooms: [{ id: "bedroom_1", roomType: "bedroom", requestedSize: "medium" }],
  selections: [{ roomType: "bedroom", count: 1, size: "medium" }], summary: "Bedroom",
};
describe("room configuration draft", () => {
  afterEach(() => sessionStorage.clear());
  it("retains saved room choices for the browser session and clears on start fresh", () => {
    persistRoomDraft(draft);
    expect(loadRoomDraft()).toEqual(draft);
    persistRoomDraft(null);
    expect(loadRoomDraft()).toBeNull();
  });
  it("restores compatible requirements without silently shrinking an oversized draft", () => {
    expect(requirementsFit(draft, usable)).toBe(true);
    expect(requirementsFit(draft, { ...usable, width: 100 })).toBe(false);
    expect(requirementsFit(draft, { ...usable, length: 80 })).toBe(false);
    expect(requirementsFit({ ...draft, floorWidth: -1 }, usable)).toBe(false);
    expect(draft.floorWidth).toBe(110);
  });
});
