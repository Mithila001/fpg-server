# Python Services

The spatial and floor-plan services are independent Python entry points. Neither imports FastAPI or invokes the other service. A caller may coordinate them, but floor-plan generation also accepts dimensions and placement directly.

## Spatial preparation

Call `app.services.spatial.service.prepare_spatial(SpatialPreparationInput(...))` with a Core `Polygon` and road attachments. Each Core `RoadAttachment` identifies a boundary edge by index and carries its `RoadRole` and `RoadType`; Core derives its segment and orientation from the polygon.

On success, the shared `ServiceResult` contains `SpatialPreparationOutput`. It retains Core's buildable-land result and diagnostics, usable-land result and local-to-world transform details, project units, duration, floor width and length, placement origin, and floor-width alignment. Dimensions and placement can be copied into `FloorPlanGenerationInput` by the caller.

## Floor-plan generation

Call `app.services.floor_plan.service.prepare_and_generate(FloorPlanGenerationInput(...))`. Inputs use Core `FloorLimits`, `RequestedRoom` and `RoomType` values, a numeric or named supported aspect ratio, and optional placement origin/alignment. Each requested room is one room instance; repeat entries for quantities. This call does not require a spatial result.

The generation service runs Core's requirements preprocessing, direct initial solving with bounded retries, profile B refinement, geometric post-processing, opening generation, and architectural evaluation. It resolves the hallway inventory from the initial solution and keeps it fixed for refinement. The same active specification is passed to post-processing and evaluation. Opening generation runs only after successful post-processing; evaluation runs only after successful opening generation.

Successful `GenerationResult` values retain the original request, effective configuration, full Core preprocessing and stage executions, all solver attempts and refinement rounds, seed records, initial and latest refined geometry, post-processing/opening/evaluation diagnostics, final available geometry, stage durations, warnings, and the latest successfully completed stage. The scoring execution includes detailed evaluator findings and visualization payloads, including natural ventilation. Results remain in memory; they are not client response models or persistence formats.

## Configuration and execution policy

`app/config/server.toml` owns spatial and execution settings. It sets canonical units to 10 project units per meter, server setback values, usable-land search/validation limits, a 120-second total generation budget, up to 5 initial solver attempts, solver-selected hallway counts from 1 through 4, profile B refinement for up to 5 rounds, and random seeding per generation request.

The `[computational]` table contains only explicit server overrides. Omitted preprocessing, solver, post-processing, openings and architectural scoring values come from FPG Core's public generation defaults and are decoded and validated through Core's public configuration API. Natural ventilation must remain enabled in architectural scoring. Candidate search, candidate scoring, candidate circulation and candidate-derived hints are not invoked.

The total budget begins at service invocation and is shared across preprocessing, retries, refinement, post-processing, openings and evaluation. CP-SAT search limits for solver and opening generation are capped to the remaining budget. Core configuration validation, preprocessing, post-processing, solver model preparation/result extraction and scoring are synchronous and cannot be interrupted. In particular, the ventilation evaluator has iteration limits but no whole-evaluation time-limit or cancellation API. The service checks the deadline before and after those operations and returns a partial result if time expired; it cannot guarantee process-level timeout enforcement.

## Result and error semantics

`ServiceResult.status` distinguishes `SUCCEEDED`, `PARTIAL`, `INVALID_RESULT`, `UNSUCCESSFUL`, `INVALID_INPUT`, `INVALID_CONFIGURATION`, and `FAILED`. Partial results retain usable geometry and carry a `completion_error` in `GenerationResult`. An invalid architectural result can retain its full generation value and a structured error together. Initial failure without usable geometry returns an error without a generation value.

`ServiceError` carries a stable code, message, stage and optional diagnostics. Codes include `INVALID_INPUT`, `INVALID_CONFIGURATION`, `NO_BUILDABLE_SPACE`, `INFEASIBLE_REQUIREMENTS`, `ATTEMPTS_EXHAUSTED`, `GENERATION_TIMEOUT`, `POST_PROCESSING_FAILED`, `OPENING_GENERATION_FAILED`, `EVALUATION_FAILED`, and `INTERNAL_ERROR`.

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

FastAPI continues to expose only health/readiness and generated documentation routes. There are no computation HTTP endpoints, frontend adapters, background workers, persistence formats or process supervisors. Those require a separate future phase.
