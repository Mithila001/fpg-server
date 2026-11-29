import type { FloorLimits, Point } from "../../../types";

// The solver works in local coordinates. A site's rotated/translated usable
// polygon is deliberately not used as the generation canvas boundary.
export const generationEnvelope = (limits: FloorLimits): Point[] => [
  { x: 0, y: 0 },
  { x: limits.maxWidth, y: 0 },
  { x: limits.maxWidth, y: limits.maxLength },
  { x: 0, y: limits.maxLength },
];
