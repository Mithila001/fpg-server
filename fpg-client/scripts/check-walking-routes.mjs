import assert from "node:assert/strict";
import { routeIsWalkable, separateSharedRoutes, smoothWalkingRoute, WalkingRouteOverlay } from "../src/visualization/walking-routes.ts";
import * as THREE from "three";

const room = { id: "room", room_type: "hallway", name: "Hallway", boundary: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] };
const wall = { id: "wall", kind: "interior", start: { x: 50, y: 0 }, end: { x: 50, y: 100 }, room_ids: [room.id] };
const basePlan = { boundary: room.boundary, rooms: [room], walls: [wall], openings: [], project_units_per_meter: 10 };
const crossing = [{ x: 20, y: 50 }, { x: 80, y: 50 }];
assert.equal(routeIsWalkable(crossing, basePlan), false, "a route cannot cross a solid wall");
const doorPlan = { ...basePlan, openings: [{ id: "door", opening_type: "door", purpose: "passage", start: { x: 50, y: 45 }, end: { x: 50, y: 55 }, connected_room_ids: [room.id] }] };
assert.equal(routeIsWalkable(crossing, doorPlan), true, "a route may cross at a real door opening");
const dividedPlan = { ...doorPlan, rooms: [
  { ...room, id: "left", boundary: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }] },
  { ...room, id: "right", boundary: [{ x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 100 }] },
] };
assert.equal(routeIsWalkable(crossing, dividedPlan), true, "a doorway on adjacent room boundaries remains traversable");

const openPlan = { ...basePlan, walls: [] };
const turn = [{ x: 10, y: 10 }, { x: 50, y: 50 }, { x: 90, y: 10 }];
const rounded = smoothWalkingRoute(turn, openPlan);
assert.ok(rounded.length > turn.length, "safe corners are rounded");
assert.equal(routeIsWalkable(rounded, openPlan), true, "rounded paths remain in walkable space");

const routes = separateSharedRoutes([
  { points: [{ x: 20, y: 30 }, { x: 80, y: 30 }] },
  { points: [{ x: 20, y: 30 }, { x: 50, y: 30 }] },
]);
assert.ok(routes[0].some(point => point.x === 50), "partially overlapping routes are split at another route endpoint");
assert.ok(Math.abs(routes[0][0].y - 30) <= 1.2 && Math.abs(routes[1][0].y - 30) <= 1.2, "shared lanes stay within the configured offset bound");
assert.notEqual(routes[0][0].y, routes[1][0].y, "shared route starts use separate lanes");

let nextFrame = 0;
const cancelled = new Set();
globalThis.requestAnimationFrame = () => ++nextFrame;
globalThis.cancelAnimationFrame = id => cancelled.add(id);
const overlay = new WalkingRouteOverlay();
overlay.setMotionEnabled(true);
overlay.setRoutes([{ source_id: "a", destination_id: "b", points: [[20, 50], [80, 50]] }], openPlan, "light");
overlay.setVisible(true);
const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 300);
camera.position.set(50, 100, -50); camera.up.set(0, 0, -1); camera.lookAt(50, 0, -50); camera.updateProjectionMatrix();
const canvas = { width: 200, height: 200, getBoundingClientRect: () => ({ width: 200, height: 200 }) };
const routeGroup = overlay.group.children[0];
overlay.setPointer({ x: 100, y: 100 }, camera, canvas, []);
assert.equal(routeGroup.children[1].visible, true, "a nearby visible route highlights on hover");
const occludingWall = new THREE.Mesh(new THREE.BoxGeometry(1, 20, 20), new THREE.MeshBasicMaterial());
occludingWall.position.set(50, 10, -50);
occludingWall.updateMatrixWorld(true);
overlay.setPointer({ x: 100, y: 100 }, camera, canvas, [occludingWall]);
assert.equal(routeGroup.children[1].visible, false, "an opaque wall prevents hidden route hover");
overlay.setPointer(null, camera, canvas, []);
assert.equal(routeGroup.children[1].visible, false, "pointer leave restores route emphasis");
const frame = nextFrame;
overlay.setVisible(false);
assert.ok(cancelled.has(frame), "hiding routes stops the animation frame");
overlay.setVisible(true);
const clearFrame = nextFrame;
overlay.clearRoutes();
assert.ok(cancelled.has(clearFrame), "clearing analytical data stops its animation frame");
assert.equal(overlay.group.children.length, 0, "clearing analytical data disposes route geometry");
overlay.dispose();
assert.equal(overlay.group.children.length, 0, "dispose releases route groups");
console.log("Walking route geometry checks passed.");
