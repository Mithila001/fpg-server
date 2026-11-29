import { useId, useState } from "react";

type Room = { x: number; y: number; w: number; h: number; fill: string; label: string };
const initialRooms: Room[] = [
  { x: 139, y: 128, w: 131, h: 100, fill: "#e0e7ff", label: "Bedroom 1" },
  { x: 270, y: 128, w: 149, h: 100, fill: "#dbeafe", label: "Bedroom 2" },
  { x: 139, y: 228, w: 280, h: 32, fill: "#f1f5f9", label: "Hall" },
  { x: 139, y: 260, w: 105, h: 70, fill: "#ccfbf1", label: "Bath" },
  { x: 139, y: 330, w: 105, h: 82, fill: "#fef3c7", label: "Kitchen" },
  { x: 244, y: 260, w: 175, h: 152, fill: "#e2e8f0", label: "Living" },
];
const refinedRooms: Room[] = [
  { x: 139, y: 128, w: 142, h: 105, fill: "#e0e7ff", label: "Bedroom 1" },
  { x: 281, y: 128, w: 138, h: 105, fill: "#dbeafe", label: "Bedroom 2" },
  { x: 139, y: 233, w: 280, h: 36, fill: "#f8fafc", label: "Hall" },
  { x: 139, y: 269, w: 92, h: 62, fill: "#ccfbf1", label: "Bath" },
  { x: 139, y: 331, w: 92, h: 81, fill: "#fef3c7", label: "Kitchen" },
  { x: 231, y: 269, w: 188, h: 143, fill: "#e2e8f0", label: "Living" },
];
const hintPoints = [
  { x: 207, y: 173, label: "BR", color: "#4f46e5" },
  { x: 354, y: 175, label: "BR", color: "#4f46e5" },
  { x: 276, y: 246, label: "H", color: "#64748b" },
  { x: 185, y: 293, label: "BA", color: "#0f766e" },
  { x: 189, y: 372, label: "K", color: "#b45309" },
  { x: 331, y: 337, label: "LR", color: "#475569" },
];

const RoomGeometry = ({ rooms, initial = false }: { rooms: Room[]; initial?: boolean }) => (
  <g stroke={initial ? "#6366f1" : "#334155"} strokeWidth={initial ? 1.7 : 3} strokeLinejoin="round">
    {rooms.map(room => (
      <rect key={room.label} x={room.x} y={room.y} width={room.w} height={room.h}
        fill={initial ? "#eef2ff" : room.fill} strokeDasharray={initial ? "6 4" : undefined} />
    ))}
  </g>
);

// A predefined illustration, not solver output. All eight layers share the
// same front-facing coordinate frame; the temporary hint/initial layers retire
// once the subsequent geometry covers them.
const HomeGenerationIllustration = () => {
  const gridId = useId();
  const titleId = useId();
  const [replay, setReplay] = useState(0);
  return (
    <figure className="home-illustration min-w-0">
      <div className="home-drawing">
        <svg key={replay} viewBox="0 0 560 560" className="home-drawing-svg" role="img" aria-labelledby={titleId}>
          <title id={titleId}>Illustrative animation of a land boundary, entry road, usable area, room hint points, initial and refined room geometry, openings and final floor plan.</title>
          <defs>
            <pattern id={gridId} width="14" height="14" patternUnits="userSpaceOnUse">
              <path d="M14 0H0V14" fill="none" stroke="#cbd5e1" strokeWidth=".75" />
            </pattern>
          </defs>
          <rect width="560" height="560" fill="#f8fafc" />
          <rect width="560" height="560" fill={`url(#${gridId})`} opacity=".65" />
          <g className="home-reveal home-reveal-boundary">
            <path d="M66 67 480 52 497 477 78 485Z" fill="#e0e7ff" stroke="#475569" strokeWidth="2.5" strokeLinejoin="round" />
            {[[66, 67], [480, 52], [497, 477], [78, 485]].map(([x, y], index) => (
              <circle key={index} cx={x} cy={y} r="4.5" fill="#6366f1" stroke="white" strokeWidth="1.5" />
            ))}
          </g>
          <g className="home-reveal home-reveal-road">
            <path d="M48 493 517 484 518 522 49 531Z" fill="#64748b" stroke="#475569" strokeWidth="1.5" />
            <path d="M49 512 517 503" stroke="#f8fafc" strokeOpacity=".9" strokeWidth="1.6" strokeDasharray="12 8" />
            <text x="282" y="546" textAnchor="middle" fontSize="12" fontWeight="600" fill="#475569">Entry road</text>
          </g>
          <g className="home-reveal home-reveal-buildable">
            <path d="M100 101 448 89 459 445 109 453Z" fill="#dcfce7" stroke="#059669" strokeWidth="2" strokeDasharray="7 5" />
            <rect x="126" y="114" width="306" height="312" fill="#eff6ff" stroke="#6366f1" strokeWidth="2" />
            <rect x="126" y="114" width="306" height="312" fill={`url(#${gridId})`} opacity=".7" />
            <text x="279" y="106" textAnchor="middle" fontSize="11" fontWeight="600" fill="#047857">Usable area</text>
          </g>
          <g className="home-reveal home-reveal-hints">
            <g className="home-retire-hints">
              {hintPoints.map(({ x, y, label, color }) => (
                <g key={label + x}>
                  <circle cx={x} cy={y} r="11" fill={color} fillOpacity=".12" stroke={color} strokeOpacity=".45" />
                  <circle cx={x} cy={y} r="5" fill={color} stroke="white" strokeWidth="1.4" />
                  <text x={x + 14} y={y + 4} fontSize="12" fontWeight="700" fill={color}>{label}</text>
                </g>
              ))}
            </g>
          </g>
          <g className="home-reveal home-reveal-initial">
            <g className="home-retire-initial"><RoomGeometry rooms={initialRooms} initial /></g>
          </g>
          <g className="home-reveal home-reveal-refined">
            <RoomGeometry rooms={refinedRooms} />
          </g>
          <g className="home-reveal home-reveal-openings" fill="none" strokeLinecap="round">
            {/* White gaps and swing arcs denote doors in the illustrative walls. */}
            {[[168, 233], [310, 233], [166, 269], [302, 269], [318, 412]].map(([x, y]) => (
              <g key={x}>
                <path d={`M${x} ${y}h23`} stroke="#f8fafc" strokeWidth="4.5" />
                <path d={`M${x} ${y}v-23a23 23 0 0 1 23 23`} stroke="#7c3aed" strokeWidth="1.35" />
              </g>
            ))}
            <path d="M231 356v23" stroke="#f8fafc" strokeWidth="4.5" />
            <path d="M231 356h23a23 23 0 0 1-23 23" stroke="#7c3aed" strokeWidth="1.35" />
            <path d="M170 128h47m100 0h47M419 300v44M139 352v30" stroke="#f8fafc" strokeWidth="5" />
            <path d="M170 128h47m100 0h47M419 300v44M139 352v30" stroke="#0284c7" strokeWidth="2.8" />
          </g>
          <g className="home-reveal home-reveal-final" fill="#334155" fontSize="13" fontWeight="600" textAnchor="middle">
            {refinedRooms.map(room => <text key={room.label} x={room.x + room.w / 2} y={room.y + room.h / 2 + 4}>{room.label}</text>)}
            <path d="M139 435H419M139 431v8m280-8v8M444 128v284m-4-284h8m-8 284h8" stroke="#64748b" strokeWidth="1" fill="none" />
            <rect x="249" y="428" width="60" height="15" rx="2" fill="#f8fafc" />
            <text x="279" y="439" fontSize="10" fontWeight="500">Width</text>
            <rect x="423" y="264" width="42" height="15" rx="2" fill="#f8fafc" />
            <text x="444" y="275" fontSize="10" fontWeight="500">Length</text>
          </g>
        </svg>
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-400">
        <span>Illustrative generation</span>
        <button type="button" onClick={() => setReplay(value => value + 1)}
          className="home-replay rounded-md px-2 py-1.5 font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-300">
          Replay
        </button>
      </figcaption>
    </figure>
  );
};

export default HomeGenerationIllustration;
