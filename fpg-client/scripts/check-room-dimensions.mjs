import assert from "node:assert/strict";
import { calculateRoomDimensions } from "../src/visualization/plan-dimensions.ts";

const p = (x, y) => ({ x, y });
const room = (id, room_type, boundary) => ({ id, room_type, boundary });
const rectangle = room("rect", "bedroom", [p(0, 0), p(40, 0), p(40, 50), p(0, 50), p(0, 0)]);
const rectangleWithNoise = room("rect-noise", "bedroom", [p(0, 0), p(20, 0), p(40, 0), p(40, 25), p(40.00001, 50), p(20, 50), p(0, 50), p(0, 0)]);
const lShape = room("l", "bedroom", [p(0, 0), p(80, 0), p(80, 30), p(30, 30), p(30, 70), p(0, 70)]);
const tShape = room("t", "bedroom", [p(0, 0), p(90, 0), p(90, 30), p(60, 30), p(60, 80), p(30, 80), p(30, 30), p(0, 30)]);
const uShape = room("u", "bedroom", [p(0, 0), p(90, 0), p(90, 80), p(60, 80), p(60, 30), p(30, 30), p(30, 80), p(0, 80)]);
const hallway = room("hall", "hallway", [p(0, 0), p(80, 0), p(80, 20), p(40, 20), p(40, 50), p(20, 50), p(20, 20), p(0, 20)]);
const triangle = room("tri", "bedroom", [p(0, 0), p(70, 0), p(35, 40)]);
const bowTie = room("bad", "bedroom", [p(0, 0), p(40, 40), p(0, 40), p(40, 0)]);

const rectangleData = calculateRoomDimensions(rectangle);
assert.equal(rectangleData.shape, "rectangular");
assert.deepEqual(rectangleData.measurements.map(item => item.length).sort((a, b) => a - b), [40, 50]);
assert.equal(calculateRoomDimensions(rectangleWithNoise).measurements.length, 2, "collinear and near duplicate vertices retain rectangle classification");
assert.equal(calculateRoomDimensions(lShape).shape, "orthogonal");
assert.equal(calculateRoomDimensions(tShape).measurements.length <= 6, true);
assert.equal(calculateRoomDimensions(uShape).measurements.length <= 6, true);
assert.equal(calculateRoomDimensions(hallway).measurements.length <= 4, true);
assert.equal(calculateRoomDimensions(triangle).shape, "non-orthogonal");
assert.equal(calculateRoomDimensions(bowTie), null, "self-intersecting polygons do not produce room measurements");

function inside(point, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
for (const source of [rectangle, lShape, tShape, uShape, hallway, triangle]) {
  const data = calculateRoomDimensions(source);
  assert.ok(data && Number.isFinite(data.area) && data.area > 0);
  for (const measurement of data.measurements) {
    assert.ok(measurement.length > 0);
    const midpoint = p((measurement.start.x + measurement.end.x) / 2, (measurement.start.y + measurement.end.y) / 2);
    assert.ok(inside(midpoint, source.boundary), `${source.id} measurement must remain contained`);
  }
}
console.log("Room dimension calculations passed.");
