import type { GenerationResult } from "./job-types";
import type { VentilationVisualization } from "./analytics-types";
import type { Point } from "../visualization/floor-plan";

export type VentilationMetric = "quality" | "age_based_ach" | "total_ach" | "direct_outdoor_ach" | "reliability";
export interface VentilationFieldRegion { id: string; points: Point[]; values: Partial<Record<VentilationMetric, number | null>>; states?: Partial<Record<VentilationMetric, "stagnant" | "unbounded" | "unavailable">> }
export interface VentilationTransition { start: string; end: string; points: [Point, Point]; kind?: "hallway" | "arch"; openingId?: string }
export interface VentilationEvaluationData {
  score: number | null;
  visualization: VentilationVisualization | null;
  regions: VentilationFieldRegion[];
  transitions: VentilationTransition[];
  availableMetrics: VentilationMetric[];
  directions: { id: string; weight: number | null; status: string }[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const point = (value: unknown): value is Point => !!value && typeof value === "object" && finite((value as Point).x) && finite((value as Point).y);
const polygon = (value: unknown): value is { points: Point[] } => !!value && typeof value === "object" && Array.isArray((value as { points?: unknown }).points) && (value as { points: unknown[] }).points.length >= 3 && (value as { points: unknown[] }).points.every(point);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const summaries = (value: unknown): boolean => Array.isArray(value) && value.every(item => Array.isArray(item) && item.length === 2 && typeof item[0] === "string" && object(item[1]) && (item[1].weighted_mean === null || finite(item[1].weighted_mean)) && typeof item[1].status === "string");
const boundedScore = (value: unknown) => finite(value) && value >= 0 && value <= 100 ? value : null;
const available = (value: unknown, status: string) => finite(value) && !/unavailable|failed|stagnant|incomplete/i.test(status) ? value : null;
const metricState = (items: [string, { weighted_mean: number | null; status: string; weighted_mean_unbounded?: boolean }][], key: string) => {
  const item = items.find(([name]) => name === key)?.[1];
  if (!item || /unavailable|failed|incomplete/i.test(item.status)) return "unavailable" as const;
  if (/stagnant/i.test(item.status)) return "stagnant" as const;
  if (item.weighted_mean_unbounded) return "unbounded" as const;
  return item.weighted_mean === null ? "unavailable" as const : undefined;
};
const metric = (items: [string, { weighted_mean: number | null; status: string }][], key: string) => {
  const item = items.find(([name]) => name === key)?.[1];
  return item ? available(item.weighted_mean, item.status) : null;
};

function validVisualization(value: VentilationVisualization): boolean {
  if (value.type !== "ventilation" || !Array.isArray(value.rooms)) return false;
  if (value.overall_score !== null && !finite(value.overall_score)) return false;
  if (!value.rooms.every(room => object(room) && typeof room.room_id === "string" && typeof room.eligible === "boolean" && (room.score === null || finite(room.score)) && (room.reliability_score === null || finite(room.reliability_score)))) return false;
  if (!value.analysis) return true;
  const analysis = value.analysis;
  return Array.isArray(analysis.rooms) && Array.isArray(analysis.hallway_sections) && Array.isArray(analysis.nodes) && Array.isArray(analysis.connections) &&
    (analysis.directions == null || (Array.isArray(analysis.directions) && analysis.directions.every(item => object(item) && typeof item.wind_direction === "string" && typeof item.status === "string" && (item.physical_metrics == null || (object(item.physical_metrics) && Array.isArray(item.physical_metrics.nodes) && Array.isArray(item.physical_metrics.airflows) && Array.isArray(item.physical_metrics.rooms)))))) &&
    analysis.rooms.every(room => typeof room.room_id === "string" && summaries(room.metric_summaries) && Array.isArray(room.section_geometries) && room.section_geometries.every(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && (entry[1] === null || polygon(entry[1])))) &&
    analysis.hallway_sections.every(section => typeof section.room_id === "string" && typeof section.node_id === "string" && typeof section.room_type === "string" && summaries(section.metric_summaries)) &&
    analysis.nodes.every(node => typeof node.id === "string" && (node.geometry === null || polygon(node.geometry))) &&
    analysis.connections.every(connection => typeof connection.start_node_id === "string" && typeof connection.end_node_id === "string" && typeof connection.is_synthetic === "boolean" && typeof connection.is_virtual === "boolean" && (connection.opening_id === null || typeof connection.opening_id === "string") && (connection.geometry === null || (Array.isArray(connection.geometry) && connection.geometry.length === 2 && connection.geometry.every(point))));
}

export function ventilationEvaluation(result: GenerationResult, direction: string | null = null): VentilationEvaluationData {
  const evaluation = result.evaluations.find(item => item.key === "natural_ventilation");
  const raw = evaluation?.visualization;
  const score = boundedScore(evaluation?.score);
  if (!raw || raw.type !== "ventilation" || !validVisualization(raw)) return { score, visualization: null, regions: [], transitions: [], availableMetrics: [], directions: [] };

  const regions: VentilationFieldRegion[] = [];
  const transitions: VentilationTransition[] = [];
  const analysis = raw.analysis;
  const directions = (analysis?.directions ?? []).filter(item => typeof item.wind_direction === "string").map(item => ({ id: item.wind_direction, weight: finite(item.weight) ? item.weight : null, status: item.status }));
  const scenario = direction ? analysis?.directions?.find(item => item.wind_direction === direction) : null;
  const scenarioAvailable = !!scenario && !/unavailable|failed|stagnant|incomplete/i.test(scenario.status);
  if (analysis) {
    const roomScores = new Map(raw.rooms.map(room => [room.room_id, room]));
    for (const room of analysis.rooms) {
      const scoreData = roomScores.get(room.room_id);
      if (!scoreData?.eligible) continue;
      const values: VentilationFieldRegion["values"] = {
        quality: boundedScore(scoreData.score),
        reliability: boundedScore(scoreData.reliability_score),
        age_based_ach: metric(room.metric_summaries, "age_based_ach"),
        total_ach: metric(room.metric_summaries, "total_ach"),
        direct_outdoor_ach: metric(room.metric_summaries, "direct_outdoor_ach"),
      };
      const states: NonNullable<VentilationFieldRegion["states"]> = {
        age_based_ach: metricState(room.metric_summaries, "age_based_ach"),
        total_ach: metricState(room.metric_summaries, "total_ach"),
        direct_outdoor_ach: metricState(room.metric_summaries, "direct_outdoor_ach"),
      };
      if (direction) {
        const score = scoreData.directional_scores?.find(item => item.wind_direction === direction);
        const physical = room.directional_metrics?.find(item => item.wind_direction === direction)?.metrics;
        values.quality = scenarioAvailable && score && !/unavailable|failed|stagnant|incomplete/i.test(score.direction_status) ? boundedScore(score.score) : null;
        values.reliability = null;
        values.age_based_ach = scenarioAvailable && physical ? available(physical.age_based_ach, physical.air_age_status) : null;
        values.total_ach = scenarioAvailable && physical ? available(physical.total_ach, physical.metric_status) : null;
        values.direct_outdoor_ach = scenarioAvailable && physical ? available(physical.direct_outdoor_ach, physical.metric_status) : null;
        states.age_based_ach = !scenarioAvailable || !physical ? "unavailable" : /stagnant/i.test(physical.air_age_status) ? "stagnant" : /unbounded/i.test(physical.air_age_status) ? "unbounded" : /unavailable|failed|incomplete/i.test(physical.air_age_status) ? "unavailable" : undefined;
        states.total_ach = !scenarioAvailable || !physical || /unavailable|failed|incomplete/i.test(physical.metric_status) ? "unavailable" : /unbounded/i.test(physical.metric_status) ? "unbounded" : undefined;
        states.direct_outdoor_ach = states.total_ach;
      }
      for (const [id, shape] of room.section_geometries) if (shape && polygon(shape)) regions.push({ id, points: shape.points, values, states });
    }
    for (const section of analysis.hallway_sections) {
      const node = analysis.nodes.find(item => item.id === section.node_id);
      const shape = node?.geometry;
      if (!shape || !polygon(shape) || /garage/i.test(section.room_type)) continue;
      const values: VentilationFieldRegion["values"] = {
        quality: metric(section.metric_summaries, "score"),
        reliability: metric(section.metric_summaries, "reliability"),
        age_based_ach: metric(section.metric_summaries, "age_based_ach"),
        total_ach: metric(section.metric_summaries, "total_ach"),
        direct_outdoor_ach: metric(section.metric_summaries, "direct_outdoor_ach"),
      };
      const states: NonNullable<VentilationFieldRegion["states"]> = {
        age_based_ach: metricState(section.metric_summaries, "age_based_ach"),
        total_ach: metricState(section.metric_summaries, "total_ach"),
        direct_outdoor_ach: metricState(section.metric_summaries, "direct_outdoor_ach"),
      };
      if (direction) {
        const physical = scenario?.physical_metrics?.nodes?.find(item => item.node_id === section.node_id);
        values.quality = null; values.reliability = null;
        values.age_based_ach = scenarioAvailable && physical ? available(physical.age_based_ach, physical.air_age_status) : null;
        values.total_ach = scenarioAvailable && physical ? available(physical.total_ach, physical.metric_status) : null;
        values.direct_outdoor_ach = scenarioAvailable && physical ? available(physical.direct_outdoor_ach, physical.metric_status) : null;
        states.age_based_ach = !scenarioAvailable || !physical ? "unavailable" : /stagnant/i.test(physical.air_age_status) ? "stagnant" : /unavailable|failed|incomplete/i.test(physical.air_age_status) ? "unavailable" : undefined;
        states.total_ach = !scenarioAvailable || !physical || /unavailable|failed|incomplete/i.test(physical.metric_status) ? "unavailable" : undefined;
        states.direct_outdoor_ach = states.total_ach;
      }
      regions.push({ id: section.node_id, points: shape.points, values, states });
    }
    const regionIds = new Set(regions.map(region => region.id));
    for (const connection of analysis.connections) {
      if (!connection.geometry || !regionIds.has(connection.start_node_id) || !regionIds.has(connection.end_node_id)) continue;
      const startHall = analysis.hallway_sections.find(section => section.node_id === connection.start_node_id);
      const endHall = analysis.hallway_sections.find(section => section.node_id === connection.end_node_id);
      if (connection.is_virtual && startHall && endHall && startHall.room_id === endHall.room_id) {
        transitions.push({ start: connection.start_node_id, end: connection.end_node_id, points: connection.geometry, kind: "hallway" });
        continue;
      }
      if (!connection.opening_id || connection.is_synthetic || connection.is_virtual) continue;
      const opening = result.floor_plan.openings.find(item => item.id === connection.opening_id);
      if (!opening || (opening.opening_type && opening.opening_type !== "door")) continue;
      transitions.push({ start: connection.start_node_id, end: connection.end_node_id, points: opening.start && opening.end ? [opening.start, opening.end] : connection.geometry, openingId: connection.opening_id, ...(opening.purpose === "cased_opening" ? { kind: "arch" as const } : {}) });
    }
  }
  const candidates: VentilationMetric[] = ["quality", "age_based_ach", "total_ach", "direct_outdoor_ach", "reliability"];
  const availableMetrics = candidates.filter(key => regions.some(region => finite(region.values[key])));
  return { score: boundedScore(raw.overall_score) ?? score, visualization: raw, regions, transitions, availableMetrics, directions };
}

export const windDirectionLabel = (id: string) => id.split("_").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

export function ventilationRoomInspection(result: GenerationResult, roomId: string, direction: string | null) {
  const evaluation = ventilationEvaluation(result, direction), raw = evaluation.visualization;
  const room = raw?.rooms.find(item => item.room_id === roomId);
  const aggregate = raw?.analysis?.rooms.find(item => item.room_id === roomId);
  const directionScore = direction ? room?.directional_scores?.find(item => item.wind_direction === direction) : undefined;
  const physical = direction ? aggregate?.directional_metrics?.find(item => item.wind_direction === direction)?.metrics : undefined;
  const scenario = direction ? evaluation.directions.find(item => item.id === direction) : undefined;
  const valid = !direction || (!!scenario && !/unavailable|failed|stagnant|incomplete/i.test(scenario.status));
  const values = direction ? {
    quality: valid && directionScore && !/unavailable|failed|stagnant|incomplete/i.test(directionScore.direction_status) ? boundedScore(directionScore.score) : null,
    age_based_ach: valid && physical ? available(physical.age_based_ach, physical.air_age_status) : null,
    total_ach: valid && physical ? available(physical.total_ach, physical.metric_status) : null,
    direct_outdoor_ach: valid && physical ? available(physical.direct_outdoor_ach, physical.metric_status) : null,
    reliability: null,
  } : {
    quality: boundedScore(room?.score),
    age_based_ach: aggregate ? metric(aggregate.metric_summaries, "age_based_ach") : null,
    total_ach: aggregate ? metric(aggregate.metric_summaries, "total_ach") : null,
    direct_outdoor_ach: aggregate ? metric(aggregate.metric_summaries, "direct_outdoor_ach") : null,
    reliability: boundedScore(room?.reliability_score),
  };
  const statuses = direction ? [scenario?.status, directionScore?.direction_status, physical?.metric_status, physical?.air_age_status] : [aggregate?.status];
  const notes = statuses.filter((status): status is string => !!status && /unavailable|failed|stagnant|incomplete/i.test(status));
  if (!direction && aggregate?.stagnant_directions?.length) notes.push(`Stagnant: ${aggregate.stagnant_directions.map(windDirectionLabel).join(", ")}`);
  if (!direction && room?.unavailable_directions?.length) notes.push(`Unavailable: ${room.unavailable_directions.map(windDirectionLabel).join(", ")}`);
  return { values, weakest: direction ? null : room?.worst_direction ?? null, status: notes.join("; ") || null };
}
