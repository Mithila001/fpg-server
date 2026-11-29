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
        if (length * scale < 58) return null;
        const offset = Math.min(14 / scale, edge.finalSetback / 2);
        const x = (start.x + end.x) / 2 - dy / length * winding * offset;
        const y = (start.y + end.y) / 2 + dx / length * winding * offset;
        let rotation = Math.atan2(dy, dx) * 180 / Math.PI;
        if (rotation > 90) rotation -= 180;
        if (rotation < -90) rotation += 180;
        const text = `E${edge.edgeIndex + 1} · ${formatProjectLength(edge.finalSetback, "meter")}`;
        const width = Math.max(54, text.length * 6) / scale;
        return (
          <Group key={edge.edgeIndex} x={x} y={y} rotation={rotation}>
            <Rect x={-width / 2} y={-8 / scale} width={width} height={16 / scale} cornerRadius={3 / scale} fill="#ffffff" stroke="#bbf7d0" strokeWidth={1 / scale} />
            <Text x={-width / 2} y={-8 / scale} width={width} height={16 / scale} text={text} fontSize={10 / scale} fontStyle="bold" fill="#166534" align="center" verticalAlign="middle" />
          </Group>
        );
      })}
    </Group>
  );
};
