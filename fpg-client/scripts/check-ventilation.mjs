import assert from "node:assert/strict";
import { build } from "esbuild";

const modules = await Promise.all(["src/generation/ventilation-evaluation.ts", "src/visualization/ventilation-heatmap.ts"].map(async entry => {
  const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`);
}));
const evaluationModule = modules.find(module => module.ventilationEvaluation);
const fieldModule = modules.find(module => module.sampleVentilationField);
const rectangle = (x0, y0, x1, y1) => ({ points: [{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}] });
const summary = key => [key, { weighted_mean: key.endsWith("ach") ? 2.5 : 0.4, minimum: null, maximum: null, minimum_direction: null, maximum_direction: null, coverage_weight: 1, status: "complete", weighted_mean_unbounded: false, maximum_unbounded: false }];
const ventilation = { type: "ventilation", status: "complete", overall_score: 75, weakest_room_id: "bedroom", rooms: [
  { room_id: "bedroom", room_type: "bedroom", eligible: true, target_age_based_ach: 2, importance_weight: 1, directional_scores: [], weighted_mean_directional_score: 75, worst_direction_score: 50, worst_direction: "north", reliability_score: 60, reliable_directions: [], unreliable_directions: [], unavailable_directions: [], score: 75, complete: true, findings: [] },
  { room_id: "garage", room_type: "garage", eligible: false, target_age_based_ach: null, importance_weight: null, directional_scores: [], weighted_mean_directional_score: null, worst_direction_score: null, worst_direction: null, reliability_score: null, reliable_directions: [], unreliable_directions: [], unavailable_directions: [], score: null, complete: false, findings: [] },
], analysis: { status: "complete", scenario: "aggregate", ceiling_height_m: 2.7, reference_wind_speed_mps: 3, directional_weights: [], nodes: [
  { id: "room:bedroom", kind: "room", room_id: "bedroom", room_type: "bedroom", geometry: rectangle(0,0,10,10), volume_m3: 1, area_m2: 1, section_index: null, exposure_directions: [] },
  { id: "room:garage", kind: "room", room_id: "garage", room_type: "garage", geometry: rectangle(30,0,40,10), volume_m3: 1, area_m2: 1, section_index: null, exposure_directions: [] },
  { id: "room:hallway:0", kind: "hallway_section", room_id: "hallway", room_type: "hallway", geometry: rectangle(10,0,20,10), volume_m3: 1, area_m2: 1, section_index: 0, exposure_directions: [] },
], connections: [{ start_node_id: "room:bedroom", end_node_id: "room:hallway:0", opening_id: "door-1", is_synthetic: false, is_virtual: false, geometry: [{x:10,y:4},{x:10,y:6}] }], directions: [],
  rooms: [{ room_id: "bedroom", room_type: "bedroom", metric_summaries: [summary("age_based_ach"),summary("total_ach"),summary("direct_outdoor_ach")], section_geometries: [["room:bedroom",rectangle(0,0,10,10)]], status: "complete" }],
  hallway_sections: [{ room_id: "hallway", room_type: "hallway", node_id: "room:hallway:0", metric_summaries: [summary("age_based_ach"),summary("total_ach"),summary("direct_outdoor_ach")], status: "complete" }],
} };
const saved = { floor_plan: { openings: [{ id: "door-1" }] }, evaluations: [{ key: "natural_ventilation", score: 75, visualization: ventilation }] };
const prepared = evaluationModule.ventilationEvaluation(saved);
assert.equal(prepared.score, 75);
assert.equal(prepared.regions.length, 2, "eligible room and hallway section should produce field regions");
assert.equal(prepared.transitions.length, 1, "only opening-associated links between evaluated regions should blend");
assert.ok(prepared.availableMetrics.includes("age_based_ach"));
assert.ok(!prepared.regions.some(region => region.id.includes("garage")), "garage geometry must not enter the evaluated field");
assert.equal(prepared.visualization.analysis.connections.length, 1, "network and opening association data should remain available");
const unavailableMetric = { ...saved, evaluations: [{ ...saved.evaluations[0], visualization: { ...ventilation, analysis: { ...ventilation.analysis, rooms: ventilation.analysis.rooms.map(room => ({ ...room, metric_summaries: room.metric_summaries.map(([key, value]) => key === "age_based_ach" ? [key, { ...value, weighted_mean: 0, status: "stagnant" }] : [key, value]) })) } } }] };
assert.equal(evaluationModule.ventilationEvaluation(unavailableMetric).regions[0].values.age_based_ach, null, "stagnant metrics must stay unavailable instead of becoming zero");

const noVentilation = { ...saved, evaluations: [] };
assert.deepEqual(evaluationModule.ventilationEvaluation(noVentilation).regions, []);
const scoreOnly = { ...saved, evaluations: saved.evaluations.map(item => ({ ...item, visualization: { ...item.visualization, analysis: null } })) };
assert.equal(evaluationModule.ventilationEvaluation(scoreOnly).score, prepared.score);
assert.equal(evaluationModule.ventilationEvaluation(scoreOnly).availableMetrics.length, 0);

const regions = [
  { id: "left", points: [{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}], values: { quality: 20 } },
  { id: "right", points: [{x:10,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10}], values: { quality: 80 } },
  { id: "unknown", points: [{x:30,y:0},{x:40,y:0},{x:40,y:10},{x:30,y:10}], values: { quality: null } },
];
const transitions = [{ start: "left", end: "right", points: [{x:10,y:4},{x:10,y:6}] }];
const leftTransition = fieldModule.sampleVentilationField(regions, transitions, "quality", {x:9,y:5});
const rightTransition = fieldModule.sampleVentilationField(regions, transitions, "quality", {x:11,y:5});
assert.ok(typeof leftTransition === "number" && typeof rightTransition === "number" && Math.abs(rightTransition - leftTransition) < 7, "connected openings should blend neighboring room metrics");
assert.equal(fieldModule.sampleVentilationField(regions, transitions, "quality", {x:35,y:5}), null);
assert.equal(fieldModule.sampleVentilationField(regions, transitions, "quality", {x:25,y:5}), undefined);
console.log("ventilation payload, missing-data, geometry-mask, and opening-transition checks passed");
