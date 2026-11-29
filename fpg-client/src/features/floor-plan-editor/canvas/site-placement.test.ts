import { describe, expect, it } from "vitest";
import type { UsableLand } from "../../../types";
import { createSitePlacement, rotateAround } from "./site-placement";
const base: UsableLand = {
  boundary: { points: [{ x: 100, y: 0 }, { x: 100, y: -120 }, { x: 20, y: -120 }, { x: 20, y: 0 }] },
  width: 120, length: 80, area: 9600, floorWidthAlignment: "parallel_to_entry_road", entryRoadEdgeIndex: 1,
};
describe("site placement", () => {
  it("centers the envelope without scaling or mirroring", () => {
    const { project } = createSitePlacement(base, { maxWidth: 100, maxLength: 60 });
    const a = project({ x: 0, y: 0 });
    const b = project({ x: 100, y: 0 });
    const c = project({ x: 100, y: -60 });
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(100);
    expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeCloseTo(60);
    expect((a.x + c.x) / 2).toBeCloseTo(60);
    expect((a.y + c.y) / 2).toBeCloseTo(-60);
    expect((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)).toBeLessThan(0);
  });
  it.each(["parallel_to_entry_road", "perpendicular_to_entry_road"] as const)("aligns a tilted site for %s without changing distances", (alignment) => {
    for (const angle of [-179, -93, -47, 0, 31, 90, 146, 179]) {
      for (const reverse of [false, true]) {
        const rotated = base.boundary.points.map(rotateAround({ x: 60, y: -60 }, angle));
        const points = reverse ? [rotated[1], rotated[0], rotated[3], rotated[2]] : rotated;
        const parallel = alignment === "parallel_to_entry_road";
        const width = parallel ? 120 : 80;
        const length = parallel ? 80 : 120;
        const placement = createSitePlacement({ ...base, boundary: { points }, width, length, floorWidthAlignment: alignment },
          { maxWidth: width, maxLength: length });
        const align = rotateAround(placement.center, -placement.frontAngle);
        const a = align(placement.project({ x: 0, y: 0 }));
        const b = align(placement.project({ x: width, y: 0 }));
        const c = align(placement.project({ x: width, y: -length }));
        expect(b.x - a.x).toBeCloseTo(width);
        expect(b.y).toBeCloseTo(a.y);
        expect(c.x).toBeCloseTo(b.x);
        expect(c.y - b.y).toBeCloseTo(-length);
        const site = points.map(align);
        expect(Math.max(...site.map(p => p.x)) - Math.min(...site.map(p => p.x))).toBeCloseTo(width);
        expect(Math.max(...site.map(p => p.y)) - Math.min(...site.map(p => p.y))).toBeCloseTo(length);
      }
    }
  });
  it("respects perpendicular width assignment", () => {
    const { project } = createSitePlacement({ ...base, width: 80, length: 120, floorWidthAlignment: "perpendicular_to_entry_road" }, { maxWidth: 80, maxLength: 120 });
    const points = [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: -120 }, { x: 0, y: -120 }].map(project);
    expect(points.map(p => [Math.round(p.x), Math.round(p.y)]).sort()).toEqual(base.boundary.points.map(p => [p.x, p.y]).sort());
  });
});
