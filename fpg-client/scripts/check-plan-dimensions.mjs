import assert from "node:assert/strict";
import { calculatePlanDimensions, normalizeBoundary } from "../src/visualization/plan-dimensions.ts";

const point = (x, y) => ({ x, y });
const values = (plan, category, axis) => calculatePlanDimensions(plan)
  .filter(item => item.category === category && item.axis === axis)
  .map(item => item.length)
  .sort((a, b) => a - b);

const rectangle = [point(0, 0), point(100, 0), point(100, 60), point(0, 60)];
const rectangleMeasures = calculatePlanDimensions({ boundary: rectangle });
assert.equal(rectangleMeasures.length, 2, "a rectangle has only its two overall dimensions");
assert.deepEqual(values({ boundary: rectangle }, "overall", "x"), [100]);
assert.deepEqual(values({ boundary: rectangle }, "overall", "y"), [60]);

const lShape = [point(0, 0), point(100, 0), point(100, 40), point(60, 40), point(60, 80), point(0, 80)];
const lMeasures = calculatePlanDimensions({ boundary: lShape });
assert.deepEqual(values({ boundary: lShape }, "overall", "x"), [100]);
assert.deepEqual(values({ boundary: lShape }, "overall", "y"), [80]);
assert.ok(lMeasures.some(item => item.category === "exterior" && item.axis === "x" && item.length === 40));
assert.ok(lMeasures.some(item => item.category === "exterior" && item.axis === "y" && item.length === 40));

const redundant = [point(0, 0), point(50, 0), point(100, 0), point(100, 60), point(0, 60), point(0, 0)];
const original = structuredClone(redundant);
assert.deepEqual(normalizeBoundary(redundant), rectangle);
assert.deepEqual(redundant, original, "normalization does not mutate source geometry");
assert.equal(calculatePlanDimensions({ boundary: redundant }).length, 2);

const smallRecess = [point(0, 0), point(100, 0), point(100, 60), point(55, 60), point(55, 57), point(45, 57), point(45, 60), point(0, 60)];
assert.ok(calculatePlanDimensions({ boundary: smallRecess }).every(item => item.category !== "exterior" || item.length >= 5));

const almostOverall = [point(0, 0), point(100, 0), point(100, 60), point(94, 60), point(94, 50), point(0, 50)];
assert.ok(!calculatePlanDimensions({ boundary: almostOverall }).some(item => item.category === "exterior" && item.axis === "x" && item.length === 94), "an almost-overall edge is not repeated as a detailed span");

const repeatedProjection = [point(0, 0), point(100, 0), point(100, 20), point(60, 20), point(60, 40), point(100, 40), point(100, 60), point(0, 60)];
assert.equal(calculatePlanDimensions({ boundary: repeatedProjection }).filter(item => item.category === "exterior" && item.axis === "x" && item.length === 40).length, 1, "the same projected exterior span is rendered once");

const diagonal = [point(0, 0), point(100, 0), point(80, 60), point(0, 60)];
const diagonalMeasures = calculatePlanDimensions({ boundary: diagonal });
assert.deepEqual(values({ boundary: diagonal }, "overall", "x"), [100]);
assert.deepEqual(values({ boundary: diagonal }, "overall", "y"), [60]);
assert.ok(diagonalMeasures.some(item => item.category === "exterior" && item.axis === "x" && item.length === 80));
assert.ok(diagonalMeasures.every(item => item.category !== "exterior" || Math.abs(item.length - Math.hypot(20, 60)) > 1));

console.log("Plan dimension calculations passed.");
