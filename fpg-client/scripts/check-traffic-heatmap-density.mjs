import assert from "node:assert/strict";
import { preparePresentationHeatmap } from "../src/visualization/traffic-heatmap-density.ts";
import { routeIsWalkable, trimRouteEndpoints } from "../src/visualization/walking-routes.ts";

const rooms = [
  { id: "source", room_type: "bedroom", name: "Source", boundary: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }] },
  { id: "destination", room_type: "bedroom", name: "Destination", boundary: [{ x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 100 }] },
];
const plan = {
  project_units_per_meter: 10,
  boundary: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
  rooms,
  walls: [{ id: "partition", kind: "interior", start: { x: 50, y: 0 }, end: { x: 50, y: 100 }, room_ids: ["source", "destination"] }],
  openings: [{ id: "door", opening_type: "door", purpose: "passage", start: { x: 50, y: 50 }, end: { x: 50, y: 60 }, connected_room_ids: ["source", "destination"] }],
};
const route = (points, source_id = "source", destination_id = "destination") => ({
  source_id, destination_id, distance: 60, direct_distance: 40, detour_ratio: 1.5, score: 80,
  distance_score: 80, detour_score: 80, points: points.map(({ x, y }) => [x, y]), reason: null, private_transit_ids: [],
});
const traffic = (routes, cells = [[10, 50, 1], [40, 50, 1], [80, 50, 1]]) => ({
  type: "traffic", rules: [{ rule_id: "daily", weight: 1, score: 80, routes }],
  rooms: null, clearance: 2, components: null, hallway_utilization: null, heatmap: { cell_size: 10, cells },
});

const mainRoute = route([{ x: 20, y: 55 }, { x: 80, y: 55 }]);
const originalPoints = structuredClone(mainRoute.points);
const trimmed = preparePresentationHeatmap(traffic([mainRoute]), plan);
assert.equal(trimmed.cells[0][2], 0, "source endpoint cell contribution is suppressed");
assert.equal(trimmed.cells[2][2], 0, "destination endpoint cell contribution is suppressed");
assert.equal(trimmed.cells[1][2], 1, "doorway-crossing cell remains unchanged");
assert.equal(routeIsWalkable(trimRouteEndpoints(mainRoute.points.map(([x, y]) => ({ x, y })), mainRoute, plan), plan), true, "endpoint trimming preserves a real doorway crossing");
assert.deepEqual(mainRoute.points, originalPoints, "presentation trimming does not mutate analytical route points");

const short = route([{ x: 20, y: 55 }, { x: 25, y: 55 }], "source", "source");
const shortTrimmed = trimRouteEndpoints(short.points.map(([x, y]) => ({ x, y })), short, plan);
assert.ok(shortTrimmed.length >= 2, "short route trimming retains a drawable path");
assert.ok(shortTrimmed[0].x >= 20 && shortTrimmed.at(-1).x <= 25, "short route trimming stays within original endpoints");
assert.ok(shortTrimmed.at(-1).x - shortTrimmed[0].x >= 3, "short route trim stays bounded rather than consuming most of the path");

const overlapping = route([{ x: 10, y: 30 }, { x: 10, y: 55 }, { x: 90, y: 55 }, { x: 90, y: 30 }], "destination", "source");
const sharedCell = [[10, 50, 1]];
const twoRouteValue = preparePresentationHeatmap(traffic([mainRoute, overlapping], sharedCell), plan).cells[0][2];
const endpointOnlyValue = preparePresentationHeatmap(traffic([mainRoute], sharedCell), plan).cells[0][2];
assert.ok(twoRouteValue > endpointOnlyValue, "a through-route retains its separate contribution where another route endpoint is trimmed");
assert.ok(twoRouteValue > 0, "trimming one route does not erase overlapping through traffic");

const unchanged = traffic([route([{ x: 10, y: 10 }, { x: 90, y: 90 }], "missing-source", "missing-destination")], [[40, 40, 0.4]]);
assert.equal(preparePresentationHeatmap(unchanged, plan), unchanged.heatmap, "unaffected cells preserve the original heatmap object");
console.log("Traffic heatmap endpoint-density checks passed.");
