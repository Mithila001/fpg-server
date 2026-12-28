import type { Opening, Point, Wall } from "./floor-plan";

export const WALL_THICKNESS = { exterior: 1.8, interior: 1.05 } as const;

// Return the opening intervals on a wall, clipped to its centerline.
export function openingsOnWall(wall: Wall, openings: Opening[]) {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy), ux = dx / length, uy = dy / length;
  return openings.flatMap(opening => {
    if (opening.connected_room_ids.length && wall.room_ids.length && !opening.connected_room_ids.some(id => wall.room_ids.includes(id))) return [];
    const project = (p: Point) => ({ along: (p.x - wall.start.x) * ux + (p.y - wall.start.y) * uy, across: Math.abs((p.x - wall.start.x) * uy - (p.y - wall.start.y) * ux) });
    const a = project(opening.start), b = project(opening.end);
    if (a.across > 0.01 || b.across > 0.01) return [];
    const start = Math.max(0, Math.min(a.along, b.along)), end = Math.min(length, Math.max(a.along, b.along));
    return end > start ? [{ start, end, opening }] : [];
  }).sort((a, b) => a.start - b.start);
}

