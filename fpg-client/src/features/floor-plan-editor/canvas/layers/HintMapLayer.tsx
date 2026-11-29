import Konva from "konva";
import { useEffect, useRef } from "react";
import { Group, Circle, Text } from "react-konva";
import { useHintPosition } from "../use-view-tween";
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
  const { node, initial } = useHintPosition(hint.x, hint.y);
  const color = COLORS[hint.roomType ?? ""] ?? "#6366f1";
  const label = HINT_LABELS[hint.roomType ?? ""] ?? (hint.roomType?.slice(0, 3).toUpperCase() || "H");
  return (
    <Group ref={node} x={initial.x} y={initial.y} listening={false}>
      <Circle name="hint-pulse" radius={9 / scale} stroke={color} strokeWidth={1.5 / scale} opacity={0} />
      <Circle radius={10 / scale} fill={color + "16"} stroke={color + "70"} strokeWidth={1 / scale} />
      <Circle radius={5 / scale} fill={color} stroke="#ffffff" strokeWidth={1.5 / scale} />
      <Text x={13 / scale} y={-7 / scale} text={label} fontSize={12 / scale} fontStyle="bold" fill={color} />
    </Group>
  );
};
export const HintMapLayer = ({ hints, scale, rejected = false }: HintMapLayerProps) => {
  const group = useRef<Konva.Group>(null);
  useEffect(() => {
    const node = group.current;
    if (!node) return;
    const opacity = rejected ? 0.4 : 1;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      node.opacity(opacity);
      return;
    }
    const tween = new Konva.Tween({ node, opacity, duration: 0.15, easing: Konva.Easings.EaseOut });
    tween.play();
    return () => tween.destroy();
  }, [rejected]);

  useEffect(() => {
    const node = group.current;
    if (!node || !hints.length || rejected || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const layer = node.getLayer();
    if (!layer) return;
    const rings = node.find<Konva.Circle>(".hint-pulse");
    const phases = rings.map(() => Math.random() * 1500);
    const animation = new Konva.Animation((frame) => {
      if (!frame) return;
      rings.forEach((ring, index) => {
        const progress = ((frame.time + phases[index]) % 1900) / 1900;
        ring.scale({ x: 1 + progress, y: 1 + progress });
        ring.opacity(Math.sin(progress * Math.PI) * 0.35);
      });
    }, layer);
    const timer = window.setTimeout(() => animation.start(), 1000);
    return () => {
      window.clearTimeout(timer);
      animation.stop();
      rings.forEach((ring) => { ring.opacity(0); ring.scale({ x: 1, y: 1 }); });
      layer.batchDraw();
    };
  }, [hints, rejected]);

  return (
    <Group ref={group} listening={false}>
      {hints.map((hint) => <Hint key={hint.roomId} hint={hint} scale={scale} />)}
    </Group>
  );
};
