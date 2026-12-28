import type { GenerationResult } from "./job-types";
import type { VentilationVisualization } from "./analytics-types";
import type { Point } from "../visualization/floor-plan";

export type VentilationMetric = "quality" | "age_based_ach" | "total_ach" | "direct_outdoor_ach" | "reliability";
export interface VentilationFieldRegion { id: string; points: Point[]; values: Partial<Record<VentilationMetric, number | null>> }
export interface VentilationTransition { start: string; end: string; points: [Point, Point]; kind?: "hallway" | "arch"; openingId?: string }
export interface VentilationEvaluationData {
  score: number | null;
  visualization: VentilationVisualization | null;
  regions: VentilationFieldRegion[];
  transitions: VentilationTransition[];
  availableMetrics: VentilationMetric[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const point = (value: unknown): value is Point => !!value && typeof value === "object" && finite((value as Point).x) && finite((value as Point).y);
const polygon = (value: unknown): value is { points: Point[] } => !!value && typeof value === "object" && Array.isArray((value as { points?: unknown }).points) && (value as { points: unknown[] }).points.length >= 3 && (value as { points: unknown[] }).points.every(point);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const summaries = (value: unknown): boolean => Array.isArray(value) && value.every(item => Array.isArray(item) && item.length === 2 && typeof item[0] === "string" && object(item[1]) && (item[1].weighted_mean === null || finite(item[1].weighted_mean)) && typeof item[1].status === "string");
const boundedScore = (value: unknown) => finite(value) && value >= 0 && value <= 100 ? value : null;
const available = (value: unknown, status: string) => finite(value) && !/unavailable|failed|stagnant|incomplete/i.test(status) ? value : null;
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
    analysis.rooms.every(room => typeof room.room_id === "string" && summaries(room.metric_summaries) && Array.isArray(room.section_geometries) && room.section_geometries.every(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && (entry[1] === null || polygon(entry[1])))) &&
    analysis.hallway_sections.every(section => typeof section.room_id === "string" && typeof section.node_id === "string" && typeof section.room_type === "string" && summaries(section.metric_summaries)) &&
    analysis.nodes.every(node => typeof node.id === "string" && (node.geometry === null || polygon(node.geometry))) &&
    analysis.connections.every(connection => typeof connection.start_node_id === "string" && typeof connection.end_node_id === "string" && typeof connection.is_synthetic === "boolean" && typeof connection.is_virtual === "boolean" && (connection.opening_id === null || typeof connection.opening_id === "string") && (connection.geometry === null || (Array.isArray(connection.geometry) && connection.geometry.length === 2 && connection.geometry.every(point))));
}

export function ventilationEvaluation(result: GenerationResult): VentilationEvaluationData {
  const evaluation = result.evaluations.find(item => item.key === "natural_ventilation");
  const raw = evaluation?.visualization;
  const score = boundedScore(evaluation?.score);
  if (!raw || raw.type !== "ventilation" || !validVisualization(raw)) return { score, visualization: null, regions: [], transitions: [], availableMetrics: [] };

  const regions: VentilationFieldRegion[] = [];
  const transitions: VentilationTransition[] = [];
  const analysis = raw.analysis;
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
      for (const [id, shape] of room.section_geometries) if (shape && polygon(shape)) regions.push({ id, points: shape.points, values });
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
      regions.push({ id: section.node_id, points: shape.points, values });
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
  return { score: boundedScore(raw.overall_score) ?? score, visualization: raw, regions, transitions, availableMetrics };
}
