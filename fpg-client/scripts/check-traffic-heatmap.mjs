import assert from "node:assert/strict";
import * as THREE from "three";
import { buildHeatmapDensity, HEATMAP_PRESENTATION, heatmapValid, TrafficHeatmapOverlay } from "../src/visualization/traffic-heatmap.ts";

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
// A fully open mask lets this check exercise the real overlay geometry without a browser.
globalThis.document = {
  createElement: () => ({
    getContext() {
      return {
        drawImage() {},
        getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255) }),
      };
    },
  }),
};
globalThis.getComputedStyle = () => ({
  getPropertyValue: token => token.startsWith("--viz-dark-") ? "#ffffff" : "#336699",
});

const overlay = new TrafficHeatmapOverlay();
overlay.setHeatmap({ cell_size: 2, cells: [[10, 10, 0.4]] }, {
  project_units_per_meter: 10,
  boundary: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }],
  rooms: [], walls: [], openings: [],
}, "light");
const [mesh] = overlay.group.children;
const { geometry, material } = mesh;
const { field, ramp, localEye } = material.uniforms;
const texture = field.value;
const textureVersion = texture.version;
const camera = new THREE.PerspectiveCamera();
camera.position.set(55, 70, 60);
camera.lookAt(16, 4, -9);
overlay.group.position.set(5, 2, -3);
overlay.group.rotation.y = 0.4;

overlay.updatePresentation(camera, 1);
assert.deepEqual(geometry.drawRange, { start: 0, count: 6 }, "hidden heatmaps skip slice updates");
overlay.setVisible(true);
overlay.updatePresentation(camera, 0.5);
assert.equal(geometry.drawRange.start, 0, "intermediate progress keeps a surface contribution");
assert.equal(geometry.boundingBox.max.y - geometry.boundingBox.min.y, HEATMAP_PRESENTATION.volumeHeight / 2);
overlay.updatePresentation(camera, 1);
assert.equal(geometry.drawRange.start, 6, "fully expanded heatmaps draw volume slices only");
assert.equal(geometry.boundingBox.max.y - geometry.boundingBox.min.y, HEATMAP_PRESENTATION.volumeHeight);

const normal = camera.getWorldDirection(new THREE.Vector3()).transformDirection(overlay.group.matrixWorld.clone().invert());
const positions = geometry.getAttribute("position");
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
let previousDepth = Infinity;
let sliceCount = 0;
for (let index = 6; index < 6 + geometry.drawRange.count; index += 3) {
  a.fromBufferAttribute(positions, index);
  b.fromBufferAttribute(positions, index + 1);
  c.fromBufferAttribute(positions, index + 2);
  for (const point of [a, b, c]) {
    assert.ok(geometry.boundingBox.containsPoint(point), "slice vertices stay inside the local volume");
    assert.ok(Math.abs(point.dot(normal) - a.dot(normal)) < 1e-5, "triangles are perpendicular to the local camera direction");
  }
  const depth = a.dot(normal);
  assert.ok(depth <= previousDepth + 1e-5, "triangles are ordered back to front");
  if (depth < previousDepth - 1e-5) sliceCount++;
  previousDepth = depth;
  assert.ok(b.sub(a).cross(c.sub(a)).dot(normal) < 0, "slice fronts face the camera");
}
assert.equal(sliceCount, HEATMAP_PRESENTATION.maxSlices);

const eye = localEye.value.clone();
const positionVersion = positions.version;
camera.position.x += 5;
overlay.updatePresentation(camera, 1);
assert.equal(positions.version, positionVersion, "panning does not rewrite slice geometry");
assert.ok(!localEye.value.equals(eye), "perspective ray origin follows the camera");
overlay.setAppearance("dark");
assert.ok(ramp.value[0].r > 0.999, "appearance updates the shader palette");
overlay.updatePresentation(camera, 0);
assert.deepEqual(geometry.drawRange, { start: 0, count: 6 });
assert.equal(geometry.boundingBox.max.y, HEATMAP_PRESENTATION.elevation);
assert.equal(overlay.group.children[0], mesh, "presentation changes reuse the mesh");
assert.equal(field.value, texture);
assert.equal(texture.version, textureVersion, "presentation and appearance reuse the density texture without uploading it");
const disposed = [];
for (const resource of [geometry, material, texture]) resource.addEventListener("dispose", () => disposed.push(resource));
overlay.dispose();
assert.equal(disposed.length, 3, "disposal releases the geometry, material and texture");
console.log("Traffic heatmap density and presentation checks passed.");
