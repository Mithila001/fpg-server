import assert from "node:assert/strict";
import * as THREE from "three";
import { bidirectionalRouteDistance, createRouteMarker } from "../src/visualization/walking-route-marker.ts";

const length = 10;
const speed = 5.2;
const endpointTime = length / speed;
const tripTime = length * 2 / speed;

assert.equal(bidirectionalRouteDistance(0, length, 0, speed), 0, "zero phase begins at the source endpoint");
assert.equal(bidirectionalRouteDistance(endpointTime, length, 0, speed), length, "the marker reaches the destination endpoint");
assert.ok(Math.abs(bidirectionalRouteDistance(tripTime, length, 0, speed)) < 1e-10, "one round trip returns to the source without a jump");

const beforeReverse = bidirectionalRouteDistance(endpointTime - 0.001, length, 0, speed);
const atReverse = bidirectionalRouteDistance(endpointTime, length, 0, speed);
const afterReverse = bidirectionalRouteDistance(endpointTime + 0.001, length, 0, speed);
assert.ok(beforeReverse < atReverse && afterReverse < atReverse, "movement reverses continuously at the destination");
assert.ok(Math.abs((atReverse - beforeReverse) - speed * 0.001) < 1e-8, "forward movement keeps the configured physical speed");
assert.ok(Math.abs((atReverse - afterReverse) - speed * 0.001) < 1e-8, "reverse movement keeps the configured physical speed");

const phaseA = bidirectionalRouteDistance(0, length, 1, speed);
const phaseB = bidirectionalRouteDistance(0, length, 6, speed);
assert.notEqual(phaseA, phaseB, "caller-provided deterministic phase offsets spread starting positions");
assert.ok(Math.abs(bidirectionalRouteDistance(0.5, length, 1, speed) - phaseA - speed * 0.5) < 1e-10, "arc-length travel is time-based");
assert.equal(bidirectionalRouteDistance(1, 0, 1, speed), 0, "empty routes have no marker travel distance");

const marker = createRouteMarker("#2563EB", 0.4);
assert.equal(marker.userData.routeMarker, true);
assert.equal(marker.children.length, 2, "one marker consists of a fill and its outline");
assert.ok(marker.children.every(child => child instanceof THREE.Mesh), "marker fill and outline use fixed mesh geometry");
assert.ok(marker.children.some(child => child.geometry instanceof THREE.CircleGeometry));
assert.ok(marker.children.some(child => child.geometry instanceof THREE.RingGeometry));
assert.ok(marker.children.some(child => child.geometry instanceof THREE.CircleGeometry && Math.abs(child.geometry.parameters.radius - 0.4 * 1.1 * 0.78) < 1e-10), "the marker stays clearly visible relative to route width");
assert.ok(marker.children.every(child => Math.abs(child.rotation.x + Math.PI / 2) < 1e-10), "the marker is flat on the route surface");

console.log("Walking route marker checks passed.");
