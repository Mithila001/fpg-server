import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/generation/search-visualization.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { SearchVisualization } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);

globalThis.document = {
  documentElement: {},
  addEventListener() {},
  removeEventListener() {},
  createElement: () => ({
    getContext: () => ({
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {}, clearRect() {}, fillText() {},
    }),
  }),
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#424a6b" });
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });

const search = new SearchVisualization(120, 100, "light", () => {}, 8);
const labels = search.group.children.filter(object => object.userData.generationText);
assert.equal(labels.length, 6);
for (const label of labels) {
  assert.equal(label.rotation.x, -Math.PI / 2, "loading lettering stays on the floor plane");
  assert.equal(label.material.map.anisotropy, 8, "labels use the renderer's supported anisotropic filtering");
}
search.dispose();
console.log("Floor alignment and loading-text filtering checks passed.");
