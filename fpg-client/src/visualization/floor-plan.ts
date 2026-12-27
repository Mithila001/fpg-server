// Relevant geometric fields from the server's FloorPlan result. Coordinates are project units.
export interface Point { x: number; y: number }
export interface Room { id: string; room_type: string; name: string; boundary: Point[] }
export interface Wall { id: string; start: Point; end: Point; kind: string; room_ids: string[]; exterior_side?: string | null }
export interface Opening { id: string; opening_type: string; purpose: string; start: Point; end: Point; connected_room_ids: string[] }
export interface FloorPlan { boundary: Point[]; rooms: Room[]; walls: Wall[]; openings: Opening[]; project_units_per_meter: 10 }
