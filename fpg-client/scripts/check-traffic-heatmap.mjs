import assert from "node:assert/strict";
import { buildHeatmapDensity, heatmapValid } from "../src/visualization/traffic-heatmap.ts";

const bounds = { minX: 0, maxX: 20, minY: 0, maxY: 20, width: 20, height: 20 };
const density = (cells, cell_size = 2) => buildHeatmapDensity({ cell_size, cells }, bounds, 80, 80);

assert.equal(heatmapValid({ cell_size: 2, cells: [[10, 10, 0.4]] }), true);
assert.equal(heatmapValid({ cell_size: 2, cells: [[10, 10, -0.1]] }), false, "negative relative density is rejected");
assert.equal(density([[10, 10, 0]]), null, "zero-only heatmaps have no visible field");

const single = density([[10, 10, 0.4]]);
assert.equal(single[40 * 80 + 40], 1, "visual density normalizes the strongest supplied cell to one");
assert.equal(single[0], 0, "heatmap influence stays local to supplied cells");
assert.ok(single[40 * 80 + 44] < single[40 * 80 + 40] && single[40 * 80 + 44] > 0, "covered density fades smoothly away from a cell center");

const overlapping = density([[10, 10, 0.4], [11, 10, 0.4]]);
assert.ok(overlapping[40 * 80 + 44] > single[40 * 80 + 44], "neighboring cells blend smoothly");

const largerCells = density([[10, 10, 0.4]], 12);
assert.ok(largerCells[40 * 80 + 48] > single[40 * 80 + 48], "spread follows larger payload cell sizes");
console.log("Traffic heatmap density checks passed.");
