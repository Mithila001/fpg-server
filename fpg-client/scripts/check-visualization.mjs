import assert from "node:assert/strict";
import { sampleFloorPlan } from "../src/visualization/sample-floor-plan.ts";
import { openingsOnWall } from "../src/visualization/wall-openings.ts";

const plan = sampleFloorPlan;
assert.equal(plan.project_units_per_meter, 10);
assert.ok(plan.rooms.length >= 4 && plan.rooms.some(room => room.room_type === "hallway"));
assert.ok(plan.rooms.some(room => room.boundary.length > 4));
for (const opening of plan.openings) {
  assert.ok(plan.walls.some(wall => openingsOnWall(wall, [opening]).length), `${opening.id} must lie on a wall`);
}
for (const type of ["door", "window"]) assert.ok(plan.openings.some(opening => opening.opening_type === type));
assert.ok(plan.openings.some(opening => opening.opening_type === "door" && opening.purpose === "cased_opening"));
const wall = { id: "test", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, kind: "shared", room_ids: [] };
const opening = (id, x1, x2, y = 0) => ({ id, opening_type: "door", purpose: "room_connection", start: { x: x1, y }, end: { x: x2, y }, connected_room_ids: [] });
const intervals = openingsOnWall(wall, [opening("second", 8, 12), opening("first", -2, 2), opening("off", 1, 3, 1)]);
assert.deepEqual(intervals.map(({ start, end }) => [start, end]), [[0, 2], [8, 10]]);
console.log("Visualization fixture and wall-opening checks passed.");
