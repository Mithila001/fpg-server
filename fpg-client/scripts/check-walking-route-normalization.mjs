import assert from "node:assert/strict";
import { normalizeTurnClusters } from "../src/visualization/walking-route-normalization.ts";

const straightWithWiggle = [
  { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0.8 }, { x: 5, y: 0 }, { x: 7.4, y: 0 }, { x: 10, y: 0 },
];
const normalized = normalizeTurnClusters(straightWithWiggle, () => true);
assert.deepEqual([normalized[0], normalized.at(-1)], [straightWithWiggle[0], straightWithWiggle.at(-1)], "a local curve keeps the route endpoints");
assert.ok(normalized.length > straightWithWiggle.length && normalized.some(point => point.y > 0.5), "a short multi-turn cluster becomes a sampled local curve");
assert.ok(normalized.slice(1, -1).every(point => point.x >= 0 && point.x <= 10), "the local curve stays within the nearby route span");
const clearanceLimited = normalizeTurnClusters(straightWithWiggle, path => Math.max(...path.map(point => point.y)) < 0.5);
assert.ok(clearanceLimited.length > straightWithWiggle.length && Math.max(...clearanceLimited.map(point => point.y)) < 0.5,
  "a rejected full curve retries with a smaller clearance-safe transition");
assert.deepEqual(straightWithWiggle[2], { x: 4, y: 0.8 }, "normalization does not mutate analytical points");

const rejected = normalizeTurnClusters(straightWithWiggle, () => false);
assert.deepEqual(rejected, straightWithWiggle, "a clearance rejection keeps the original valid path");
assert.notEqual(rejected[0], straightWithWiggle[0], "fallback points are copied");

const longStraights = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 21, y: 0.8 }, { x: 22, y: 0 }, { x: 42, y: 0 }];
const roundedLongStraights = normalizeTurnClusters(longStraights, () => true);
assert.deepEqual([roundedLongStraights[0], roundedLongStraights.at(-1)], [longStraights[0], longStraights.at(-1)], "long straight sections preserve their endpoints");
assert.ok(roundedLongStraights.every(point => point.y >= 0 && point.y <= 0.8), "local smoothing does not bow far from a shallow bend");

const majorTurn = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 3, y: 10 }];
assert.deepEqual(normalizeTurnClusters(majorTurn, () => true), majorTurn, "an intentional major turn is retained");

const tooFar = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 2.1 }, { x: 5, y: 0 }, { x: 8, y: 0 }];
assert.deepEqual(normalizeTurnClusters(tooFar, () => true, { maxDeviation: 0.01 }), tooFar, "a curve that exceeds its deviation budget is rejected");

console.log("Walking route normalization checks passed.");

