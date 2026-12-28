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
assert.deepEqual(geometry.drawRange, { start: 0, count: 6 }, "2D draws only the floor-aligned field");
overlay.setVisible(true);
const positions = geometry.getAttribute("position");
const initialVersion = positions.version;
const heights = geometry.getAttribute("layerHeight");
assert.equal(HEATMAP_PRESENTATION.maxSlices, 16, "volume starts with sixteen horizontal slices");
assert.equal(positions.count, 6 + HEATMAP_PRESENTATION.maxSlices * 6);
assert.equal(positions.usage, THREE.StaticDrawUsage, "slice geometry is reusable static geometry");
for (let layer = 0; layer < HEATMAP_PRESENTATION.maxSlices; layer++) {
  const index = 6 + layer * 6;
  const expectedHeight = (layer + 0.5) / HEATMAP_PRESENTATION.maxSlices;
  assert.ok(Math.abs(heights.getX(index) - expectedHeight) < 1e-6, "each horizontal slice has a normalized height");
  for (let vertex = index; vertex < index + 6; vertex++) {
    assert.ok(Math.abs(positions.getY(vertex) - HEATMAP_PRESENTATION.elevation) < 1e-6, "slice sampling surfaces are horizontal");
  }
}
overlay.updatePresentation(camera, 0.5);
assert.equal(geometry.drawRange.start, 0, "intermediate progress keeps a surface contribution");
assert.equal(geometry.drawRange.count, 6 + HEATMAP_PRESENTATION.maxSlices * 6);
assert.equal(material.uniforms.height.value, (HEATMAP_PRESENTATION.volumeHeight - HEATMAP_PRESENTATION.elevation) / 2, "transition scales the volume within the 0.5 m ceiling");
overlay.updatePresentation(camera, 1);
assert.equal(geometry.drawRange.start, 6, "fully expanded heatmaps draw volume slices only");
assert.equal(geometry.drawRange.count, HEATMAP_PRESENTATION.maxSlices * 6);
assert.equal(geometry.boundingBox.max.y, HEATMAP_PRESENTATION.volumeHeight, "static bounds include but do not exceed the 0.5 m ceiling");
assert.equal(geometry.boundingBox.max.y - geometry.boundingBox.min.y, HEATMAP_PRESENTATION.volumeHeight - HEATMAP_PRESENTATION.elevation);

const eye = localEye.value.clone();
const positionVersion = positions.version;
camera.position.x += 5;
overlay.updatePresentation(camera, 1);
camera.position.z += 4;
camera.lookAt(0, 0, 0);
overlay.updatePresentation(camera, 1);
assert.equal(positions.version, positionVersion, "camera movement and rotation do not rewrite fixed slices");
assert.equal(positions.version, initialVersion, "presentation updates leave static buffer geometry untouched");
assert.ok(!localEye.value.equals(eye), "perspective ray origin follows the camera");
overlay.setAppearance("dark");
assert.ok(ramp.value[0].r > 0.999, "appearance updates the shader palette");
overlay.updatePresentation(camera, 0);
assert.deepEqual(geometry.drawRange, { start: 0, count: 6 });
assert.equal(geometry.boundingBox.max.y, HEATMAP_PRESENTATION.volumeHeight, "presentation keeps the static 0.5 m maximum-volume bounds");
assert.equal(overlay.group.children[0], mesh, "presentation changes reuse the mesh");
assert.equal(field.value, texture);
assert.equal(texture.version, textureVersion, "presentation and appearance reuse the density texture without uploading it");
const disposed = [];
for (const resource of [geometry, material, texture]) resource.addEventListener("dispose", () => disposed.push(resource));
overlay.dispose();
assert.equal(disposed.length, 3, "disposal releases the geometry, material and texture");
console.log("Traffic heatmap density and presentation checks passed.");
