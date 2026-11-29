import { describe, expect, it } from "vitest";
import { parseBuildableSpaceResponse, assertBuildableSpaceRequest } from "./boundary.validators";
import { fromBuildableSpaceApiResponse } from "./boundary.mapper";

const boundary = { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }] };
const response = {
  project_units_per_meter: 10,
  original_land_area: 12000,
  buildable_land: { boundary, area: 8000, edge_setbacks: [] },
  usable_land: { boundary, width: 100, length: 80, area: 8000,
    floor_width_alignment: "parallel_to_entry_road", entry_road_edge_index: 0 },
  reference_profile: "test",
};
describe("buildable-space v1 contract", () => {
  it("maps the current flat unit and original area fields", () => {
    const result = fromBuildableSpaceApiResponse(parseBuildableSpaceResponse(response));
    expect(result.originalLandArea).toBe(12000);
    expect(result.usableLand.width).toBe(100);
  });
  it("rejects incompatible unit scales", () => {
    expect(() => parseBuildableSpaceResponse({ ...response, project_units_per_meter: 100 })).toThrow();
  });
  it("requires integer land coordinates", () => {
    expect(() => assertBuildableSpaceRequest({
      land_boundary: { points: [{ x: 0.1, y: 0 }, ...boundary.points.slice(1)] },
      roads: [{ boundary_edge_index: 0, role: "main_entry", road_type: "main_road" }],
    })).toThrow();
  });
});
