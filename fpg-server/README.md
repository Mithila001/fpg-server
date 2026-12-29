# FPG Server

FPG Server exposes spatial preparation and background generation jobs through a typed FastAPI HTTP API, as well as direct Python services.

## Run locally

Use Python 3.11 or newer from the `fpg-server/` directory:

```sh
python -m pip install .
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

The application exposes spatial preparation, generation jobs and SSE progress, `/configuration`, `/health`, `/ready`, and FastAPI's generated `/docs` and `/openapi.json`. Check startup with:

```sh
python -m scripts.smoke_startup
```

## Configuration and deployment

`FPG_CORS_ORIGINS` is a comma-separated list of browser origins. Its local default allows the Vite development server on port 5173. Docker Compose also reads `FPG_HOST_PORT` (default `8001`), `FPG_CPU_LIMIT` (default `2`) and `FPG_MEMORY_LIMIT` (default `4g`).

Server-owned spatial and execution defaults are in `app/config/server.toml`. Computational settings start from FPG Core's public generation defaults and are decoded and validated through Core's public configuration API; server overrides can be placed in the `[computational]` table. Core configuration is loaded for validation, but neither service pipeline is run at startup.

Run `python -m scripts.check_foundation` for the lightweight configuration and service-contract self-check. Spatial inputs use Core polygon and road-attachment types. Floor-plan inputs mirror Core preprocessing and may carry an optional floor-local-to-world placement transform without requiring a spatial preparation result.

Call the spatial service directly with `app.services.spatial.service.prepare_spatial(SpatialPreparationInput(...))`. It returns Core's buildable and usable results, geometric details, placement transform and duration in the shared service result contract. Run `python -m scripts.check_spatial_service` to verify the service independently.

Call floor-plan generation directly with `app.services.floor_plan.service.prepare_and_generate(FloorPlanGenerationInput(...))`. It returns the detailed post-processing, openings and architectural evaluation results with the final geometry. The service uses one cooperative deadline across every stage. Core configuration validation, preprocessing, post-processing, solver model preparation/result extraction and architectural evaluation are synchronous and cannot be interrupted; CP-SAT search limits are capped by the remaining deadline where Core supports a limit. Run `python -m scripts.check_generation_service` for controlled solver and completion-stage checks.

From the `fpg-server/` directory, run `docker compose up --build` to build and start the standalone API container. No database or external worker service is required. The FastAPI lifespan initializes the in-memory job manager and validates server configuration. To run the frontend and backend together, follow the [application Docker deployment guide](../README.md#option-a--local-docker-deployment).

See [architecture](docs/ARCHITECTURE.md) and [API](docs/API.md) for the current contracts and execution model.

See [Python services](docs/SERVICES.md) for direct caller contracts, configuration, execution policy, result semantics and verification commands.

For multi-run generation, call `app.application.generation.generate_job` with `GenerationJobRequirements(generation=..., budget_seconds=...)`. The optional callback receives typed progress events with independent geometry snapshots. The result contains all run outcomes, the effective policy and the highest-scoring acceptable selection, if any. A budget-expired result can therefore have a selection; inspect `selected` as well as `termination`. Configuration and invalid budget errors are raised. Non-retryable computational errors terminate the job and are available in the last run result. Deadlines are cooperative, so synchronous Core calls can exceed the budget. Run `python -m scripts.check_generation_application` for simulated orchestration checks.

Background generation is available directly through `app.application.jobs.GenerationJobManager`: submit `GenerationJobRequirements`, inspect snapshots with `get`, cancel with `cancel`, and call `close` when finished. The FastAPI application manages its own instance through its lifespan. The `[jobs]` configuration controls concurrency (default 1), queue capacity (default 8), and completed-job retention (default 1800 seconds). See [architecture](docs/ARCHITECTURE.md#generation-job-execution) for process deadlines, fallback checkpoints, best-effort progress and single-instance limitations. Run `python -m scripts.check_generation_jobs` for simulated lifecycle verification.

Live job progress and temporary geometry are available at `GET /generation/jobs/{id}/events`. See [SSE contracts](docs/API.md#live-generation-events) and run `python -m scripts.check_sse` for simulated integration checks.
