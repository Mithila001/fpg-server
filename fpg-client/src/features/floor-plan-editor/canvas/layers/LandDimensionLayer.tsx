import { Arrow, Group, Rect, Text } from "react-konva";
import type { Point } from "../../../../types";
import { formatProjectLength } from "../../../../measurement";
import { polygonCentroid } from "../../engine/geometry/polygon";
import { distance } from "../../engine/geometry/vector";

interface LandDimensionLayerProps {
  points: Point[];
  scale: number;
  color?: string;
  offsetPx?: number;
  placement?: "inside" | "outside";
  edgeIndexes?: number[];
}

const DIMENSION_END_INSET_RATIO = 0.1;

export const LandDimensionLayer = ({
  points,
  scale,
  color = "#64748b",
  offsetPx = 28,
  placement = "outside",
  edgeIndexes,
}: LandDimensionLayerProps) => {
  const centroid = polygonCentroid(points);

  return (
    <Group listening={false}>
      {points.map((start, index) => {
        if (edgeIndexes && !edgeIndexes.includes(index)) return null;
        const end = points[(index + 1) % points.length];
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length < 1e-8) return null;

        const tangent = { x: dx / length, y: dy / length };
        const midpoint = {
          x: (start.x + end.x) / 2,
          y: (start.y + end.y) / 2,
        };
        const normal = { x: -tangent.y, y: tangent.x };
        const fromCenter = {
          x: midpoint.x - centroid.x,
          y: midpoint.y - centroid.y,
        };
        const outwardDirection = normal.x * fromCenter.x + normal.y * fromCenter.y > 0 ? 1 : -1;
        const direction = placement === "inside" ? -outwardDirection : outwardDirection;
        const offset = Math.max(offsetPx, 40 * Math.abs(normal.x)) / scale;
        const nx = normal.x * direction;
        const ny = normal.y * direction;
        const endInset = length * DIMENSION_END_INSET_RATIO;
        const first = {
          x: start.x + tangent.x * endInset + nx * offset,
          y: start.y + tangent.y * endInset + ny * offset,
        };
        const second = {
          x: end.x - tangent.x * endInset + nx * offset,
          y: end.y - tangent.y * endInset + ny * offset,
        };
        const label = { x: midpoint.x + nx * offset, y: midpoint.y + ny * offset };

        return (
          <Group key={`land-dimension-${index}`}>
            <Arrow
              points={[first.x, first.y, second.x, second.y]}
              pointerAtBeginning
              pointerAtEnding
              pointerWidth={5 / scale}
              pointerLength={5 / scale}
              stroke={color}
              strokeWidth={1 / scale}
            />
            <Group x={label.x} y={label.y}>
              <Rect x={-39 / scale} y={-10 / scale} width={78 / scale} height={20 / scale}
                fill="#ffffffeb" cornerRadius={3 / scale} />
              <Text
                x={-39 / scale}
                y={-10 / scale}
                width={78 / scale}
                height={20 / scale}
                verticalAlign="middle"
                text={formatProjectLength(distance(start, end), "meter", { maximumFractionDigits: 2 })}
                fontSize={13 / scale}
                fontStyle="bold"
                fill={color}
                align="center"
              />
            </Group>
          </Group>
        );
      })}
    </Group>
  );
};
