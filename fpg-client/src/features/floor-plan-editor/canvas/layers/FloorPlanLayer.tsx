import { Fragment, useMemo, useState } from "react";
import { Circle, Group, Line, Text } from "react-konva";
import type {
  FloorPlan,
  FloorPlanOpening,
  FloorPlanRoom,
} from "../../../../types";
import { roomLabelPlacement } from "../../display/plan-dimensions";

interface FloorPlanLayerProps {
  plan: FloorPlan;
  scale: number;
  opacity?: number;
  interactive?: boolean;
  provisional?: boolean;
  highlightedRoomIds?: ReadonlySet<string>;
}

const ROOM_COLORS: Record<string, string> = {
  bedroom: "#eef2ff",
  bathroom: "#ecfdf5",
  attached_bathroom: "#ecfeff",
  living_room: "#f8fafc",
  kitchen: "#fffbeb",
  dining_room: "#fff1f2",
  hallway: "#fff7ed",
  veranda: "#f0fdfa",
  garage: "#f1f5f9",
  open_area: "#fafafa",
};

const flatten = (points: Array<{ x: number; y: number }>): number[] =>
  points.flatMap((point) => [point.x, point.y]);

const RoomShape = ({ room, scale, interactive, highlighted }: { room: FloorPlanRoom; scale: number; interactive: boolean; highlighted: boolean }) => {
  const [hovered, setHovered] = useState(false);
  const placement = useMemo(() => roomLabelPlacement(room.boundary.points), [room.boundary.points]);
  const center = placement.center;
  const availableWidthPx = Math.max(0, placement.width * scale - 10);
  const labelWidth = Math.min(140, availableWidthPx) / scale;
  const labelHeight = 18 / scale;
  const showLabel = availableWidthPx >= 28 && placement.height * scale >= 22;

  return (
    <Fragment>
      <Line
        points={flatten(room.boundary.points)}
        closed
        fill={hovered ? "#e0e7ff" : room.role === "solver_placeholder" ? "#f1f5f9" : (ROOM_COLORS[room.roomType] ?? "#fafafa")}
        stroke={hovered || highlighted ? "#6366f1" : "#475569"}
        strokeWidth={(hovered || highlighted ? 2.5 : 1.8) / scale}
        lineJoin="round"
        dash={room.role === "solver_placeholder" ? [7 / scale, 4 / scale] : undefined}
        opacity={room.role === "solver_placeholder" ? 0.7 : 1}
        listening={interactive}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      />
      {showLabel && <Text
        x={center.x - labelWidth / 2}
        y={center.y - labelHeight / 2}
        width={labelWidth}
        height={labelHeight}
        text={room.name}
        fontSize={11 / scale}
        fontStyle="bold"
        fill="#334155"
        align="center"
        verticalAlign="middle"
        wrap="none"
        ellipsis
        listening={false}
      />}
    </Fragment>
  );
};

const OpeningShape = ({
  opening,
  scale,
}: {
  opening: FloorPlanOpening;
  scale: number;
}) => {
  const points = [
    opening.start.x,
    opening.start.y,
    opening.end.x,
    opening.end.y,
  ];
  const isWindow = opening.openingType === "window";
  const openingColor = isWindow
    ? "#0284c7"
    : opening.purpose === "main_entrance"
      ? "#ea580c"
      : opening.purpose === "secondary_entrance"
        ? "#d97706"
      : "#7c3aed";
  const dx = opening.end.x - opening.start.x;
  const dy = opening.end.y - opening.start.y;
  const openingLength = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / openingLength, y: dx / openingLength };
  const railOffset = 1.7 / scale;
  const jamb = 4 / scale;

  return (
    <Fragment>
      <Line points={points} stroke="#ffffff" strokeWidth={(isWindow ? 8 : 10) / scale} lineCap="butt" listening={false} />
      {isWindow ? (
        <>
          {[-railOffset, railOffset].map((offset) => (
            <Line key={offset} points={[
              opening.start.x + normal.x * offset, opening.start.y + normal.y * offset,
              opening.end.x + normal.x * offset, opening.end.y + normal.y * offset,
            ]} stroke={openingColor} strokeWidth={2 / scale} lineCap="butt" listening={false} />
          ))}
        </>
      ) : (
        <>
          <Line points={points} stroke={openingColor}
            strokeWidth={(opening.purpose === "main_entrance" ? 5.5 : 4.5) / scale}
            lineCap="butt" listening={false} />
          {[opening.start, opening.end].map((point, index) => (
            <Fragment key={`${opening.id}-jamb-${index}`}>
              <Line points={[point.x - normal.x * jamb, point.y - normal.y * jamb, point.x + normal.x * jamb, point.y + normal.y * jamb]}
                stroke={openingColor} strokeWidth={2 / scale} listening={false} />
              <Circle x={point.x} y={point.y} radius={2.2 / scale} fill="#ffffff" stroke={openingColor} strokeWidth={1.4 / scale} listening={false} />
            </Fragment>
          ))}
        </>
      )}
    </Fragment>
  );
};

export const FloorPlanLayer = ({
  plan,
  scale,
  opacity = 1,
  interactive = false,
  provisional = false,
  highlightedRoomIds,
}: FloorPlanLayerProps) => (
  <Group opacity={opacity}>
    <Line
      points={flatten(plan.boundary.points)}
      closed
      fill="#ffffff"
      stroke="#0f172a"
      strokeWidth={3.5 / scale}
      lineJoin="round"
      listening={false}
    />

    {plan.rooms.map((room) => (
      <RoomShape key={room.id} room={room} scale={scale} interactive={interactive} highlighted={highlightedRoomIds?.has(room.id) ?? false} />
    ))}

    <Line
      points={flatten(plan.boundary.points)}
      closed
      stroke="#0f172a"
      strokeWidth={3.5 / scale}
      lineJoin="round"
      dash={provisional ? [6 / scale, 4 / scale] : undefined}
      listening={false}
    />

    {plan.openings.map((opening) => (
      <OpeningShape key={opening.id} opening={opening} scale={scale} />
    ))}
  </Group>
);
