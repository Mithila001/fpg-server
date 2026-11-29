import type { components } from "../openapi.generated";
type ApiBuildableRequest = components["BuildableRequest"];
type ApiBuildableResponse = components["BuildableResponse"];
export type RoadRole = "main_entry";
export type RoadType = "main_road" | "private_road";
export type BoundarySide = "front" | "back" | "left" | "right";
export type FloorWidthAlignment =
  | "parallel_to_entry_road"
  | "perpendicular_to_entry_road";

export interface LandPointRequest {
  x: number;
  y: number;
}

export interface LandBoundaryRequest {
  points: LandPointRequest[];
}

export interface RoadAttachmentRequest {
  boundary_edge_index: number;
  role: RoadRole;
  road_type: RoadType;
}

export interface BuildableSpaceRequest extends ApiBuildableRequest {
  land_boundary: LandBoundaryRequest;
  roads: RoadAttachmentRequest[];
}

export interface PointResponse {
  x: number;
  y: number;
}

export interface PolygonResponse {
  points: PointResponse[];
}

export interface EdgeSetbackResponse {
  edge_index: number;
  side: BoundarySide;
  base_setback: number;
  road_adjustment: number;
  final_setback: number;
  road_type: RoadType | null;
}

export interface BuildableSpaceResponse extends ApiBuildableResponse {
  project_units_per_meter: 10;
  original_land_area: number;
  buildable_land: {
    boundary: PolygonResponse;
    area: number;
    edge_setbacks: EdgeSetbackResponse[];
  };
  usable_land: {
    boundary: PolygonResponse;
    width: number;
    length: number;
    area: number;
    floor_width_alignment: FloorWidthAlignment;
    entry_road_edge_index: number;
  };
  reference_profile: string;
}
