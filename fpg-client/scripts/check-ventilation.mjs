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
const hallwayLink = { ...saved, evaluations: [{ ...saved.evaluations[0], visualization: { ...ventilation, analysis: { ...ventilation.analysis,
  nodes: [...ventilation.analysis.nodes, { ...ventilation.analysis.nodes[2], id: "hallway:second", geometry: rectangle(20,0,30,10) }],
  hallway_sections: [...ventilation.analysis.hallway_sections, { ...ventilation.analysis.hallway_sections[0], node_id: "hallway:second" }],
  connections: [...ventilation.analysis.connections, { start_node_id: "room:hallway:0", end_node_id: "hallway:second", opening_id: null, is_synthetic: false, is_virtual: true, geometry: [{x:20,y:0},{x:20,y:10}] }],
} } }] };
assert.equal(evaluationModule.ventilationEvaluation(hallwayLink).transitions.at(-1).kind, "hallway", "adjacent sections of one hallway blend at all heights");
assert.ok(prepared.availableMetrics.includes("age_based_ach"));
assert.ok(!prepared.regions.some(region => region.id.includes("garage")), "garage geometry must not enter the evaluated field");
assert.equal(prepared.visualization.analysis.connections.length, 1, "network and opening association data should remain available");
const unavailableMetric = { ...saved, evaluations: [{ ...saved.evaluations[0], visualization: { ...ventilation, analysis: { ...ventilation.analysis, rooms: ventilation.analysis.rooms.map(room => ({ ...room, metric_summaries: room.metric_summaries.map(([key, value]) => key === "age_based_ach" ? [key, { ...value, weighted_mean: 0, status: "stagnant" }] : [key, value]) })) } } }] };
assert.equal(evaluationModule.ventilationEvaluation(unavailableMetric).regions[0].values.age_based_ach, null, "stagnant metrics must stay unavailable instead of becoming zero");
assert.equal(evaluationModule.ventilationEvaluation(unavailableMetric).regions[0].states.age_based_ach, "stagnant", "stagnation remains distinguishable from unavailable data");
const boundedPresentation = { ...saved, evaluations: [{ ...saved.evaluations[0], visualization: { ...ventilation, analysis: { ...ventilation.analysis, rooms: ventilation.analysis.rooms.map(room => ({ ...room, metric_summaries: room.metric_summaries.map(([key, value]) => key === "age_based_ach" ? [key, { ...value, weighted_mean: null, weighted_mean_unbounded: true }] : [key, value]) })) } } }] };
const unboundedRegion = evaluationModule.ventilationEvaluation(boundedPresentation).regions[0];
assert.equal(unboundedRegion.values.age_based_ach, null, "unbounded analytical values remain null");
assert.equal(unboundedRegion.states.age_based_ach, "unbounded", "unbounded values remain distinct in presentation metadata");

const physical = { age_based_ach: 3.5, total_ach: 7, direct_outdoor_ach: 1.2, metric_status: "available", air_age_status: "available" };
const directional = { ...saved, evaluations: [{ ...saved.evaluations[0], visualization: { ...ventilation,
  rooms: ventilation.rooms.map(room => room.room_id === "bedroom" ? { ...room, worst_direction: "back_left", directional_scores: [{ wind_direction: "front", direction_status: "complete", score: 64 }] } : room),
  analysis: { ...ventilation.analysis, directions: [{ wind_direction: "front", weight: .4, status: "complete", physical_metrics: { nodes: [], airflows: [], rooms: [] } }], rooms: ventilation.analysis.rooms.map(room => ({ ...room, directional_metrics: [{ wind_direction: "front", metrics: physical }] })) },
} }] };
const directionalField = evaluationModule.ventilationEvaluation(directional, "front");
assert.equal(directionalField.regions[0].values.quality, 64);
assert.equal(directionalField.regions[0].values.age_based_ach, 3.5);
assert.equal(directionalField.regions[0].values.reliability, null);
assert.ok(!directionalField.availableMetrics.includes("reliability"));
assert.equal(directionalField.directions[0].weight, .4);
assert.equal(evaluationModule.ventilationRoomInspection(directional,"bedroom","front").values.total_ach, 7);
assert.equal(evaluationModule.ventilationRoomInspection(directional,"bedroom",null).weakest, "back_left");
assert.equal(evaluationModule.ventilationEvaluation(directional,"missing").regions[0].values.total_ach, null);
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
assert.equal(fieldModule.sampleVentilationField([{ id: "zero", points: rectangle(0,0,10,10).points, values: { age_based_ach: 0 } }], [], "age_based_ach", {x:5,y:5}), 0, "a measured zero remains a valid numeric value");
assert.equal(fieldModule.sampleVentilationField([{ id: "stagnant", points: rectangle(0,0,10,10).points, values: { age_based_ach: null }, states: { age_based_ach: "stagnant" } }], [], "age_based_ach", {x:5,y:5}), 0, "stagnation maps to the zero end of the presentation scale");
assert.equal(fieldModule.sampleVentilationField([{ id: "unbounded", points: rectangle(0,0,10,10).points, values: { age_based_ach: null }, states: { age_based_ach: "unbounded" } }], [], "age_based_ach", {x:5,y:5}), 10, "unbounded presentation values use the visible scale cap");
console.log("ventilation payload, missing-data, geometry-mask, and opening-transition checks passed");

// Presentation changes must update uniforms without replacing GPU resources.
globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#66aa55" });
const THREE = await import("three");
const overlay = new fieldModule.VentilationHeatmapOverlay(() => {});
const plan = { project_units_per_meter: 10, boundary: rectangle(0, 0, 20, 10).points, rooms: [], walls: [], openings: [] };
overlay.setField(regions.slice(0, 2), transitions, "quality", plan, "light", .7);
const mesh = overlay.group.children[0], geometry = mesh.geometry, texture = mesh.material.uniforms.field.value;
const camera = new THREE.OrthographicCamera();
camera.updateMatrixWorld();
overlay.setPresentation(.5, 14, camera);
assert.equal(mesh.material.uniforms.height.value, 14 - .17);
assert.equal(mesh.material.uniforms.progress.value, .5);
overlay.setPresentation(1, 30, camera);
assert.equal(mesh.geometry, geometry);
assert.equal(mesh.material.uniforms.field.value, texture);
assert.equal(geometry.drawRange.start, 6);
overlay.setPresentation(0, .22, camera);
assert.equal(geometry.drawRange.count, 6);
// A thicker rendered wall is bridged only inside its actual clipped doorway.
const separated = [
  { ...regions[0], points: rectangle(0, 0, 9.1, 10).points },
  { ...regions[1], points: rectangle(10.9, 0, 20, 10).points },
];
const door = { id: "passage", opening_type: "door", purpose: "room_connection", start: {x:10,y:4}, end: {x:10,y:6}, connected_room_ids: ["a", "b"] };
const wall = { id: "wall", start: {x:10,y:0}, end: {x:10,y:10}, kind: "exterior", room_ids: ["a", "b"] };
const passagePlan = { ...plan, rooms: [{id:"a",room_type:"bedroom"},{id:"b",room_type:"hallway"}], walls: [wall], openings: [door] };
overlay.setField(separated, [{ ...transitions[0], openingId: "passage" }], "quality", passagePlan, "light", .7);
assert.equal(overlay.group.children[0].geometry, geometry, "field changes within the same bounds reuse slice geometry");
const field = overlay.group.children[0].material.uniforms.blendedField.value.image;
const alphaAt = (x,y) => field.data[(Math.floor((10-y)/10*field.height)*field.width + Math.floor(x/20*field.width))*4+3];
assert.equal(alphaAt(10.875, 5), 255, "passage reaches the edge of the actual 1.8-unit wall");
assert.equal(alphaAt(10.875, 3), 0, "solid wall remains outside the field");
assert.equal(alphaAt(10.875, 6.5), 0, "passage does not extend past the opening endpoint");
const oldTexture = overlay.group.children[0].material.uniforms.field.value;
let disposed = false;
oldTexture.addEventListener("dispose", () => { disposed = true; });
overlay.setField(separated, [{ ...transitions[0], openingId: "passage", kind: "arch" }], "quality", { ...passagePlan, openings: [{ ...door, purpose: "cased_opening" }] }, "dark", .5);
assert.equal(overlay.group.children[0].geometry, geometry, "appearance changes reuse geometry");
assert.ok(disposed, "replaced spatial textures are disposed");
const headImage = overlay.group.children[0].material.uniforms.openingHeads.value.image;
const headAt = (x,y) => headImage.data[Math.floor((10-y)/10*headImage.height)*headImage.width + Math.floor(x/20*headImage.width)];
assert.ok(headAt(10.125, 5) > headAt(10.125, 4.125), "arched passage head follows its curved opening");
const perspective = new THREE.PerspectiveCamera(); perspective.position.set(5, 20, 5); perspective.updateMatrixWorld();
overlay.setPresentation(1, 40, perspective);
assert.equal(overlay.group.children[0].material.uniforms.height.value, 40 - .17);
overlay.setVisible(false); assert.equal(overlay.group.visible, false);
overlay.setVisible(true); assert.equal(overlay.group.visible, true);
overlay.dispose();
assert.equal(overlay.group.children.length, 0);
console.log("ventilation presentation and resource reuse checks passed");
