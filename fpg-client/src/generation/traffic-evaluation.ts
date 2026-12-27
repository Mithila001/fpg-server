import type { GenerationResult } from "./job-types";
import type { TrafficVisualization } from "./analytics-types";

export interface TrafficEvaluationData {
  score: number | null;
  visualization: TrafficVisualization | null;
  hasRoutes: boolean;
  hasHeatmap: boolean;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const pair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(finite);
const nullableFinite = (value: unknown) => value === null || finite(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";
const trafficShape = (value: TrafficVisualization) => {
  const validRules = Array.isArray(value.rules) && value.rules.every(rule =>
    typeof rule.rule_id === "string" && finite(rule.weight) && finite(rule.score) && Array.isArray(rule.routes) && rule.routes.every(route =>
      typeof route.source_id === "string" && typeof route.destination_id === "string" && nullableFinite(route.distance) && nullableFinite(route.direct_distance) && nullableFinite(route.detour_ratio) && finite(route.score) && nullableFinite(route.distance_score) && nullableFinite(route.detour_score) && Array.isArray(route.points) && route.points.every(pair) && nullableText(route.reason) && (route.private_transit_ids === null || (Array.isArray(route.private_transit_ids) && route.private_transit_ids.every(id => typeof id === "string")))));
  const validRooms = value.rooms === null || (Array.isArray(value.rooms) && value.rooms.every(room => typeof room.room_id === "string" && typeof room.name === "string" && finite(room.coverage_ratio) && finite(room.mean_trip_coverage) && finite(room.private_transit_ratio)));
  const validComponents = value.components === null || (Array.isArray(value.components) && value.components.every(item => Array.isArray(item) && item.length === 3 && typeof item[0] === "string" && finite(item[1]) && finite(item[2])));
  const utilization = value.hallway_utilization;
  const validUtilization = utilization === null || (!!utilization && nullableFinite(utilization.score) && Array.isArray(utilization.rooms) && utilization.rooms.every(room => typeof room.room_id === "string" && typeof room.name === "string" && finite(room.area) && Array.isArray(room.ring) && room.ring.every(pair) && typeof room.used === "boolean" && Number.isInteger(room.traffic_trip_count) && Number.isInteger(room.privacy_trip_count)));
  const heatmap = value.heatmap;
  const validHeatmap = heatmap === null || (!!heatmap && finite(heatmap.cell_size) && heatmap.cell_size > 0 && Array.isArray(heatmap.cells) && heatmap.cells.every(cell => Array.isArray(cell) && cell.length === 3 && cell.every(finite) && cell[2] >= 0));
  return validRules && validRooms && nullableFinite(value.clearance) && validComponents && validUtilization && validHeatmap;
};

export function trafficEvaluation(result: GenerationResult): TrafficEvaluationData {
  const evaluation = result.evaluations.find(item => item.key === "architectural_floor_traffic_quality");
  const raw = evaluation?.visualization;
  const score = finite(evaluation?.score) && evaluation.score >= 0 && evaluation.score <= 100 ? evaluation.score : null;
  if (!raw || raw.type !== "traffic" || !trafficShape(raw)) return { score, visualization: null, hasRoutes: false, hasHeatmap: false };

  const visualization = raw;
  return {
    score,
    visualization,
    hasRoutes: !!visualization?.rules.some(rule => rule.routes.some(route => route.points.length >= 2)),
    hasHeatmap: !!visualization.heatmap?.cells.some(cell => cell[2] > 0),
  };
}
