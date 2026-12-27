import assert from "node:assert/strict";
import { build } from "esbuild";
import { Raycaster, Vector3 } from "three";

const bundle = await build({
  stdin: { contents: 'export { buildPlan, presentPlan, disposeTree } from "./src/visualization/plan-geometry.ts"; export { sampleFloorPlan } from "./src/visualization/sample-floor-plan.ts";', resolveDir: process.cwd() },
  bundle: true, platform: "node", format: "esm", write: false,
});
globalThis.document = { documentElement: {}, createElement: () => ({ getContext: () => ({ fillText() {}, clearRect() {} }) }) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#808080" });
const { buildPlan, presentPlan, disposeTree, sampleFloorPlan } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const model = buildPlan(sampleFloorPlan);
const root = model.root, wallMeshes = [...model.walls.children], wallGeometries = wallMeshes.map(mesh => mesh.geometry);
const roomLabels = [...model.labels.children];
assert.equal(roomLabels.length, sampleFloorPlan.rooms.length);
assert.ok(roomLabels.every(label => label.isMesh && label.material.depthTest && !label.material.depthWrite && label.userData.roomLabel.dimensions));
assert.deepEqual(roomLabels.map(label => label.userData.roomLabel.id), sampleFloorPlan.rooms.map(room => room.id));
assert.ok(wallMeshes.length > 0 && model.symbols.children.length > 0 && model.details.children.length > 0);
presentPlan(model, "2d", 28, true, true);
assert.ok(model.walls.scale.y < 0 && model.symbols.visible && !model.details.visible && model.dimensions.visible);
assert.ok(model.labels.visible && roomLabels.every(label => label.position.y < 0 && label.scale.x > 0));
presentPlan(model, "2d", 28, true, false);
assert.ok(model.labels.visible && !model.dimensions.visible, "overall dimensions must not control room labels");
model.root.updateMatrixWorld(true);
const firstLabel = roomLabels[0];
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, -10, firstLabel.position.z), new Vector3(0, 1, 0)).intersectObject(firstLabel).length, "room label must face the 2D camera");
const wallRay = new Raycaster(new Vector3(45, -100, 10), new Vector3(0, 1, 0));
const wallHits = wallRay.intersectObjects(model.walls.children);
assert.ok(wallHits.length, "the interior wall must face the overhead camera");
assert.ok(wallHits[0].point.y < 0, "the interior wall must be in front of the floor surface");
const doorwayRay = new Raycaster(new Vector3(45, -100, 28), new Vector3(0, 1, 0));
assert.equal(doorwayRay.intersectObjects(model.walls.children).length, 0, "the doorway must remain open in plan view");
presentPlan(model, "3d", 28, true, true, .25);
assert.equal(model.walls.scale.y * model.constructionHeight, 7);
assert.ok(model.symbols.visible && model.symbols.children[0].material.opacity > 0 && model.symbols.children[0].material.opacity < 1);
for (const detail of model.details.children.filter(mesh => mesh.visible)) {
  const [bottom, top] = detail.userData.verticalRange;
  assert.ok(detail.position.y + (top - bottom) * detail.scale.y / 2 <= 7 + 1e-9);
}
presentPlan(model, "3d", 35, true, true);
assert.equal(model.walls.scale.y * model.constructionHeight, 35);
assert.ok(!model.symbols.visible && model.details.visible && !model.dimensions.visible);
assert.deepEqual(model.labels.children, roomLabels);
assert.ok(roomLabels.every(label => label.position.y > 0 && label.scale.x < 0));
model.root.updateMatrixWorld(true);
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, 50, firstLabel.position.z), new Vector3(0, -1, 0)).intersectObject(firstLabel).length, "room label must face the 3D camera");
const observer = new Vector3(-20, 12, firstLabel.position.z);
const sightline = new Raycaster(observer, firstLabel.position.clone().sub(observer).normalize());
const wallBeforeLabel = sightline.intersectObjects(model.walls.children)[0];
const seenLabel = sightline.intersectObject(firstLabel)[0];
assert.ok(wallBeforeLabel && seenLabel && wallBeforeLabel.distance < seenLabel.distance, "a wall must occlude a room label behind it");
const windowRay = new Raycaster(new Vector3(18, 15, -10), new Vector3(0, 0, 1));
assert.ok(windowRay.intersectObjects(model.details.children).some(hit => hit.object.material.transparent), "window glazing must remain in the opening");
for (const lintel of model.details.children.filter(mesh => mesh.userData.lintelBottom !== undefined)) {
  assert.equal(lintel.position.y + (model.constructionHeight - lintel.userData.lintelBottom) * lintel.scale.y / 2, 35);
}
presentPlan(model, "2d", 22, true, true);
assert.equal(model.root, root);
assert.deepEqual(model.walls.children, wallMeshes);
assert.deepEqual(model.walls.children.map(mesh => mesh.geometry), wallGeometries);
disposeTree(root);
const preview = buildPlan({ ...sampleFloorPlan, walls: [] }, true);
presentPlan(preview, "2d", 28, true, true);
assert.equal(preview.outlines.position.y, -.3);
assert.equal(preview.symbols.position.y, -.5);
presentPlan(preview, "3d", 28, true, true);
assert.equal(preview.outlines.position.y, 0);
assert.equal(preview.symbols.position.y, 0);
assert.ok(preview.symbols.visible && preview.outlines.children.length > 0);
disposeTree(preview.root);
console.log("Shared plan presentation checks passed.");
