import type Konva from "konva";
import { Group, Circle, Text } from "react-konva";
import { useEffect, useRef } from "react";
import type { CandidateHint } from "../../../../types";

interface HintMapLayerProps { hints: CandidateHint[]; scale: number; rejected?: boolean }
const HINT_LABELS: Record<string, string> = {
  bedroom: "BR", bathroom: "BA", attached_bathroom: "AB", living_room: "LR",
  kitchen: "K", dining_room: "DR", hallway: "H", veranda: "V", garage: "G", open_area: "OA",
};
const COLORS: Record<string, string> = {
  bedroom: "#4f46e5", bathroom: "#0f766e", attached_bathroom: "#0891b2",
  living_room: "#475569", kitchen: "#d97706", dining_room: "#be185d", hallway: "#64748b",
  veranda: "#0d9488", garage: "#64748b",
};
const Hint = ({ hint, scale }: { hint: CandidateHint; scale: number }) => {
  const node = useRef<Konva.Group>(null);
  const initial = useRef({ x: hint.x, y: hint.y });
  useEffect(() => {
    const group = node.current;
    if (!group) return;
    // Konva's native tween interpolates only actual sampled positions.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      group.position({ x: hint.x, y: hint.y });
      return;
    }
    group.to({ x: hint.x, y: hint.y, duration: 0.18 });
  }, [hint.x, hint.y]);
  const color = COLORS[hint.roomType ?? ""] ?? "#6366f1";
  const label = HINT_LABELS[hint.roomType ?? ""] ?? (hint.roomType?.slice(0, 3).toUpperCase() || "H");
  const halo = 28 / scale;
  return (
    <Group ref={node} x={initial.current.x} y={initial.current.y} listening={false}>
      <Circle radius={halo} fillRadialGradientStartPoint={{ x: 0, y: 0 }}
        fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0}
        fillRadialGradientEndRadius={halo} fillRadialGradientColorStops={[0, color + "45", 1, color + "00"]} />
      <Circle radius={4 / scale} fill={color} stroke="#ffffff" strokeWidth={1 / scale} />
      <Text x={7 / scale} y={-12 / scale} text={label} fontSize={10 / scale} fontStyle="bold" fill={color} />
    </Group>
  );
};
export const HintMapLayer = ({ hints, scale, rejected = false }: HintMapLayerProps) => (
  <Group listening={false} opacity={rejected ? 0.35 : 1}>
    {hints.map((hint) => <Hint key={hint.roomId} hint={hint} scale={scale} />)}
  </Group>
);
