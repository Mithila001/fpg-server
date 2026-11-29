import type { MetadataRoomSize, UsableLand, WorkspaceMetadata } from "../../types";
import type { FloorPlanRequirements, RoomRequirementSelection } from "./workflow.types";

// A room draft belongs to the browser session, not a particular land parcel.
// Only a confirmed generation request carries floor dimensions.
export type RoomDraft = Pick<FloorPlanRequirements, "rooms" | "selections" | "summary">;
const ROOM_DRAFT_KEY = "fpg.room-draft.v1";

export const toRoomDraft = ({ rooms, selections, summary }: RoomDraft): RoomDraft => ({ rooms, selections, summary });

export const requirementsFit = (requirements: FloorPlanRequirements | null | undefined, usable: UsableLand): requirements is FloorPlanRequirements =>
  requirements != null && Number.isFinite(requirements.floorWidth) && Number.isFinite(requirements.floorLength) &&
  requirements.floorWidth > 0 && requirements.floorLength > 0 &&
  requirements.floorWidth <= usable.width && requirements.floorLength <= usable.length;

export const estimateRoomArea = (selections: RoomRequirementSelection[], width: number, length: number, sizes: MetadataRoomSize[]): "unknown" | "impossible" | "tight" | "good" => {
  const availableArea = width * length;
  if (!Number.isFinite(availableArea) || width <= 0 || length <= 0 || !selections.length) return "unknown";
  let minimumArea = 0;
  for (const room of selections) {
    const matching = sizes.filter(size => size.roomType === room.roomType && (!room.size || room.size === size.size));
    if (!matching.length || !Number.isInteger(room.count) || room.count <= 0) return "unknown";
    minimumArea += Math.min(...matching.map(size => size.minArea)) * room.count;
  }
  if (!Number.isFinite(minimumArea)) return "unknown";
  if (minimumArea > availableArea) return "impossible";
  return minimumArea > availableArea * 0.75 ? "tight" : "good";
};

export const restoreRoomRequirements = (draft: RoomDraft | null, usable: UsableLand, metadata: WorkspaceMetadata): FloorPlanRequirements | null => {
  if (!draft) return null;
  const requirements = { ...toRoomDraft(draft), floorWidth: usable.width, floorLength: usable.length };
  if (!requirementsFit(requirements, usable)) return null;
  const catalog = metadata.roomRequirements.filter(room => room.clientSelectable);
  const selected = new Map(draft.selections.map(room => [room.roomType as string, room.count]));
  if (selected.size !== draft.selections.length ||
      draft.selections.some(room => !catalog.some(entry => entry.roomType === room.roomType)) ||
      catalog.some(room => {
        const count = selected.get(room.roomType) ?? 0;
        return count < room.minCount || count > room.maxCount;
      }) ||
      (selected.get("attached_bathroom") ?? 0) > (selected.get("bedroom") ?? 0)) return null;
  const estimate = estimateRoomArea(draft.selections, requirements.floorWidth, requirements.floorLength, metadata.roomSizes);
  return estimate === "good" || estimate === "tight" ? requirements : null;
};

export const loadRoomDraft = (): RoomDraft | null => {
  try {
    const raw = sessionStorage.getItem(ROOM_DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as RoomDraft | null;
    if (!value || !Array.isArray(value.rooms) || !Array.isArray(value.selections)) return null;
    // Migrate existing v1 drafts by dropping their stale dimensions.
    return toRoomDraft(value);
  } catch { return null; }
};

export const persistRoomDraft = (draft: RoomDraft | null): void => {
  try {
    if (draft) sessionStorage.setItem(ROOM_DRAFT_KEY, JSON.stringify(toRoomDraft(draft)));
    else sessionStorage.removeItem(ROOM_DRAFT_KEY);
  } catch { /* Storage may be unavailable. */ }
};
