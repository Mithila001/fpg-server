type Rect = readonly [x: number, y: number, width: number, height: number];
type Room = {
  id: string;
  label: string;
  color: string;
  initial: Rect;
  refined: Rect;
  ventilation?: "low" | "medium" | "high";
};

export const rooms: readonly Room[] = [
  { id: "bath", label: "Bathroom", color: "bath", initial: [86, 51, 53, 54], refined: [80, 43, 65, 66] },
  { id: "bed-1", label: "Bedroom 1", color: "bed", initial: [147, 44, 151, 58], refined: [145, 43, 159, 66], ventilation: "high" },
  { id: "dining", label: "Dining", color: "living", initial: [309, 50, 85, 91], refined: [304, 43, 96, 100], ventilation: "high" },
  { id: "hall", label: "Hallway", color: "hall", initial: [88, 113, 214, 25], refined: [80, 109, 224, 34] },
  { id: "bed-2", label: "Bedroom 2", color: "bed", initial: [82, 147, 79, 88], refined: [80, 143, 87, 94], ventilation: "medium" },
  { id: "kitchen", label: "Kitchen", color: "kitchen", initial: [169, 145, 58, 86], refined: [167, 143, 62, 94], ventilation: "medium" },
  { id: "living", label: "Living room", color: "living", initial: [232, 144, 70, 60], refined: [229, 143, 75, 68] },
  { id: "garage", label: "Garage", color: "garage", initial: [310, 149, 87, 85], refined: [304, 143, 96, 94], ventilation: "low" },
  { id: "veranda", label: "Veranda", color: "hall", initial: [232, 212, 69, 21], refined: [229, 211, 75, 26] },
];

type Opening = readonly [
  start: number, end: number,
  kind: "interior" | "entry" | "window",
  swing?: 1 | -1,
];
type Wall = readonly [
  axis: "h" | "v", fixed: number, start: number, end: number,
  openings?: readonly Opening[],
];

// Each run is shared by the rooms on either side. Opening spans are measured along its axis.
export const walls: readonly Wall[] = [
  ["h", 43, 80, 400, [[98, 127, "window"], [186, 239, "window"], [329, 375, "window"]]],
  ["h", 237, 80, 400, [[184, 222, "window"], [250, 289, "entry"], [318, 386, "entry"]]],
  ["v", 80, 43, 237, [[174, 210, "window"]]],
  ["v", 400, 43, 237, [[78, 113, "window"]]],
  ["h", 109, 80, 304, [[102, 126, "interior", -1], [199, 224, "interior", -1]]],
  ["h", 143, 80, 400, [[112, 138, "interior", 1], [182, 207, "interior", 1], [251, 290, "interior"], [332, 358, "interior", 1]]],
  ["h", 211, 229, 304, [[255, 282, "entry", -1]]],
  ["v", 145, 43, 109],
  ["v", 167, 143, 237],
  ["v", 229, 143, 237],
  ["v", 304, 43, 237, [[114, 137, "interior", -1]]],
];

export const walkingRoutes = [
  [[271, 244], [271, 126], [211, 126], [211, 90]],
  [[271, 126], [347, 126], [347, 105]],
] as const;

export const airStreams = [
  [[353, 34], [353, 95], [411, 95]],
  [[203, 247], [203, 197], [195, 180], [195, 126], [211, 126], [211, 34]],
] as const;
