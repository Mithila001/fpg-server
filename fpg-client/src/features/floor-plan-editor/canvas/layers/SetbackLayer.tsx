import { Group, Rect, Text } from "react-konva";
import type { EdgeSetback, Point } from "../../../../types";
import { formatProjectLength } from "../../../../measurement";
import { signedPolygonArea } from "../../engine/geometry/polygon";

export const SetbackLayer = ({ points, setbacks, scale }: { points: Point[]; setbacks: EdgeSetback[]; scale: number }) => {
  const winding = signedPolygonArea(points) >= 0 ? 1 : -1;
  return (
    <Group listening={false}>
      {setbacks.map((edge) => {
        const start = points[edge.edgeIndex];
        const end = points[(edge.edgeIndex + 1) % points.length];
        if (!start || !end) return null;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        // The complete edge list stays available in the side panel at every zoom.
        if (length * scale < 80) return null;
        const offset = Math.max(22, 42 * Math.abs(dy / length)) / scale;
        const x = (start.x + end.x) / 2 - dy / length * winding * offset;
        const y = (start.y + end.y) / 2 + dx / length * winding * offset;
        const text = `E${edge.edgeIndex + 1} · ${formatProjectLength(edge.finalSetback, "meter")}`;
        const width = Math.max(74, text.length * 7) / scale;
        return (
          <Group key={edge.edgeIndex} x={x} y={y}>
            <Rect x={-width / 2} y={-10 / scale} width={width} height={20 / scale} cornerRadius={3 / scale} fill="#ffffff" stroke="#bbf7d0" strokeWidth={1 / scale} />
            <Text x={-width / 2} y={-10 / scale} width={width} height={20 / scale} text={text} fontSize={12 / scale} fontStyle="bold" fill="#166534" align="center" verticalAlign="middle" />
          </Group>
        );
      })}
    </Group>
  );
};
