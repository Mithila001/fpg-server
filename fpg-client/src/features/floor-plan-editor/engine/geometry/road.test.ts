import { describe, expect, it } from "vitest";
import { buildRoadPolygon } from "./road";
import type { EditorRoadPlacement } from "../model/editor-state";
const road: EditorRoadPlacement = { edgeIndex: 0, t: 0.1, width: 20, length: 500, gap: 1.2, role: "main_entry", roadType: "main_road" };
describe("road display extent", () => {
  it("covers its attached edge with bounded overhang regardless of stored display length", () => {
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const polygon = buildRoadPolygon(points, road)!;
    expect(Math.min(...polygon.map(point => point.x))).toBeCloseTo(-8);
    expect(Math.max(...polygon.map(point => point.x))).toBeCloseTo(108);
    expect(Math.max(...polygon.map(point => point.y))).toBeCloseTo(-1.2);
    expect(Math.min(...polygon.map(point => point.y))).toBeCloseTo(-21.2);
    const shorter = buildRoadPolygon([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }], road)!;
    expect(Math.max(...shorter.map(point => point.x))).toBeCloseTo(54);
  });
});
