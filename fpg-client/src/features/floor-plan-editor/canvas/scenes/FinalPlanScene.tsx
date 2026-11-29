import { Group, Layer } from "react-konva";
import type { FloorPlan, Point } from "../../../../types";
import { averagePoint } from "../../display/plan-dimensions";
import type { PlanDimension } from "../../types/workspace.types";
import { FloorPlanLayer } from "../layers/FloorPlanLayer";
import { PlanDimensionLayer } from "../layers/PlanDimensionLayer";

interface FinalPlanSceneProps {
  plan: FloorPlan;
  scale: number;
  dimensions: PlanDimension[];
  showDimensions: boolean;
  viewRotation?: number;
  rotationCenter?: Point;
}

export const FinalPlanScene = ({
  plan,
  scale,
  dimensions,
  showDimensions,
  viewRotation = 0,
  rotationCenter = { x: 0, y: 0 },
}: FinalPlanSceneProps) => (
  <>
    <Layer>
      <Group x={rotationCenter.x} y={rotationCenter.y} offsetX={rotationCenter.x} offsetY={rotationCenter.y} rotation={viewRotation}>
        <FloorPlanLayer plan={plan} scale={scale} interactive />
      </Group>
    </Layer>

    {showDimensions && dimensions.length > 0 && (
      <Layer listening={false}>
        <Group x={rotationCenter.x} y={rotationCenter.y} offsetX={rotationCenter.x} offsetY={rotationCenter.y} rotation={viewRotation}>
        <PlanDimensionLayer
          dimensions={dimensions}
          scale={scale}
          referenceCenter={averagePoint(plan.boundary.points)}
        />
        </Group>
      </Layer>
    )}
  </>
);
