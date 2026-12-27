# Python Services

The spatial and floor-plan services are independent Python entry points. Neither imports FastAPI or invokes the other service. A caller may coordinate them, but floor-plan generation also accepts dimensions and placement directly.

## Spatial preparation

Call `app.services.spatial.service.prepare_spatial(SpatialPreparationInput(...))` with a Core `Polygon` and road attachments. Each Core `RoadAttachment` identifies a boundary edge by index and carries its `RoadRole` and `RoadType`; Core derives its segment and orientation from the polygon.

On success, the shared `ServiceResult` contains `SpatialPreparationOutput`. It retains Core's buildable-land result and diagnostics, usable-land result and local-to-world transform details, project units, duration, floor width and length, a floor-local-to-world placement transform, and floor-width alignment. Dimensions and placement can be copied into `FloorPlanGenerationInput` by the caller.

## Floor-plan generation

Call `app.services.floor_plan.service.prepare_and_generate(FloorPlanGenerationInput(...))`. Inputs use Core `FloorLimits`, `RequestedRoom` and `RoomType` values, a numeric or named supported aspect ratio, and an optional Core `RoadAlignedTransform` placement. The origin is the selected corner and its orthonormal, positive-handed axes map local width and length into world coordinates. A smaller floor stays anchored at that corner; in perpendicular mode its local front follows a side edge. Each requested room is one room instance; repeat entries for quantities. This call does not require a spatial result.

The generation service runs Core's requirements preprocessing, direct initial solving with bounded retries, configured profile A or B refinement (B by default), geometric post-processing, opening generation, and architectural evaluation. It resolves the hallway inventory from the initial solution and keeps it fixed for refinement. The same active specification is passed to post-processing and evaluation. Opening generation runs only after successful post-processing; evaluation runs only after successful opening generation.

Successful `GenerationResult` values retain the original request, effective configuration, full Core preprocessing and stage executions, all solver attempts and refinement rounds, seed records, initial and latest refined geometry, post-processing/opening/evaluation diagnostics, final available geometry, stage durations, warnings, and the latest successfully completed stage. The scoring execution includes detailed evaluator findings and visualization payloads, including natural ventilation. Results remain in memory; they are not client response models or persistence formats.

## Configuration and execution policy

`app/config/server.toml` owns spatial and execution settings. It sets canonical units to 10 project units per meter, server setback values, usable-land search/validation limits, a 120-second total generation budget, up to 5 initial solver attempts, solver-selected hallway counts from 1 through 4, profile B refinement for up to 5 rounds, and random seeding per generation request.

These execution values are defaults, not hard-coded upper bounds. Time budget and attempt count must be positive integers, hallway bounds must be ordered positive integers, and refinement rounds must be a non-negative integer. Larger settings remain subject to Core validation and the shared execution deadline.

Spatial preparation loads and validates only the spatial table; invalid execution or computational values do not block it. The aggregate generation loader also validates the buildable policy required by Core. The `[computational]` table contains only explicit server overrides. Omitted preprocessing, solver, post-processing, openings and architectural scoring values come from FPG Core's public generation defaults and are decoded and validated through Core's public configuration API. Natural ventilation must remain enabled in architectural scoring. Candidate search, candidate scoring, candidate circulation and candidate-derived hints are not invoked.

The total budget begins at service invocation and is shared across preprocessing, retries, refinement, post-processing, openings and evaluation. The server supplies CP-SAT seeds and the hallway inventory policy; initial geometry has no seed and refinement uses the existing floor plan with fixed inventory. CP-SAT search limits for solver and opening generation are capped to the remaining budget. Slow synchronous stages or long overrides can exhaust the budget before completion; no time is reserved for later stages. Core configuration validation, preprocessing, post-processing, solver model preparation/result extraction and scoring are synchronous and cannot be interrupted. In particular, the ventilation evaluator has iteration limits but no whole-evaluation time-limit or cancellation API. The service checks the deadline before and after those operations and returns a partial result if time expired; it cannot guarantee process-level timeout enforcement.

## Result and error semantics

`ServiceResult.status` distinguishes `SUCCEEDED`, `PARTIAL`, `INVALID_RESULT`, `UNSUCCESSFUL`, `INVALID_INPUT`, `INVALID_CONFIGURATION`, and `FAILED`. Every non-successful result carries one authoritative envelope error. Partial results retain usable geometry. Every correctly typed generation request returns a diagnostic `GenerationResult`, including failures before geometry exists; unavailable fields are `None`. Critical scoring rejection retains the evaluation and is invalid; missing or incomplete natural-ventilation details yield a partial result.

`ServiceError` carries a stable code, message, stage and optional diagnostics. Codes include `INVALID_INPUT`, `INVALID_CONFIGURATION`, `NO_BUILDABLE_SPACE`, `SPATIAL_SEARCH_LIMIT_EXCEEDED`, `INFEASIBLE_REQUIREMENTS`, `ATTEMPTS_EXHAUSTED`, `GENERATION_TIMEOUT`, `POST_PROCESSING_FAILED`, `OPENING_GENERATION_FAILED`, `EVALUATION_FAILED`, and `INTERNAL_ERROR`.

## Verification entry points

Run from `fpg-server/` with its installed environment:

```sh
python -m scripts.check_foundation
python -m scripts.check_spatial_service
python -m scripts.check_generation_service
python -m scripts.verify_generation_runtime
python -m scripts.verify_combined_services
python -m scripts.smoke_startup
```

The `check_` scripts use focused inputs or controlled test doubles. `verify_generation_runtime` performs one representative direct generation run. `verify_combined_services` simulates a caller passing spatial output into a separately invoked generation service. Both runtime verification scripts perform a full Core workflow and are not benchmarks.

## Scope

FastAPI exposes spatial preparation, background generation jobs and configuration discovery through separate HTTP models. See [HTTP API](API.md) and [architecture](ARCHITECTURE.md). The client is not yet integrated, and persistent storage remains future work. Live job progress is available through SSE.
