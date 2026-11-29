// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { UsableLand, WorkspaceMetadata } from "../../types";
import type { FloorPlanRequirements } from "./workflow.types";
import { estimateRoomArea, loadRoomDraft, persistRoomDraft, requirementsFit, restoreRoomRequirements, toRoomDraft } from "./room-draft";

const usable: UsableLand = { width: 145, length: 114, area: 145 * 114, boundary: { points: [] },
  floorWidthAlignment: "parallel_to_entry_road", entryRoadEdgeIndex: 0 };
const saved: FloorPlanRequirements = {
  floorWidth: 153, floorLength: 126,
  rooms: [{ id: "bedroom_1", roomType: "bedroom", requestedSize: "medium" }],
  selections: [{ roomType: "bedroom", count: 1, size: "medium" }], summary: "Bedroom",
};
const metadata: WorkspaceMetadata = {
  schemaVersion: 9, projectUnitsPerMeter: 10, frontAxis: "-Y", roadTypes: [], compatibleAspectRatios: [],
  roomRequirements: [{ roomType: "bedroom", minCount: 1, maxCount: 5, clientSelectable: true }],
  roomSizes: [{ roomType: "bedroom", size: "medium", minWidth: 25, maxWidth: 50, minArea: 12000, maxArea: 18000 }],
};
describe("room configuration draft", () => {
  afterEach(() => sessionStorage.clear());

  it("stores room choices only and migrates previous drafts", () => {
    sessionStorage.setItem("fpg.room-draft.v1", JSON.stringify(saved));
    expect(loadRoomDraft()).toEqual(toRoomDraft(saved));
    persistRoomDraft(saved);
    expect(JSON.parse(sessionStorage.getItem("fpg.room-draft.v1")!)).not.toHaveProperty("floorWidth");
    expect(loadRoomDraft()).toEqual(toRoomDraft(saved));
    persistRoomDraft(null);
    expect(loadRoomDraft()).toBeNull();
  });

  it("recalculates both floor limits using the revised usable rectangle", () => {
    expect(requirementsFit(saved, usable)).toBe(false);
    const restored = restoreRoomRequirements(toRoomDraft(saved), usable, metadata);
    expect(restored).toEqual({ ...saved, floorWidth: 145, floorLength: 114 });
    expect(requirementsFit(restored, usable)).toBe(true);
    const enlarged = restoreRoomRequirements(toRoomDraft(saved), { ...usable, width: 200, length: 150 }, metadata);
    expect(enlarged).toEqual({ ...saved, floorWidth: 200, floorLength: 150 });
    expect(saved.floorWidth).toBe(153);
  });

  it("recomputes the area estimate and requires review when the rooms no longer fit", () => {
    expect(estimateRoomArea(saved.selections, 153, 126, metadata.roomSizes)).toBe("good");
    expect(estimateRoomArea(saved.selections, 145, 114, metadata.roomSizes)).toBe("good");
    expect(estimateRoomArea(saved.selections, 120, 110, metadata.roomSizes)).toBe("tight");
    expect(estimateRoomArea(saved.selections, 100, 100, metadata.roomSizes)).toBe("impossible");
    persistRoomDraft(saved);
    expect(restoreRoomRequirements(loadRoomDraft(), { ...usable, width: 100, length: 100 }, metadata)).toBeNull();
    expect(loadRoomDraft()).toEqual(toRoomDraft(saved));
  });

  it("does not automatically restore a draft incompatible with the current catalog", () => {
    expect(restoreRoomRequirements(toRoomDraft(saved), usable, { ...metadata, roomSizes: [] })).toBeNull();
    expect(restoreRoomRequirements(toRoomDraft(saved), usable, { ...metadata, roomRequirements: [] })).toBeNull();
  });
});
