import assert from "node:assert/strict";
import { airStreams, rooms, walkingRoutes, walls } from "../src/pages/home-showcase-plan.ts";

// Compare unit-length edges so a long wall can cover boundaries from several rooms.
function edges(axis, fixed, start, end) {
  return Array.from({ length: end - start }, (_, step) => `${axis}:${fixed}:${start + step}`);
}

const wallEdges = walls.flatMap(([axis, fixed, start, end, openings = []]) => {
  let previous = start;
  for (const [from, to] of openings) {
    assert.ok(from > previous && from < to && to < end, "openings are ordered and inside their wall");
    previous = to;
  }
  return edges(axis, fixed, start, end);
});
const roomEdges = rooms.flatMap(({ refined: [x, y, w, h] }) => [
  ...edges("h", y, x, x + w),
  ...edges("h", y + h, x, x + w),
  ...edges("v", x, y, y + h),
  ...edges("v", x + w, y, y + h),
]);
assert.deepEqual(new Set(wallEdges), new Set(roomEdges));
assert.equal(wallEdges.length, new Set(wallEdges).size, "walls are rendered once");
assert.equal(new Set(rooms.map(room => room.id)).size, rooms.length);

const roomsAtEntry = walls.flatMap(([axis, fixed, , , openings = []]) =>
  openings.filter(([, , kind, swing]) => kind === "entry" && swing).map(([from, to]) => {
    const center = (from + to) / 2;
    return rooms.filter(({ refined: [x, y, w, h] }) => axis === "h"
      ? (fixed === y || fixed === y + h) && center > x && center < x + w
      : (fixed === x || fixed === x + w) && center > y && center < y + h)
      .map(room => room.id).sort();
  }));
assert.deepEqual(roomsAtEntry, [["living", "veranda"]]);

for (const layout of ["initial", "refined"]) {
  const cells = new Set();
  for (const room of rooms) {
    const [x, y, w, h] = room[layout];
    assert.ok(x >= 80 && y >= 43 && x + w <= 400 && y + h <= 237);
    for (let xx = x; xx < x + w; xx++) {
      for (let yy = y; yy < y + h; yy++) {
        const cell = `${xx},${yy}`;
        assert.ok(!cells.has(cell), `${layout} rooms overlap at ${cell}`);
        cells.add(cell);
      }
    }
  }
  if (layout === "refined") assert.equal(cells.size, 320 * 194, "refined rooms fully tile the envelope");
}

for (const [paths, ventilation] of [[walkingRoutes, false], [airStreams, true]]) {
  for (const points of paths) {
    for (const [[x1, y1], [x2, y2]] of points.slice(1).map((point, index) => [points[index], point])) {
      for (const [axis, fixed, start, end, openings = []] of walls) {
        const [a, b, alongA, alongB] = axis === "h" ? [y1, y2, x1, x2] : [x1, x2, y1, y2];
        assert.ok(a !== fixed || b !== fixed || Math.max(alongA, alongB) < start ||
          Math.min(alongA, alongB) > end, "overlay cannot run along a wall");
        if (a === b) continue;
        const fraction = (fixed - a) / (b - a);
        const crossing = alongA + fraction * (alongB - alongA);
        if (fraction < 0 || fraction > 1 || crossing < start || crossing > end) continue;
        assert.ok(openings.some(([from, to, kind]) =>
          crossing >= from + 3 && crossing <= to - 3 && (ventilation || kind !== "window")),
        `overlay crosses solid wall at ${axis} ${fixed}, ${crossing}`);
      }
    }
  }
}

console.log("Homepage fixture geometry, openings and overlay crossings passed.");
