import { describe, expect, it } from "vitest";
import type { UsableLand } from "../../../types";
import { createSitePlacement } from "./site-placement";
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
  it("respects perpendicular width assignment", () => {
    const { project } = createSitePlacement({ ...base, width: 80, length: 120, floorWidthAlignment: "perpendicular_to_entry_road" }, { maxWidth: 80, maxLength: 120 });
    const points = [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: -120 }, { x: 0, y: -120 }].map(project);
    expect(points.map(p => [Math.round(p.x), Math.round(p.y)]).sort()).toEqual(base.boundary.points.map(p => [p.x, p.y]).sort());
  });
});
