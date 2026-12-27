import type { FloorPlan, Point, Wall, Opening } from "./floor-plan";

const point = (x: number, y: number): Point => ({ x, y });
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, kind: string, room_ids: string[]): Wall =>
  ({ id, start: point(x1, y1), end: point(x2, y2), kind, room_ids });
const opening = (id: string, opening_type: string, x1: number, y1: number, x2: number, y2: number, connected_room_ids: string[], purpose = opening_type === "window" ? "daylight" : "room_connection"): Opening =>
  ({ id, opening_type, purpose, start: point(x1, y1), end: point(x2, y2), connected_room_ids });

// A static, illustrative plan; it is not a generated or validated server result.
export const sampleFloorPlan: FloorPlan = {
  project_units_per_meter: 10,
  boundary: [point(0, 0), point(100, 0), point(100, 80), point(0, 80)],
  rooms: [
    { id: "living", room_type: "living_room", name: "Living room", boundary: [point(0, 0), point(45, 0), point(45, 45), point(0, 45)] },
    { id: "kitchen", room_type: "kitchen", name: "Kitchen", boundary: [point(45, 0), point(100, 0), point(100, 30), point(75, 30), point(75, 45), point(45, 45)] },
    { id: "hall", room_type: "hallway", name: "Hall", boundary: [point(75, 30), point(100, 30), point(100, 45), point(75, 45)] },
    { id: "bedroom", room_type: "bedroom", name: "Bedroom", boundary: [point(0, 45), point(45, 45), point(45, 80), point(0, 80)] },
    { id: "study", room_type: "bedroom", name: "Study", boundary: [point(45, 45), point(100, 45), point(100, 80), point(45, 80)] },
  ],
  walls: [
    wall("north", 0, 0, 100, 0, "exterior", ["living", "kitchen"]), wall("east", 100, 0, 100, 80, "exterior", ["kitchen", "hall", "study"]),
    wall("south", 100, 80, 0, 80, "exterior", ["study", "bedroom"]), wall("west", 0, 80, 0, 0, "exterior", ["bedroom", "living"]),
    wall("living-kitchen", 45, 0, 45, 45, "shared", ["living", "kitchen"]), wall("living-bedroom", 0, 45, 45, 45, "shared", ["living", "bedroom"]),
    wall("bedrooms", 45, 45, 45, 80, "shared", ["bedroom", "study"]), wall("lower", 45, 45, 100, 45, "shared", ["kitchen", "hall", "study"]),
    wall("hall-kitchen", 75, 30, 75, 45, "shared", ["hall", "kitchen"]), wall("hall-top", 75, 30, 100, 30, "shared", ["hall", "kitchen"]),
  ],
  openings: [
    opening("entry", "door", 100, 34, 100, 42, ["hall"], "main_entrance"), opening("living-kitchen-door", "door", 45, 24, 45, 32, ["living", "kitchen"]),
    opening("bedroom-door", "door", 30, 45, 38, 45, ["living", "bedroom"]), opening("study-door", "door", 84, 45, 92, 45, ["hall", "study"]),
    opening("passage", "door", 75, 34, 75, 43, ["hall", "kitchen"], "cased_opening"),
    opening("living-window", "window", 10, 0, 27, 0, ["living"]), opening("kitchen-window", "window", 62, 0, 78, 0, ["kitchen"]),
    opening("bedroom-window", "window", 8, 80, 23, 80, ["bedroom"]), opening("study-window", "window", 65, 80, 82, 80, ["study"]),
  ],
};
