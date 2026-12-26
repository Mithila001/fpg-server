# FPG Server

FPG Server keeps a minimal FastAPI host with health and readiness endpoints. Spatial preparation and floor-plan preprocessing, direct solving and refinement are also available as independent Python services; they are not yet exposed over HTTP. Post-processing, opening generation and architectural evaluation are later phases.

## Run locally

Use Python 3.11 or newer from the `fpg-server/` directory:

```sh
python -m pip install .
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

The application exposes `/health`, `/ready`, and FastAPI's generated `/docs` and `/openapi.json`. Check startup with:

```sh
python -m scripts.smoke_startup
```

## Configuration and deployment

`FPG_CORS_ORIGINS` is a comma-separated list of browser origins. Its local default allows the Vite development server on port 5173. Docker Compose also reads `FPG_HOST_PORT` (default `8001`), `FPG_CPU_LIMIT` (default `2`) and `FPG_MEMORY_LIMIT` (default `4g`).

Server-owned spatial and execution defaults are in `app/config/server.toml`. Computational settings start from FPG Core's public generation defaults and are decoded and validated through Core's public configuration API; server overrides can be placed in the `[computational]` table. Core configuration is loaded for validation, but neither service pipeline is run at startup.

Run `python -m scripts.check_foundation` for the lightweight configuration and service-contract self-check. Spatial inputs use Core polygon and road-attachment types. Floor-plan inputs mirror Core preprocessing and may carry optional floor placement origin and width alignment without requiring a spatial preparation result.

Call the spatial service directly with `app.services.spatial.service.prepare_spatial(SpatialPreparationInput(...))`. It returns Core's buildable and usable results, geometric details, placement transform and duration in the shared service result contract. Run `python -m scripts.check_spatial_service` to verify the service independently.

Call floor-plan generation directly with `app.services.floor_plan.service.prepare_and_generate(FloorPlanGenerationInput(...))`. The service uses one cooperative deadline for preprocessing, initial solving and profile B refinement, and returns an intermediate result for later Phase 4 stages. Core configuration validation, preprocessing, solver model preparation and result extraction are synchronous and cannot be interrupted; each CP-SAT search limit is capped by the remaining deadline. Run `python -m scripts.check_generation_service` for controlled retry, hallway, seed, deadline and refinement checks.

Run `docker compose up --build` to build and start the API container. No database or background worker is required at startup; service configuration and Core configuration validation occur when a Python service is called.

See [architecture](docs/ARCHITECTURE.md) and [API](docs/API.md) for the current transitional state.
