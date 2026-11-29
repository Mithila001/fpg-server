import Konva from "konva";
import { useEffect, useRef, useState } from "react";
import { Group, Layer, Line } from "react-konva";
import type { CandidateHint, FloorPlan, Point } from "../../../../types";
import { FloorPlanLayer } from "../layers/FloorPlanLayer";
import { HintMapLayer } from "../layers/HintMapLayer";
import { LandDimensionLayer } from "../layers/LandDimensionLayer";
import { EnvelopeGridLayer } from "../layers/EnvelopeGridLayer";
import { UsableLandLayer } from "../layers/UsableLandLayer";

const AnimatedPlan = ({ plan, scale, provisional }: { plan: FloorPlan; scale: number; provisional: boolean }) => {
  const group = useRef<Konva.Group>(null);
  const previous = useRef<FloorPlan | null>(null);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const node = group.current;
    const before = previous.current;
    previous.current = plan;
    if (!node || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setHighlighted(new Set());
      return;
    }
    const byId = new Map(before?.rooms.map((room) => [room.id, JSON.stringify(room.boundary.points)]));
    const changed = new Set(plan.rooms.filter((room) => byId.get(room.id) !== JSON.stringify(room.boundary.points)).map((room) => room.id));
    setHighlighted(provisional ? changed : new Set());
    node.opacity(0.6);
    const tween = new Konva.Tween({ node, opacity: 1, duration: 0.22, easing: Konva.Easings.EaseOut });
    tween.play();
    const timeout = setTimeout(() => setHighlighted(new Set()), 450);
    return () => { tween.destroy(); clearTimeout(timeout); };
  }, [plan, provisional]);
  return <Group ref={group}><FloorPlanLayer plan={plan} scale={scale} provisional={provisional} highlightedRoomIds={highlighted} /></Group>;
};

interface GenerationSceneProps {
  hints: CandidateHint[];
  candidatePlan?: FloorPlan | null;
  provisional?: boolean;
  rejected?: boolean;
  floorBoundary?: Point[];
  usableBoundary?: Point[];
  showGrid?: boolean;
  showDimensions?: boolean;
  scale: number;
  viewRotation?: number;
  rotationCenter?: Point;
}

export const GenerationScene = ({
  hints,
  candidatePlan,
  provisional = false,
  rejected = false,
  floorBoundary = [],
  usableBoundary = [],
  showGrid = true,
  showDimensions = true,
  scale,
  viewRotation = 0,
  rotationCenter = { x: 0, y: 0 },
}: GenerationSceneProps) => (
  <Layer listening={false}>
    <Group x={rotationCenter.x} y={rotationCenter.y} offsetX={rotationCenter.x} offsetY={rotationCenter.y} rotation={viewRotation}>
    {usableBoundary.length === 4 && <UsableLandLayer points={usableBoundary} scale={scale} />}
    {floorBoundary.length >= 3 && !candidatePlan && (
      <>
        <Line
          points={floorBoundary.flatMap((point) => [point.x, point.y])}
          closed
          fill="#ffffff"
          stroke="#4f46e5"
          strokeWidth={2 / scale}
          dash={[6 / scale, 4 / scale]}
        />
        {showGrid && <EnvelopeGridLayer boundary={floorBoundary} scale={scale} />}
        {showDimensions && <LandDimensionLayer points={floorBoundary} scale={scale} color="#4338ca"
          offsetPx={18} placement="inside" edgeIndexes={[0, 1]} />}
      </>
    )}
    {candidatePlan ? (
      <AnimatedPlan plan={candidatePlan} scale={scale} provisional={provisional} />
    ) : (
      <HintMapLayer hints={hints} scale={scale} rejected={rejected} />
    )}
    </Group>
  </Layer>
);
