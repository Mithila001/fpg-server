import { Layer, Line } from "react-konva";
import type { CandidateHint, FloorPlan, Point } from "../../../../types";
import { FloorPlanLayer } from "../layers/FloorPlanLayer";
import { HintMapLayer } from "../layers/HintMapLayer";
import { LandDimensionLayer } from "../layers/LandDimensionLayer";

interface GenerationSceneProps {
  hints: CandidateHint[];
  candidatePlan?: FloorPlan | null;
  provisional?: boolean;
  rejected?: boolean;
  floorBoundary?: Point[];
  scale: number;
}

export const GenerationScene = ({
  hints,
  candidatePlan,
  provisional = false,
  rejected = false,
  floorBoundary = [],
  scale,
}: GenerationSceneProps) => (
  <Layer listening={false}>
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
        <LandDimensionLayer points={floorBoundary} scale={scale} color="#4338ca"
          offsetPx={18} placement="inside" edgeIndexes={[0, 1]} />
      </>
    )}
    {candidatePlan ? (
      <FloorPlanLayer plan={candidatePlan} scale={scale} opacity={provisional ? 0.8 : 1} />
    ) : (
      <HintMapLayer hints={hints} scale={scale} rejected={rejected} />
    )}
  </Layer>
);
