import type { RoadType } from "../../types";
import type { components } from "../openapi.generated";

type ApiMetadata = components["Metadata"];
export interface MetadataApiResponse extends ApiMetadata {
  schema_version: 9;
  project_units_per_meter: 10;
  front_axis: "-Y";
  road_types: RoadType[];
  room_requirements: Array<{ room_type: string; minimum: number; maximum: number; client_selectable: boolean }>;
  room_sizes: Array<{ room_type: string; size: string; min_width: number; max_width: number; min_area: number; max_area: number }>;
  aspect_ratios: Array<{ label: string; canonical_value: number }>;
}
