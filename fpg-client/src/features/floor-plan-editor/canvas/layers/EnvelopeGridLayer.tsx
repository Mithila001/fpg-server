import { Group, Line } from "react-konva";
import type { Point } from "../../../../types";

// A display grid in project units, not the exact candidate-search grid.
export const EnvelopeGridLayer = ({ boundary, scale }: { boundary: Point[]; scale: number }) => {
  if (boundary.length !== 4) return null;
  const [a, b, c, d] = boundary;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const length = Math.hypot(d.x - a.x, d.y - a.y);
  const step = Math.max(10, Math.ceil(Math.max(width, length) / 600) * 10, Math.ceil(12 / scale / 10) * 10);
  const lerp = (p: Point, q: Point, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const lines = [];
  for (let x = step; x < width; x += step) {
    const first = lerp(a, b, x / width);
    const last = lerp(d, c, x / width);
    lines.push(<Line key={"x" + x} points={[first.x, first.y, last.x, last.y]} stroke="#dce4f0" strokeWidth={0.8 / scale} />);
  }
  for (let y = step; y < length; y += step) {
    const first = lerp(a, d, y / length);
    const last = lerp(b, c, y / length);
    lines.push(<Line key={"y" + y} points={[first.x, first.y, last.x, last.y]} stroke="#dce4f0" strokeWidth={0.8 / scale} />);
  }
  return <Group listening={false}>{lines}</Group>;
};
