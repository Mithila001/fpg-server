import * as THREE from "three";

const positiveModulo = (value: number, modulus: number) => ((value % modulus) + modulus) % modulus;

/** Distance along a route for a constant-speed marker that reverses at both endpoints. */
export function bidirectionalRouteDistance(
  elapsedSeconds: number,
  routeLength: number,
  phaseDistance: number,
  speed = 5.2,
) {
  if (!Number.isFinite(routeLength) || routeLength <= 0) return 0;
  const travelSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const phase = Number.isFinite(phaseDistance) ? phaseDistance : 0;
  const elapsed = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
  const progress = positiveModulo(phase + elapsed * travelSpeed, routeLength * 2);
  return progress <= routeLength ? progress : routeLength * 2 - progress;
}

/** Create one flat route-colored marker with a thin dark outline. */
export function createRouteMarker(color: string, routeWidth: number, outlineColor = "#172033", radiusMultiplier = 1.1) {
  const group = new THREE.Group();
  group.name = "walking-route-marker";
  group.userData.routeMarker = true;

  const radius = Math.max(0.07, Math.max(0, routeWidth) * Math.max(0, radiusMultiplier));
  const outline = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.78, radius, 24),
    new THREE.MeshBasicMaterial({ color: outlineColor, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }),
  );
  outline.rotation.x = -Math.PI / 2;
  outline.position.y = 0.02;
  outline.renderOrder = 3;

  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.78, 24),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide }),
  );
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = 0.022;
  fill.renderOrder = 4;

  group.add(outline, fill);
  return group;
}
