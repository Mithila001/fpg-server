import assert from "node:assert/strict";
import { assignRouteElevations, interpolateRoute, resampleRoute } from "../src/visualization/walking-route-presentation.ts";

const shared = [[{ x: 0, y: 0 }, { x: 20, y: 0 }], [{ x: 0, y: 0.5 }, { x: 20, y: 0.5 }]];
const sharedLevels = assignRouteElevations(shared, 0.16);
assert.notEqual(sharedLevels[0], sharedLevels[1], "routes sharing a meaningful run get separate levels");
const subdividedOverlap = assignRouteElevations([[{ x: 0, y: 0 }, { x: 20, y: 0 }],
  [{ x: 5, y: 0.5 }, { x: 10, y: 0.5 }, { x: 15, y: 0.5 }]], 0.16);
assert.notEqual(subdividedOverlap[0], subdividedOverlap[1], "a long segment conflicts with a subdivided overlapping run");
const distant = assignRouteElevations([shared[0], [{ x: 0, y: 20 }, { x: 20, y: 20 }]], 0.16);
assert.equal(distant[0], distant[1], "nonconflicting routes reuse a level");
const crossed = assignRouteElevations([[{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 0, y: 10 }, { x: 10, y: 0 }]], 0.16);
assert.notEqual(crossed[0], crossed[1], "crossing routes get separate levels");
const crowded = Array.from({ length: 14 }, (_, index) => [{ x: 0, y: index * 0.1 }, { x: 20, y: index * 0.1 }]);
const crowdedLevels = assignRouteElevations(crowded, 0.16, 10, 1);
assert.ok(Math.max(...crowdedLevels) <= 10.16 + 1e-8, "stack remains within the one metre height budget");
assert.ok(Math.min(...crowdedLevels.slice(1).map((level, index) => level - crowdedLevels[index])) < 1, "spacing reduces when the stack is crowded");
const sampled = resampleRoute([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 3);
assert.deepEqual(sampled, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
assert.deepEqual(interpolateRoute([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 10 }, { x: 10, y: 10 }], 0.5, 3),
  [{ x: 0, y: 5 }, { x: 5, y: 5 }, { x: 10, y: 5 }]);
