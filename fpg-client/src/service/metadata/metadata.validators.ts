import { MetadataServiceError } from "./metadata.errors";
import type { MetadataApiResponse } from "./metadata.api.types";

const record = (value: unknown, path: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid(path);
  return value as Record<string, unknown>;
};
const invalid = (path: string): MetadataServiceError => new MetadataServiceError({
  kind: "invalid_response", message: `Invalid metadata response at ${path}.`,
});
const string = (value: unknown, path: string): string => {
  if (typeof value !== "string") throw invalid(path); return value;
};
const number = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid(path); return value;
};
const integer = (value: unknown, path: string): number => {
  const result = number(value, path); if (!Number.isInteger(result) || result < 0) throw invalid(path); return result;
};
const array = (value: unknown, path: string): unknown[] => {
  if (!Array.isArray(value)) throw invalid(path); return value;
};

export const parseMetadataResponse = (value: unknown): MetadataApiResponse => {
  const root = record(value, "metadata");
  if (root.schema_version !== 9) throw invalid("metadata.schema_version");
  if (root.project_units_per_meter !== 10) throw invalid("metadata.project_units_per_meter");
  if (root.front_axis !== "-Y") throw invalid("metadata.front_axis");
  const roadTypes = array(root.road_types, "metadata.road_types").map((value): MetadataApiResponse["road_types"][number] => {
    if (value !== "main_road" && value !== "private_road") throw invalid("metadata.road_types");
    return value;
  });
  if (roadTypes.length === 0) throw invalid("metadata.road_types");
  const roomRequirements = array(root.room_requirements, "metadata.room_requirements").map((value, index) => {
    const item = record(value, `metadata.room_requirements[${index}]`);
    if (typeof item.client_selectable !== "boolean") throw invalid("room.client_selectable");
    const min = integer(item.minimum, "room.minimum"); const max = integer(item.maximum, "room.maximum");
    if (max < min) throw invalid("room.maximum");
    return { room_type: string(item.room_type, "room.room_type"), minimum: min, maximum: max, client_selectable: item.client_selectable };
  });
  const roomSizes = array(root.room_sizes, "metadata.room_sizes").map((value) => {
    const item = record(value, "metadata.room_sizes[]");
    return { room_type: string(item.room_type, "size.room_type"), size: string(item.size, "size.size"),
      min_width: number(item.min_width, "size.min_width"), max_width: number(item.max_width, "size.max_width"),
      min_area: number(item.min_area, "size.min_area"), max_area: number(item.max_area, "size.max_area") };
  });
  const ratios = array(root.aspect_ratios, "metadata.aspect_ratios").map((value) => {
    const item = record(value, "metadata.aspect_ratios[]");
    return { label: string(item.label, "ratio.label"), canonical_value: number(item.canonical_value, "ratio.canonical_value") };
  });
  return { schema_version: 9, project_units_per_meter: 10,
    front_axis: "-Y", road_types: roadTypes, room_requirements: roomRequirements, room_sizes: roomSizes,
    aspect_ratios: ratios };
};
