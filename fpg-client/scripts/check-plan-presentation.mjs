import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Raycaster, Vector3 } from "three";

const bundle = await build({
  stdin: { contents: 'export { buildPlan, presentPlan, disposeTree } from "./src/visualization/plan-geometry.ts"; export { sampleFloorPlan } from "./src/visualization/sample-floor-plan.ts"; export { applyVisualizationAppearance } from "./src/visualization/colors.ts";', resolveDir: process.cwd() },
  bundle: true, platform: "node", format: "esm", write: false,
});
globalThis.document = { documentElement: {}, createElement: () => ({ getContext: () => ({ fillText() {}, clearRect() {}, measureText(text) { return { width: text.length * 55 }; } }) }) };
globalThis.HTMLCanvasElement = class {};
globalThis.getComputedStyle = () => ({ getPropertyValue: name => name.startsWith("--viz-dark-") ? "#303030" : "#808080" });
const { buildPlan, presentPlan, disposeTree, sampleFloorPlan, applyVisualizationAppearance } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const model = buildPlan(sampleFloorPlan);
assert.ok(model.foundation.children.length > 0, "foundation is part of the shared model");
const arch = model.details.children.find(mesh => mesh.userData.arch);
assert.ok(arch, "cased opening has an arch");
model.root.updateMatrixWorld(true);
assert.equal(new Raycaster(new Vector3(65, 20, -38.5), new Vector3(1, 0, 0)).intersectObject(arch).length, 0, "arch center remains open");
assert.ok(new Raycaster(new Vector3(65, 20, -34.2), new Vector3(1, 0, 0)).intersectObject(arch).length, "arch shoulder contains wall");
applyVisualizationAppearance(model.root, "dark");
assert.equal(model.walls.children[0].material.color.getHexString(), "303030", "theme updates wall materials");
assert.equal(model.foundation.children[0].material.color.getHexString(), "303030", "theme updates foundation materials");
const root = model.root, wallMeshes = [...model.walls.children], wallGeometries = wallMeshes.map(mesh => mesh.geometry);
const roomLabels = [...model.labels.children];
assert.equal(roomLabels.length, sampleFloorPlan.rooms.length);
assert.ok(roomLabels.every(label => label.isMesh && label.material.depthTest && !label.material.depthWrite && label.userData.roomLabel.name));
assert.equal(roomLabels.find(label => label.userData.roomLabel.id === "kitchen").userData.roomLabel.dimensions, "", "irregular rooms do not claim rectangular dimensions");
assert.ok(model.root.children.some(object => object.isMesh && object.material.isMeshBasicMaterial), "floors use unlit colors shared across modes");
assert.deepEqual(roomLabels.map(label => label.userData.roomLabel.id), sampleFloorPlan.rooms.map(room => room.id));
assert.ok(wallMeshes.length > 0 && model.symbols.children.length > 0 && model.details.children.length > 0);
presentPlan(model, "2d", 28, true, true);
assert.ok(model.walls.scale.y > 0 && model.symbols.visible && !model.details.visible && model.dimensions.visible);
assert.ok(model.labels.visible && roomLabels.every(label => label.position.y > 0 && label.scale.x > 0));
presentPlan(model, "2d", 28, true, false);
assert.ok(model.labels.visible && !model.dimensions.visible, "overall dimensions must not control room labels");
model.root.updateMatrixWorld(true);
const firstLabel = roomLabels[0];
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, 10, firstLabel.position.z), new Vector3(0, -1, 0)).intersectObject(firstLabel).length, "room label must face the 2D camera");
const wallRay = new Raycaster(new Vector3(45, 100, -10), new Vector3(0, -1, 0));
const wallHits = wallRay.intersectObjects(model.walls.children);
assert.ok(wallHits.length, "the interior wall must face the overhead camera");
assert.ok(wallHits[0].point.y > 0, "the interior wall must be in front of the floor surface");
const doorwayRay = new Raycaster(new Vector3(45, 100, -28), new Vector3(0, -1, 0));
assert.equal(doorwayRay.intersectObjects(model.walls.children).length, 0, "the doorway must remain open in plan view");
presentPlan(model, "3d", 28, true, true, .25);
assert.equal(model.walls.scale.y * model.constructionHeight, 7);
assert.equal(arch.material.clippingPlanes[0].constant, 7, "the arch is cut at the visible wall height");
assert.ok(model.symbols.visible && model.symbols.children[0].material.opacity > 0 && model.symbols.children[0].material.opacity < 1);
for (const detail of model.details.children.filter(mesh => mesh.visible && mesh.userData.verticalRange)) {
  const [bottom, top] = detail.userData.verticalRange;
  assert.ok(detail.position.y + (top - bottom) * detail.scale.y / 2 <= 7 + 1e-9);
}
presentPlan(model, "3d", 35, true, true);
assert.equal(model.walls.scale.y * model.constructionHeight, 35);
assert.ok(!model.symbols.visible && model.details.visible && model.dimensions.visible);
assert.deepEqual(model.labels.children, roomLabels);
assert.ok(roomLabels.every(label => label.position.y > 0 && label.scale.x > 0));
model.root.updateMatrixWorld(true);
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, 50, firstLabel.position.z), new Vector3(0, -1, 0)).intersectObject(firstLabel).length, "room label must face the 3D camera");
const observer = new Vector3(-20, 12, firstLabel.position.z);
const sightline = new Raycaster(observer, firstLabel.position.clone().sub(observer).normalize());
const wallBeforeLabel = sightline.intersectObjects(model.walls.children)[0];
const seenLabel = sightline.intersectObject(firstLabel)[0];
assert.ok(wallBeforeLabel && seenLabel && wallBeforeLabel.distance < seenLabel.distance, "a wall must occlude a room label behind it");
const windowRay = new Raycaster(new Vector3(18, 15, 10), new Vector3(0, 0, -1));
assert.ok(windowRay.intersectObjects(model.details.children).some(hit => hit.object.material.transparent), "window glazing must remain in the opening");
for (const lintel of model.details.children.filter(mesh => mesh.userData.lintelBottom !== undefined && !mesh.userData.arch)) {
  assert.equal(lintel.position.y + (model.constructionHeight - lintel.userData.lintelBottom) * lintel.scale.y / 2, 35);
}
for (const height of [5, 15, 22, 40]) {
  presentPlan(model, "3d", height, true, true);
  assert.equal(model.walls.scale.y * model.constructionHeight, height);
  for (const detail of model.details.children.filter(mesh => mesh.userData.verticalRange)) {
    const [bottom, top] = detail.userData.verticalRange;
    assert.equal(detail.visible, height > bottom);
    if (detail.visible) assert.ok(detail.position.y + (top-bottom)*detail.scale.y/2 <= height+1e-9);
  }
  assert.equal(arch.material.clippingPlanes[0].constant, height);
  for (const cap of model.details.children.filter(mesh => mesh.userData.archCap && mesh.visible)) {
    assert.equal(cap.position.y, height, "arch cut caps follow the selected height");
    assert.ok(cap.scale.x > 0);
  }
  assert.ok(model.dimensions.visible && model.dimensions.children.slice(-2).every(label => label.isMesh && label.material.depthTest));
}
presentPlan(model, "2d", 22, true, true);
assert.equal(model.root, root);
assert.deepEqual(model.walls.children, wallMeshes);
assert.deepEqual(model.walls.children.map(mesh => mesh.geometry), wallGeometries);
disposeTree(root);
const preview = buildPlan({ ...sampleFloorPlan, walls: [] }, true);
presentPlan(preview, "2d", 28, true, true);
assert.equal(preview.outlines.position.y, 0);
assert.equal(preview.symbols.position.y, 0);
presentPlan(preview, "3d", 28, true, true);
assert.equal(preview.outlines.position.y, 0);
assert.equal(preview.symbols.position.y, 0);
assert.ok(preview.symbols.visible && preview.outlines.children.length > 0);
disposeTree(preview.root);
const concave = buildPlan({ ...sampleFloorPlan, walls: [], openings: [], rooms: [{ id:"l", name:"L", room_type:"living_room", boundary:[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10},{x:10,y:20},{x:0,y:20}] }] });
concave.root.updateMatrixWorld(true);
const concaveLabel = concave.labels.children[0];
assert.ok(concaveLabel, "a concave room receives a label");
const labelWidth = concaveLabel.rotation.z ? concaveLabel.scale.y : concaveLabel.scale.x;
const labelHeight = concaveLabel.rotation.z ? concaveLabel.scale.x : concaveLabel.scale.y;
for (const x of [concaveLabel.position.x-labelWidth/2, concaveLabel.position.x+labelWidth/2]) for (const y of [-concaveLabel.position.z-labelHeight/2, -concaveLabel.position.z+labelHeight/2]) {
  assert.ok(x >= 1.2-1e-8 && y >= 1.2-1e-8 && x <= 18.8+1e-8 && y <= 18.8+1e-8 && (x <= 8.8+1e-8 || y <= 8.8+1e-8), "the complete label stays clear of the concave room boundary");
}
assert.ok(concave.apron.children.length, "concave building has a unified apron");
const apronHit = (x,y) => new Raycaster(new Vector3(x,5,-y),new Vector3(0,-1,0)).intersectObjects(concave.apron.children).length > 0;
assert.ok(apronHit(-3,5) && apronHit(15,13), "apron follows exterior and concave recess");
assert.ok(!apronHit(5,5) && !apronHit(19,19), "apron excludes building interior and distant notch");
assert.ok(new Raycaster(new Vector3(5, 5, -15), new Vector3(0,-1,0)).intersectObjects(concave.foundation.children).length, "foundation covers concave room");
assert.equal(new Raycaster(new Vector3(15, 5, -15), new Vector3(0,-1,0)).intersectObjects(concave.foundation.children).length, 0, "foundation leaves the notch empty");
disposeTree(concave.root);
const triangle = buildPlan({ ...sampleFloorPlan, walls: [], openings: [], rooms: [{ id:"t", name:"Triangular room", room_type:"living_room", boundary:[{x:0,y:0},{x:40,y:0},{x:20,y:40}] }] });
const triangleLabel = triangle.labels.children[0];
assert.ok(triangleLabel, "a sloped room receives a contained label");
const tw = triangleLabel.rotation.z ? triangleLabel.scale.y : triangleLabel.scale.x;
const th = triangleLabel.rotation.z ? triangleLabel.scale.x : triangleLabel.scale.y;
for (const x of [triangleLabel.position.x-tw/2, triangleLabel.position.x+tw/2]) for (const y of [-triangleLabel.position.z-th/2, -triangleLabel.position.z+th/2]) {
  assert.ok(y >= 0 && x >= y/2 && x <= 40-y/2, "label remains inside a sloped boundary");
}
disposeTree(triangle.root);
const special = buildPlan({
  ...sampleFloorPlan,
  rooms: [
    { id: "v", room_type: "veranda", name: "V", boundary: [{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}] },
    { id: "g", room_type: "garage", name: "G", boundary: [{x:10,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10}] },
  ],
  walls: [
    { id:"v-front", kind:"exterior", room_ids:["v"], start:{x:0,y:0}, end:{x:10,y:0} },
    { id:"g-front", kind:"exterior", room_ids:["g"], start:{x:10,y:0}, end:{x:20,y:0} },
    { id:"g-back", kind:"exterior", room_ids:["g"], start:{x:10,y:10}, end:{x:20,y:10} },
    { id:"shared", kind:"shared", room_ids:["v","g"], start:{x:10,y:0}, end:{x:10,y:10} },
  ], openings: [],
});
assert.equal(special.walls.children.length, 2, "remove veranda exterior and garage front while preserving shared and rear walls");
special.root.updateMatrixWorld(true);
assert.ok(special.apron.children.length, "adjacent rooms get an apron");
assert.equal(new Raycaster(new Vector3(10,5,-5),new Vector3(0,-1,0)).intersectObjects(special.apron.children).length,0,"no apron on shared room boundaries");
const dimensionLine = special.dimensions.children[0].geometry.getAttribute("position");
assert.equal(dimensionLine.getX(0), 0); assert.equal(dimensionLine.getX(1), 20);
const lengthLine = special.dimensions.children[1].geometry.getAttribute("position");
assert.equal(lengthLine.getZ(0), 0); assert.equal(lengthLine.getZ(1), -10);
special.root.updateMatrixWorld(true);
const junctionHits = new Raycaster(new Vector3(10, 50, -10), new Vector3(0,-1,0)).intersectObjects(special.walls.children);
assert.equal(new Set(junctionHits.map(hit => hit.object)).size, 1, "junction has one wall surface");
assert.ok(new Raycaster(new Vector3(9.6, 50, -10.4), new Vector3(0,-1,0)).intersectObjects(special.walls.children).length, "outside corner has no gap");
disposeTree(special.root);
const tee = buildPlan({ ...sampleFloorPlan, rooms: [], openings: [], walls: [
  { id:"left", kind:"exterior", room_ids:[], start:{x:0,y:0}, end:{x:10,y:0} },
  { id:"right", kind:"exterior", room_ids:[], start:{x:10,y:0}, end:{x:20,y:0} },
  { id:"stem", kind:"shared", room_ids:[], start:{x:10,y:0}, end:{x:10,y:10} },
] });
tee.root.updateMatrixWorld(true);
for (const x of [9.8, 10.2]) {
  const hits = new Raycaster(new Vector3(x, 50, 0), new Vector3(0,-1,0)).intersectObjects(tee.walls.children);
  assert.equal(new Set(hits.map(hit => hit.object)).size, 1, "collinear walls do not overlap at a T-junction");
}
disposeTree(tee.root);
const saved = JSON.parse(await readFile("dev/fixtures/floor-plans/floor-plan-ec725bac-cee0-474d-a939-cfeb5ff9a22e.json", "utf8")).result.floor_plan;
const savedModel = buildPlan(saved);
presentPlan(savedModel, "3d", 28, true, true);
savedModel.root.updateMatrixWorld(true);
const wallAt = (x,y) => new Raycaster(new Vector3(x,50,-y),new Vector3(0,-1,0)).intersectObjects(savedModel.walls.children);
assert.ok(wallAt(55.5,117.5).length, "collinear thickness transition keeps its perpendicular junction filled");
assert.ok(wallAt(81.5,117.5).length, "stepped exterior corner stays connected");
assert.equal(wallAt(70,66)[0]?.object.material.userData.vizColor, "wall-interior", "garage-to-kitchen wall remains interior");
assert.equal(wallAt(20,22)[0]?.object.material.userData.vizColor, "wall-exterior", "living-to-veranda wall is presented as exposed exterior");
disposeTree(savedModel.root);
console.log("Shared plan presentation checks passed.");
