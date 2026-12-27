# HTTP API

The API is described by `GET /openapi.json` and the interactive `/docs` and `/redoc` pages. `GET /health` and `GET /ready` remain available. All geometry uses project units: 10 units per metre and 100 square units per square metre. Plan and analytical coordinates are floor-local; `placement` gives the origin and two orthonormal axes for transforming local points into land/world coordinates. Wind directions use Core's floor-relative directions.

## Operations

- `GET /configuration` returns selectable room types and their count and size limits, supported aspect-ratio labels, canonical numeric values and numeric range, road roles/types, land-coordinate limits, and default and maximum job budgets. Execution settings and score policy are server-owned.
- `POST /spatial/prepare` accepts `land_boundary` as a list of `{x,y}` points and `roads` as `[{boundary_edge_index,role,road_type}]`. Road indices refer to boundary edges. It synchronously returns buildable and usable boundary points, floor width/length, width alignment and placement.
- `POST /generation/jobs` accepts `floor_limits: {max_width,max_length}`, `aspect_ratio` (a listed label or its canonical numeric value), `rooms: [{room_type,id?,name?,requested_size?}]`, optional `placement`, and optional `budget_seconds`. Unknown fields are rejected. Room size requests are resolved by Core's configured majority policy, so the selected size may be shared across rooms. It returns HTTP 202 and a job status document. Queue waiting does not consume the generation budget.
- `GET /generation/jobs/{id}` returns `id`, `state`, `termination`, Unix timestamps and the latest progress event kind, if any. States are `queued`, `running`, `succeeded`, `unsuccessful`, `failed` and `cancelled`. Successful termination distinguishes `target_reached` and `acceptable_fallback`. A timeout without an acceptable result terminates as `budget_exhausted`.
- `GET /generation/jobs/{id}/events` streams live progress and geometry; see Live generation events below.
- `POST /generation/jobs/{id}/cancel` cancels a queued or running job and returns its status. A terminal job returns 409.
- `GET /generation/jobs/{id}/result` returns a selected, evaluated floor plan for a successful job. While pending it returns 409 `result_pending`; unsuccessful, cancelled and failed jobs return 409 `result_unavailable`.

Example generation request:

```json
{
  "floor_limits": {"max_width": 160, "max_length": 120},
  "aspect_ratio": "4:3",
  "rooms": [
    {"room_type": "bedroom", "id": "bedroom-1", "requested_size": "medium"},
    {"room_type": "bathroom"},
    {"room_type": "living_room"},
    {"room_type": "kitchen"}
  ],
  "budget_seconds": 120
}
```

## Result data

The selected result includes termination, job execution duration, score, accepted quality and warnings. `floor_plan` includes local boundary, dimensions, rooms and hallways with polygons, bounding dimensions, area and edge lengths; openings with room associations; Core-derived exterior/shared wall segments; and the optional land placement. Openings describe physical connectivity, including doors and cased passages.

Each evaluation includes its key, group, status, score, contribution, findings and metrics. The traffic visualization contains rule IDs and weights, source/destination IDs, route coordinates, distances, route scores, hallway and room utilization, and Core's sparse relative-density heatmap when available. The privacy visualization contains the evaluated routes and penalties. Natural ventilation contains the evaluated room scores and directional physical measurements; when Core supplies analysis it also includes airflow network nodes and connections, directional signed connection flows, room/section measurements, stagnation and reliability data. Null means the underlying value is unavailable or non-finite; statuses and unbounded flags supplied by Core distinguish those cases. Traffic, privacy and ventilation analytical structures have explicit OpenAPI models, including route and heatmap coordinates, physical measurements, network geometry, directional flows and aggregate reliability. Their existing field names and JSON shapes are unchanged. Other evaluator visualizations are omitted, while their scores, metrics and findings remain available. A skipped or not-applicable evaluator may have no visualization payload.

The server maps data from the completed Core evaluation. It does not invent paths or rerun an independent ventilation analysis. V-01-A separately calculates configurable session-local ventilation and quantities, and adds route offsets, smoothing, volumetric shading, colors and animation. Those presentation or independently recomputed capabilities are not reproduced here. Core network geometry and physical values support a future client visualization when present, but no renderer or configurable re-analysis is supplied. Core wall analysis yields wall centerline segments, not the Lab's display wall solids or quantity overlays.

## Errors and lifecycle

All errors use `{"code":"...","message":"..."}`. Invalid input uses 422, missing or expired jobs 404, pending/unavailable results and terminal cancellation 409, full capacity 503, and unexpected server failures 500. Internal exceptions and worker diagnostics are not returned. Core spatial infeasibility is reported as a 422 structured error. Results expire with server retention and are lost on restart; use a single server instance and one ASGI worker. SSE is live only; persistent storage and historical event replay are not provided.

`python -m scripts.check_http_api` runs focused ASGI integration checks with simulated generation outcomes and a real lightweight spatial preparation. It does not run repeated floor-plan generation.

## Live generation events

`GET /generation/jobs/{id}/events` returns `text/event-stream`. One connection follows the entire job across runs. Each message has an SSE `event` name and a JSON envelope:

```json
{"job_id":"...","type":"assessment","run":2,"stage":"quality_assessment","iteration":null,"outcome":"acceptable","elapsed_seconds":12.3,"payload":{"kind":"assessment","progress_kind":"quality_assessment","score":85},"message":null}
```

`type` and `payload.kind` are `progress`, `geometry`, `assessment`, or `terminal`; `stage` and `progress_kind` are machine-readable identifiers. Run and iteration are absent or null where not applicable. `elapsed_seconds` is measured from execution start and excludes queue time. Progress includes run starts, preprocessing, solver attempts, refinement rounds, retries and job state. Assessments include evaluation, run outcome and quality. Quality outcomes are `invalid`, `below_minimum`, `acceptable` and `target_reached`; an unsuccessful solver or run is identified by its outcome and does not invalidate the last displayed geometry.

A geometry event contains a complete floor-local boundary, room polygons, openings, placement and project-unit scale. `selected: false` denotes a temporary preview. On successful completion a final geometry event has `selected: true` and is taken from the retained selected run; this can differ from the last preview. It is still a visualization snapshot, not the comprehensive analytical result. The terminal payload contains the definitive job state, termination, `result_available` and, on success, a `result_url`. Fetch that URL for the authoritative result. Other terminal outcomes include `budget_exhausted`, `cancelled`, `shutdown`, and `error`.

A new or reconnected stream starts with current status and the most recent available progress/geometry. A terminal job emits selected geometry when successful, followed by its terminal event, then closes. There are no event IDs, replay or historical archive; `Last-Event-ID` is ignored. Clients should close their EventSource after a terminal event. Comments containing `keep-alive` may arrive after 15 seconds of inactivity. A client disconnect does not cancel its job.

Progress is best effort. Each connection buffers at most 32 updates and older updates can be dropped for a slow client; terminal state and latest geometry remain available on reconnect. The server admits at most 32 concurrent event streams per instance; additional connections receive 503 `stream_capacity`. Missing or expired jobs return 404. Worker progress buffering is also bounded, so intermediate updates can be skipped under load. Events are not stored persistently. Reverse proxies must allow long-lived, unbuffered SSE connections.

`python -m scripts.check_sse` checks simulated integrated progress, reconnection, cancellation, timeout, failure, disconnection and bounded subscribers. `python -m scripts.verify_sse_runtime` exercises the production HTTP, job manager, worker, multi-run orchestration, SSE and result adapters; it may execute multiple Core runs and consume the configured generation budget. It accepts an unsuccessful budget exhaustion as a valid outcome; simulated checks cover retries and fallback when they do not occur naturally.

`python -m scripts.check_analytical_contracts` checks analytical mappings against representative Core contract objects without generating a floor plan. Missing analytical payloads remain null; no independent V-01-A ventilation or quantity computation is performed.
