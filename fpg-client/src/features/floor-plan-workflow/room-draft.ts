import type { UsableLand } from "../../types";
import type { FloorPlanRequirements } from "./workflow.types";

const ROOM_DRAFT_KEY = "fpg.room-draft.v1";

export const requirementsFit = (requirements: FloorPlanRequirements | null | undefined, usable: UsableLand): requirements is FloorPlanRequirements =>
  requirements != null && Number.isFinite(requirements.floorWidth) && Number.isFinite(requirements.floorLength) &&
  requirements.floorWidth > 0 && requirements.floorLength > 0 &&
  requirements.floorWidth <= usable.width && requirements.floorLength <= usable.length;

export const loadRoomDraft = (): FloorPlanRequirements | null => {
  try {
    const raw = sessionStorage.getItem(ROOM_DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as FloorPlanRequirements | null;
    if (!value || !Array.isArray(value.rooms) || !Array.isArray(value.selections)) return null;
    return value;
  } catch { return null; }
};

export const persistRoomDraft = (requirements: FloorPlanRequirements | null): void => {
  try {
    if (requirements) sessionStorage.setItem(ROOM_DRAFT_KEY, JSON.stringify(requirements));
    else sessionStorage.removeItem(ROOM_DRAFT_KEY);
  } catch { /* Storage may be unavailable. */ }
};
