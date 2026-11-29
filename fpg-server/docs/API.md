# HTTP API

All errors use `{ "code": "...", "message": "...", "stage": null }`; internal exceptions and paths are not returned. Validation failures return 422, unknown jobs 404, and a full queue or unready service 503.

- `GET /health` and `GET /ready`: process health and readiness.
- `GET /api/v1/metadata`: active room count rules, room size references, aspect ratios, roads, and units. The current profile has only `medium` size references.
- `POST /api/v1/buildable-space`: `{ "land_boundary": { "points": [{"x":0,"y":0}, ...] }, "roads": [{ "boundary_edge_index": 0, "role": "main_entry", "road_type": "main_road" }] }`. Coordinates are integer project units. Returns original area, buildable and usable boundaries, dimensions, area, per-edge setbacks, entry-road orientation and active profile. This call does not submit a generation job.
- `POST /api/v1/floor-plan-jobs`: `{ "floor_limits": {"max_width":240,"max_length":180}, "aspect_ratio":"4:3", "rooms":[{"room_type":"bedroom","id":"bedroom_1","name":"Bedroom 1","requested_size":"medium"}, ...] }`. Numeric limits and numeric aspect ratios must be finite and positive; room types and requested sizes must be advertised. A 202 response provides `job_id`, `state`, and status, events, and cancellation URLs. Core performs additional requirement validation asynchronously.
- `GET /api/v1/floor-plan-jobs/{job_id}`: current snapshot and eligible best plan, if any.
- `DELETE /api/v1/floor-plan-jobs/{job_id}`: idempotent cancellation; repeated calls return the current snapshot.
- `GET /api/v1/floor-plan-jobs/{job_id}/events`: persisted replay and live SSE; see [SSE](SSE.md).

The shared plan result contains floor and room boundaries, door and window geometry, official score and critical-pass status, candidate and attempt numbers, and an execution summary. `state` describes lifecycle, `outcome` describes the available result, and `stop_reason` describes why execution stopped.
