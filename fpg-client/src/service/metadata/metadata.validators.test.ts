import { describe, expect, it } from "vitest";
import { parseMetadataResponse } from "./metadata.validators";

describe("metadata v9 parser", () => {
  it("accepts the documented catalog and preserves non-selectable rooms", () => {
    const metadata = parseMetadataResponse({
      schema_version: 9, project_units_per_meter: 10, front_axis: "-Y",
      road_types: ["main_road"],
      room_requirements: [
        { room_type: "bedroom", minimum: 1, maximum: 4, client_selectable: true },
        { room_type: "hallway", minimum: 1, maximum: 1, client_selectable: false },
      ],
      room_sizes: [{ room_type: "bedroom", size: "regular", min_width: 30, max_width: 42, min_area: 900, max_area: 1764 }],
      aspect_ratios: [{ label: "1:1", canonical_value: 1 }],
    });
    expect(metadata.schema_version).toBe(9);
    expect(metadata.room_requirements[1]?.client_selectable).toBe(false);
  });

  it("rejects the retired metadata schema", () => {
    expect(() => parseMetadataResponse({ schema_version: 2 })).toThrow(/schema_version/);
  });
});
