import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { airStreams, rooms, walkingRoutes, walls } from "./home-showcase-plan";

const stages = [
  ["Prepare the land", "Identify usable building space from the land boundary and entry road."],
  ["Generate the initial layout", "Explore an initial arrangement of rooms within the available space."],
  ["Refine the plan", "Refine room geometry, spatial alignment and circulation."],
  ["Generate openings", "Place doors, windows and connections between spaces."],
  ["Evaluate the result", "Examine circulation and estimated natural ventilation."],
] as const;

const timeline = [
  { name: "land", stage: 0, duration: 3750 },
  { name: "initial", stage: 1, duration: 3750 },
  { name: "refined", stage: 2, duration: 3750 },
  { name: "openings", stage: 3, duration: 3750 },
  { name: "routes", stage: 4, duration: 2167 },
  { name: "ventilation", stage: 4, duration: 2416 },
  { name: "reset", stage: 4, duration: 417 },
] as const;

const roomLayers = rooms.map((room, index) => {
  const [x, y, w, h] = room.refined;
  const [ix, iy, iw, ih] = room.initial;
  const geometry = {
    "--x": `${x}px`, "--y": `${y}px`, "--w": `${w}px`, "--h": `${h}px`,
    "--ix": `${ix}px`, "--iy": `${iy}px`, "--iw": `${iw}px`, "--ih": `${ih}px`,
    "--delay": `${467 + index * 32}ms`,
  } as CSSProperties;
  return { ...room, geometry };
});

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(update: () => void) {
  const preference = window.matchMedia(motionQuery);
  preference.addEventListener("change", update);
  return () => preference.removeEventListener("change", update);
}
function subscribeToVisibility(update: () => void) {
  document.addEventListener("visibilitychange", update);
  return () => document.removeEventListener("visibilitychange", update);
}

export default function HomeGenerationShowcase() {
  const id = useId();
  const [position, setPosition] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useSyncExternalStore(subscribeToMotion, () => window.matchMedia(motionQuery).matches);
  const hidden = useSyncExternalStore(subscribeToVisibility, () => document.hidden);
  const remaining = useRef<number>(timeline[0].duration);
  const phase = reduced ? timeline[3] : timeline[position];
  const stopped = paused || hidden;

  useEffect(() => {
    if (reduced || stopped || document.hidden) return;
    const next = (position + 1) % timeline.length;
    const deadline = performance.now() + remaining.current;
    let advanced = false;
    const timer = window.setTimeout(() => {
      if (document.hidden) return;
      advanced = true;
      remaining.current = timeline[next].duration;
      setPosition(next);
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      if (!advanced) remaining.current = Math.max(0, deadline - performance.now());
    };
  }, [position, reduced, stopped]);

  const [title, description] = reduced
    ? ["Finalized example plan", "An illustrative residential layout with refined rooms, doors and windows."]
    : stages[phase.stage];

  return (
    <figure className="home-showcase" data-phase={phase.name} data-paused={stopped}
      data-reduced={reduced} aria-labelledby={`${id}-heading`}>
      <div className="home-showcase-header">
        <h2 className="home-label" id={`${id}-heading`}>Generation process</h2>
        {!reduced && (
          <button type="button" className="home-showcase-pause" onClick={() => setPaused(value => !value)}
            aria-label={paused ? "Resume generation illustration" : "Pause generation illustration"}
            title={paused ? "Resume illustration" : "Pause illustration"}>
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d={paused ? "M6 3.5 12 8l-6 4.5Z" : "M6 4v8m4-8v8"} />
            </svg>
          </button>
        )}
      </div>
      <div className="home-showcase-canvas">
        <svg viewBox="0 0 480 280" preserveAspectRatio="xMidYMid meet" role="img"
          aria-labelledby={`${id}-title ${id}-description`}>
          <title id={`${id}-title`}>Residential floor plan generation illustration</title>
          <desc id={`${id}-description`}>An example parcel becomes a buildable rectangle, then a refined nine-space plan with a front veranda and garage. Walking routes and conceptual ventilation illustrate how the finished plan can be evaluated.</desc>
          <defs>
            <pattern id={`${id}-minor`} width="16" height="16" patternUnits="userSpaceOnUse">
              <path className="showcase-grid-minor" d="M16 0H0V16" />
            </pattern>
            <pattern id={`${id}-grid`} width="80" height="80" patternUnits="userSpaceOnUse">
              <rect width="80" height="80" fill={`url(#${id}-minor)`} />
              <path className="showcase-grid-major" d="M80 0H0V80" />
            </pattern>
            <marker id={`${id}-air`} viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="4" markerHeight="4" orient="auto">
              <path d="m1 1 5.5 3L1 7" className="showcase-air-arrow" />
            </marker>
          </defs>
          <rect x="-480" y="-280" width="1440" height="840" fill={`url(#${id}-grid)`} />
          <g className="showcase-drawing" aria-hidden="true">
            <g className="showcase-site">
              <polygon className="showcase-parcel" points="50,22 426,14 441,245 39,255" />
              <g className="showcase-road">
                <path d="M39 255 441 245 442 265 38 275Z" />
                <path d="M47 265 434 255" />
              </g>
              <polygon className="showcase-setback" points="62,37 413,30 425,233 54,242" />
              <g className="showcase-north" transform="translate(451 27)">
                <text y="0">N</text>
                <path d="M0 8v25m-5-15L0 8l5 10" />
              </g>
            </g>
            <g className="showcase-envelope">
              <rect x="80" y="43" width="320" height="194" />
              <text x="240" y="140">Buildable space</text>
            </g>
            <g className="showcase-plan">
              {roomLayers.map(({ id: roomId, color, refined, ventilation, geometry }) => {
                const [x, y, w, h] = refined;
                return (
                  <g key={roomId} className="showcase-room" data-color={color} style={geometry}>
                    <rect className="showcase-room-fill" />
                    {ventilation && (
                      <rect className="showcase-air-region" data-condition={ventilation}
                        x={x + 2} y={y + 2} width={w - 4} height={h - 4} />
                    )}
                  </g>
                );
              })}
              <g className="showcase-walls">
                {walls.map(([axis, fixed, start, end, openings = []]) => {
                  const offsets = [start, ...openings.flatMap(([from, to]) => [from, to]), end];
                  const solid = offsets.filter((_, index) => index % 2 === 0)
                    .map((from, index) => `M${from} 0H${offsets[index * 2 + 1]}`).join("");
                  return (
                    <g key={`${axis}-${fixed}`} transform={axis === "h"
                      ? `translate(0 ${fixed})` : `translate(${fixed} 0) rotate(90)`}>
                      <path className="showcase-wall" d={solid} />
                      {openings.map(([from, to, kind, swing]) => {
                        const width = to - from;
                        return (
                          <g key={from} data-opening={kind} transform={`translate(${from} 0)`}>
                            <path className="showcase-wall showcase-wall-gap" d={`M0 0H${width}`} />
                            {kind === "window" && <path className="showcase-window" d={`M0 -1.4H${width}M0 1.4H${width}`} />}
                            {kind === "entry" && !swing && <path className="showcase-threshold" d={`M0 0H${width}`} />}
                            {swing && (
                              <g className="showcase-door" transform={`scale(1 ${swing})`}>
                                <path d={`M0 0V${width}`} />
                                <path className="showcase-door-arc" d={`M${width} 0A${width} ${width} 0 0 1 0 ${width}`} />
                              </g>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </g>
              <g className="showcase-routes">
                <text className="showcase-overlay-label" x="240" y="24">Walking routes</text>
                {walkingRoutes.map(points => (
                  <polyline key={points.join(" ")} points={points.join(" ")} pathLength="1" />
                ))}
              </g>
              <g className="showcase-air">
                <text className="showcase-overlay-label" x="240" y="24">Conceptual ventilation</text>
                {airStreams.map(points => (
                  <polyline key={points.join(" ")} points={points.join(" ")} markerEnd={`url(#${id}-air)`} />
                ))}
              </g>
              {roomLayers.map(({ id: roomId, label, geometry }) => (
                <g key={roomId} className="showcase-room-label" style={geometry}><text>{label}</text></g>
              ))}
              <text className="showcase-front" x="240" y="264">FRONT</text>
            </g>
          </g>
        </svg>
      </div>
      <figcaption className="home-showcase-caption">
        {!reduced && <p className="home-showcase-count">0{phase.stage + 1} / 05</p>}
        <h3>{title}</h3>
        <p className="home-showcase-description">{description}</p>
        {!reduced && (
          <div className="home-showcase-progress" aria-hidden="true">
            {stages.map(([name], index) => (
              <span key={name} data-state={index === phase.stage ? "current" : index < phase.stage ? "complete" : "upcoming"} />
            ))}
          </div>
        )}
      </figcaption>
    </figure>
  );
}
