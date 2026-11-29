import { describe, expect, it } from "vitest";
import type { FloorPlan } from "../../../types";
import { flipViewY, toViewPlan, toViewDimension } from "./view-coordinates";
import { polygonArea } from "../engine/geometry/polygon";

describe("front-down canvas coordinates", () => {
  it("round trips points without changing project coordinates", () => {
    const point = { x: 15, y: 30 };
    expect(flipViewY(point)).toEqual({ x: 15, y: -30 });
    expect(flipViewY(flipViewY(point))).toEqual(point);
    expect(flipViewY({ x: 0, y: 0 }).y).toBe(0);
  });
  it("reflects openings and room geometry without changing identity or area", () => {
    const boundary = { points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 0, y: 40 }] };
    const plan: FloorPlan = {
      boundary, rooms: [{ id: "r", roomType: "living_room", name: "Living", boundary,
        role: "standard", parentRoomId: null, metadata: { sourceRoomIds: [], appliedTransformations: [] } }],
      openings: [{ id: "w", openingType: "window", purpose: "daylight", start: { x: 0, y: 10 }, end: { x: 0, y: 20 }, connectedRoomIds: ["r"] }],
      appliedTransformations: [], identityRedirects: {},
    };
    const view = toViewPlan(plan);
    expect(view.rooms[0].id).toBe("r");
    expect(view.openings[0].end.y).toBe(-20);
    expect(polygonArea(view.boundary.points)).toBe(polygonArea(plan.boundary.points));
    expect(toViewPlan(view)).toEqual(plan);
    expect(plan.openings[0].end.y).toBe(20);
  });
  it("preserves length and reflects explicitly directed dimension annotations", () => {
    const dimension = { id: "d", start: { x: 0, y: 1 }, end: { x: 10, y: 1 },
      kind: "overall", orientation: "horizontal", placement: "outside", side: "left" } as const;
    const view = toViewDimension(dimension);
    expect(view.start.y).toBe(-1);
    expect(view.side).toBe("right");
    expect(view.end.x - view.start.x).toBe(10);
  });
});
