import assert from "node:assert/strict";
import { normalizeTurnClusters } from "../src/visualization/walking-route-normalization.ts";

const straightWithWiggle = [
  { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0.8 }, { x: 5, y: 0 }, { x: 7.4, y: 0 }, { x: 10, y: 0 },
];
const normalized = normalizeTurnClusters(straightWithWiggle, () => true);
assert.deepEqual(normalized, [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 7.4, y: 0 }, { x: 10, y: 0 }], "a short low-deviation cluster collapses to its chord");
assert.deepEqual(straightWithWiggle[2], { x: 4, y: 0.8 }, "normalization does not mutate analytical points");

const rejected = normalizeTurnClusters(straightWithWiggle, path => path.length !== 4);
assert.deepEqual(rejected, straightWithWiggle, "a clearance rejection keeps the original valid path");
assert.notEqual(rejected[0], straightWithWiggle[0], "fallback points are copied");

const longStraights = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 21, y: 0.8 }, { x: 22, y: 0 }, { x: 42, y: 0 }];
assert.deepEqual(normalizeTurnClusters(longStraights, () => true), longStraights, "long straight sections keep their vertices and direction");

const majorTurn = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 3, y: 10 }];
assert.deepEqual(normalizeTurnClusters(majorTurn, () => true), majorTurn, "an intentional major turn is retained");

const tooFar = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 2.1 }, { x: 5, y: 0 }, { x: 8, y: 0 }];
assert.deepEqual(normalizeTurnClusters(tooFar, () => true), tooFar, "deviation above two project units is not simplified");

console.log("Walking route normalization checks passed.");

