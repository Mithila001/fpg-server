import assert from "node:assert/strict";
import { routeIsWalkable, separateSharedRoutes, smoothWalkingRoute, sourceRouteColor, trimRouteEndpoints, WalkingRouteOverlay, WALKING_ROUTE_PALETTE } from "../src/visualization/walking-routes.ts";
import * as THREE from "three";
import { bidirectionalRouteDistance } from "../src/visualization/walking-route-marker.ts";

const room = { id: "room", room_type: "hallway", name: "Hallway", boundary: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] };
const wall = { id: "wall", kind: "interior", start: { x: 50, y: 0 }, end: { x: 50, y: 100 }, room_ids: [room.id] };
const basePlan = { boundary: room.boundary, rooms: [room], walls: [wall], openings: [], project_units_per_meter: 10 };
const crossing = [{ x: 20, y: 50 }, { x: 80, y: 50 }];
assert.equal(routeIsWalkable(crossing, basePlan), false, "a route cannot cross a solid wall");
const doorPlan = { ...basePlan, openings: [{ id: "door", opening_type: "door", purpose: "passage", start: { x: 50, y: 45 }, end: { x: 50, y: 55 }, connected_room_ids: [room.id] }] };
assert.equal(routeIsWalkable(crossing, doorPlan), true, "a route may cross at a real door opening");
assert.equal(routeIsWalkable(crossing.map(point => ({ ...point, y: 45.3 })), doorPlan), false, "the highlighted stroke must clear the door jamb");
assert.equal(routeIsWalkable(crossing, { ...doorPlan, openings: doorPlan.openings.map(opening => ({
  ...opening, start: { x: 51, y: 45 }, end: { x: 51, y: 55 },
})) }), false, "an opening on a different wall cannot grant passage");
assert.equal(routeIsWalkable([{ x: 49.2, y: 10 }, { x: 49.2, y: 40 }], doorPlan), false, "a wide stroke parallel to a wall must clear its face");
const dividedPlan = { ...doorPlan, rooms: [
  { ...room, id: "left", boundary: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }] },
  { ...room, id: "right", boundary: [{ x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 100 }] },
] };
assert.equal(routeIsWalkable(crossing, dividedPlan), true, "a doorway on adjacent room boundaries remains traversable");

const sourceRoom = { ...room, id: "source", boundary: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }] };
const destinationRoom = { ...room, id: "destination", boundary: [{ x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 100 }] };
const endpointPlan = { ...doorPlan, rooms: [sourceRoom, destinationRoom] };
const evaluatedPoints = [{ x: 20, y: 50 }, { x: 80, y: 50 }];
const displayPoints = trimRouteEndpoints(evaluatedPoints, { source_id: "source", destination_id: "destination" }, endpointPlan);
assert.ok(displayPoints[0].x > evaluatedPoints[0].x && displayPoints.at(-1).x < evaluatedPoints.at(-1).x, "display endpoints trim along accumulated route length");
assert.ok(Math.hypot(displayPoints[0].x - evaluatedPoints[0].x, displayPoints[0].y - evaluatedPoints[0].y) <= 6.001, "room trim respects the 0.6 metre ceiling");
assert.equal(routeIsWalkable(displayPoints, endpointPlan), true, "endpoint trimming keeps the actual doorway crossing walkable");
assert.deepEqual(evaluatedPoints, [{ x: 20, y: 50 }, { x: 80, y: 50 }], "display trimming never mutates evaluated coordinates");
assert.equal(sourceRouteColor("source", 0, "light"), sourceRouteColor("source", 0, "light"), "source colors are stable");
assert.notEqual(sourceRouteColor("source", 0, "light"), sourceRouteColor("source", 1, "light"), "routes within one source family have shade variation");
assert.deepEqual(WALKING_ROUTE_PALETTE.light, ["#2563EB", "#059669", "#EA580C", "#9333EA", "#DB2777", "#0891B2", "#CA8A04", "#DC2626"]);
assert.deepEqual(WALKING_ROUTE_PALETTE.dark, ["#60A5FA", "#34D399", "#FB923C", "#C084FC", "#F472B6", "#22D3EE", "#FACC15", "#F87171"]);

const openPlan = { ...basePlan, walls: [] };
const turn = [{ x: 10, y: 10 }, { x: 50, y: 50 }, { x: 90, y: 10 }];
const rounded = smoothWalkingRoute(turn, openPlan);
assert.ok(rounded.length > turn.length, "safe corners are rounded");
const distanceToLine = (point, start, end) => Math.abs((end.x - start.x) * (start.y - point.y) - (start.x - point.x) * (end.y - start.y)) / Math.hypot(end.x - start.x, end.y - start.y);
assert.ok(distanceToLine(rounded[1], turn[0], turn[1]) < 1e-8, "the incoming straight segment preserves its evaluated direction");
assert.ok(Math.hypot(rounded[1].x - turn[1].x, rounded[1].y - turn[1].y) <= 2.251, "corner influence stays within the configured 0.225 metre cap");
assert.ok(distanceToLine(rounded.at(-2), turn[1], turn[2]) < 1e-8, "the outgoing straight segment remains straight");
assert.equal(routeIsWalkable(rounded, openPlan), true, "rounded paths remain in walkable space");
const nearCollinear = [{ x: 5, y: 5 }, { x: 50, y: 50 }, { x: 95, y: 96 }];
assert.deepEqual(smoothWalkingRoute(nearCollinear, openPlan), nearCollinear, "nearly collinear evaluated segments are preserved");

const elbow = [{ x: 10, y: 20 }, { x: 49, y: 20 }, { x: 49, y: 30 }, { x: 50, y: 30 }];
const notch = { ...openPlan, rooms: [{ ...room, boundary: [
  { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 28.5 }, { x: 49.5, y: 28.5 },
  { x: 49.5, y: 29.5 }, { x: 100, y: 29.5 }, { x: 100, y: 100 }, { x: 0, y: 100 },
] }] };
const roundedElbow = smoothWalkingRoute(elbow, notch);
assert.equal(routeIsWalkable(roundedElbow, notch), true, "short corners may only round inside the walkable envelope");
assert.equal(routeIsWalkable([{ x: 50, y: 27 }, { x: 50, y: 31 }], notch), false, "a short room notch cannot fall between clearance samples");
const tightTurn = [{ x: 49, y: 27 }, { x: 49, y: 30 }, { x: 70, y: 30 }];
const tightRounded = smoothWalkingRoute(tightTurn, notch);
assert.ok(tightRounded.length > 3 && tightRounded[1].y > 29.25, "a constrained corner retries a smaller fillet");
assert.equal(routeIsWalkable(tightRounded, notch), true);

const routes = separateSharedRoutes([
  { points: [{ x: 20, y: 30 }, { x: 80, y: 30 }] },
  { points: [{ x: 20, y: 30 }, { x: 50, y: 30 }] },
]);
assert.ok(routes[0].slice(1, -1).every(point => Math.abs(point.x - 50) <= 2.25), "a partial-overlap lane change stays local to the split");
assert.equal(routes[0][0].y, routes[0][1].y, "the shared straight run stays parallel");
assert.equal(routes[0].at(-2).y, routes[0].at(-1).y, "the unshared straight run retains its direction");
assert.ok(Math.abs(routes[0][0].y - 30) <= 1.2 && Math.abs(routes[1][0].y - 30) <= 1.2, "shared lanes stay within the configured offset bound");
assert.notEqual(routes[0][0].y, routes[1][0].y, "shared route starts use separate lanes");
const opposingRoutes = separateSharedRoutes([
  { points: [{ x: 20, y: 60 }, { x: 80, y: 60 }] },
  { points: [{ x: 80, y: 60 }, { x: 20, y: 60 }] },
]);
assert.ok(Math.abs(opposingRoutes[0][0].y - opposingRoutes[1][1].y) >= 0.79, "opposite-direction routes occupy distinct lanes on a shared segment");
assert.ok(Math.abs(opposingRoutes[0][1].y - opposingRoutes[1][0].y) >= 0.79, "opposite-direction lane separation stays consistent end to end");
const neighboringRoutes = separateSharedRoutes([{ points: turn }, { points: [...turn].reverse() }]);
for (const points of neighboringRoutes) {
  const ordered = points === neighboringRoutes[0] ? points : [...points].reverse();
  assert.ok(distanceToLine(ordered[1], ordered[0], turn[1]) > 0.1, "lanes remain laterally displaced at a shared turn");
  for (let i = 1; i < ordered.length; i++) {
    assert.ok(Math.abs((ordered[i].y - ordered[i - 1].y) / (ordered[i].x - ordered[i - 1].x) - (i === 1 ? 1 : -1)) < 1e-8,
      "a shared corner joins parallel diagonal runs");
  }
}
const nearbyPoint = { x: 50, y: 50.15 };
assert.deepEqual(separateSharedRoutes([{ points: [{ x: 10, y: 50 }, { x: 80, y: 50 }] }, { points: [nearbyPoint, { x: 50, y: 60 }] }])[0],
  [{ x: 10, y: 50 }, { x: 80, y: 50 }], "a nearby unrelated vertex cannot bend a straight run");

let nextFrame = 0;
const cancelled = new Set();
const scheduledFrames = new Map();
globalThis.requestAnimationFrame = callback => { const id = ++nextFrame; scheduledFrames.set(id, callback); return id; };
globalThis.cancelAnimationFrame = id => { cancelled.add(id); scheduledFrames.delete(id); };
const overlay = new WalkingRouteOverlay();
overlay.setMotionEnabled(true);
overlay.setRoutes([{ source_id: "source", destination_id: "destination", points: [[20, 50], [80, 50]] }], endpointPlan, "light");
assert.ok(overlay.rendered[0].points[0].x > 20, "hover geometry uses the trimmed display route");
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

const stacked = new WalkingRouteOverlay();
stacked.setRoutes([
  { source_id: "source", destination_id: "destination", points: [[20, 50], [80, 50]] },
  { source_id: "other", destination_id: "destination", points: [[20, 50], [80, 50]] },
], endpointPlan, "light");
assert.notEqual(stacked.rendered[0].elevation, stacked.rendered[1].elevation, "routes sharing a path receive separate 3D levels");
assert.notEqual(stacked.rendered[0].color, stacked.rendered[1].color, "distinct source groups receive distinct palette colors");
assert.ok(stacked.rendered.every(route => route.group.children.filter(child => child.userData.routeMarker).length === 1), "each route has exactly one circular marker");
assert.ok(stacked.rendered.every(route => route.elevation + 0.08 <= 10 + 1e-8), "flat route markers stay under the one-metre ceiling");
stacked.updatePresentation(1);
assert.ok(stacked.rendered.every(route => route.baseMesh.position.y === route.elevation), "each route stays at one elevation in expanded 3D");
assert.deepEqual(stacked.rendered[0].points, stacked.rendered[0].centerPoints, "3D routes have no decorative horizontal lane offset");
stacked.setVisible(true);
const animationFrame = stacked.frame;
const animationTick = scheduledFrames.get(animationFrame);
stacked.animationStart = 1000;
animationTick(2000);
const movingRoute = stacked.rendered[0];
const travelDistance = bidirectionalRouteDistance(1, movingRoute.length, movingRoute.phaseDistance, 5.2);
const travelPoint = stacked.pointAt(movingRoute, travelDistance);
assert.ok(Math.hypot(movingRoute.marker.position.x - travelPoint.x, -movingRoute.marker.position.z - travelPoint.y) < 1e-8,
  "the shared animation loop positions each marker by arc-length distance");
assert.deepEqual(stacked.pointAt(movingRoute, movingRoute.length), movingRoute.points.at(-1), "endpoint arrival stays on the destination through reversal");
const transitionAnimationStart = stacked.animationStart;
stacked.updatePresentation(0.5);
assert.equal(stacked.animationStart, transitionAnimationStart, "presentation transitions do not restart marker travel");
const activeRoute = stacked.rendered[0];
const markerPoint = { x: activeRoute.marker.position.x, y: -activeRoute.marker.position.z };
assert.ok(activeRoute.points.slice(1).some((point, index) => distanceToLine(markerPoint, activeRoute.points[index], point) < 1e-5), "the moving marker follows the currently presented route geometry");
stacked.setPointer({ x: 100, y: 100 }, camera, canvas, []);
assert.equal(stacked.hovered, 1, "hover selects the foreground route when elevated routes overlap in projection");
stacked.setVisible(false);
stacked.updatePresentation(0);
assert.deepEqual(stacked.rendered[0].points, stacked.rendered[0].lanePoints, "2D routes retain their horizontal lane separation");
stacked.setMotionEnabled(false);
stacked.setVisible(true);
assert.equal(stacked.frame, null, "reduced motion leaves the route marker static");
assert.ok(stacked.rendered.every(route => route.marker.visible), "reduced motion retains a static marker visualization");
const lightColor = stacked.rendered[0].color;
stacked.setAppearance("dark");
assert.notEqual(stacked.rendered[0].color, lightColor, "dark canvas appearance uses the corresponding palette");
stacked.setAppearance("light");
assert.equal(stacked.rendered[0].color, lightColor, "returning to the light canvas preserves route color identity");
stacked.setVisible(false);
stacked.dispose();
console.log("Walking route geometry checks passed.");
