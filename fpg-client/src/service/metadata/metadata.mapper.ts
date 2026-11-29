import type { WorkspaceMetadata } from "../../types";
import type { MetadataApiResponse } from "./metadata.api.types";

export const fromMetadataApiResponse = (response: MetadataApiResponse): WorkspaceMetadata => ({
  schemaVersion: response.schema_version,
  projectUnitsPerMeter: response.project_units_per_meter,
  frontAxis: response.front_axis,
  roadTypes: response.road_types.map((value) => ({ value, name: value, displayName: value === "main_road" ? "Main road" : "Private road" })),
  roomRequirements: response.room_requirements.map((item) => ({
    roomType: item.room_type, minCount: item.minimum, maxCount: item.maximum,
    clientSelectable: item.client_selectable,
  })),
  roomSizes: response.room_sizes.map((item) => ({
    roomType: item.room_type, size: item.size, minWidth: item.min_width, maxWidth: item.max_width,
    minArea: item.min_area, maxArea: item.max_area,
  })),
  compatibleAspectRatios: response.aspect_ratios.map((item) => ({ label: item.label, value: item.canonical_value })),
});
