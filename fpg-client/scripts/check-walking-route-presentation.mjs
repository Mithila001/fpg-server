import assert from "node:assert/strict";
import { assignRouteElevations, interpolateRoute, resampleRoute } from "../src/visualization/walking-route-presentation.ts";

const shared = [[{ x: 0, y: 0 }, { x: 20, y: 0 }], [{ x: 0, y: 0.5 }, { x: 20, y: 0.5 }]];
assert.deepEqual(assignRouteElevations(shared), [2, 9.92], "two occupied levels span the range below marker clearance");
assert.equal(assignRouteElevations([shared[0]])[0], 5.96, "one occupied level sits at the available range midpoint");
const subdividedOverlap = assignRouteElevations([[{ x: 0, y: 0 }, { x: 20, y: 0 }],
  [{ x: 5, y: 0.5 }, { x: 10, y: 0.5 }, { x: 15, y: 0.5 }]]);
assert.notEqual(subdividedOverlap[0], subdividedOverlap[1], "a long segment conflicts with a subdivided overlapping run");
const distant = assignRouteElevations([shared[0], [{ x: 0, y: 20 }, { x: 20, y: 20 }]]);
assert.equal(distant[0], distant[1], "nonconflicting routes reuse a level");
const crossed = assignRouteElevations([[{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 0, y: 10 }, { x: 10, y: 0 }]]);
assert.notEqual(crossed[0], crossed[1], "crossing routes get separate levels");
const crowded = Array.from({ length: 14 }, (_, index) => [{ x: 0, y: index * 0.1 }, { x: 20, y: index * 0.1 }]);
const crowdedLevels = assignRouteElevations(crowded);
assert.ok(Math.max(...crowdedLevels) <= 9.92 + 1e-8, "ribbon base stays below the marker-adjusted height limit");
assert.ok(Math.min(...crowdedLevels.slice(1).map((level, index) => level - crowdedLevels[index])) < 1, "spacing reduces when the stack is crowded");
const tripleStack = assignRouteElevations([
  [{ x: 0, y: 0 }, { x: 20, y: 0 }], [{ x: 0, y: 0.5 }, { x: 20, y: 0.5 }], [{ x: 0, y: 1 }, { x: 20, y: 1 }],
]);
assert.deepEqual(tripleStack, [2, 5.96, 9.92], "three occupied levels distribute evenly across the range");
const sampled = resampleRoute([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 3);
assert.deepEqual(sampled, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
const featureSampled = resampleRoute([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 5 }], 7);
assert.equal(featureSampled.length, 7, "feature-preserving resampling keeps route correspondence count");
assert.ok(featureSampled.some(point => point.x === 5 && point.y === 0) && featureSampled.some(point => point.x === 5 && point.y === 5),
  "resampling retains short-section curve boundaries");
assert.deepEqual(interpolateRoute([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 10 }, { x: 10, y: 10 }], 0.5, 3),
  [{ x: 0, y: 5 }, { x: 5, y: 5 }, { x: 10, y: 5 }]);
