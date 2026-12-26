# FPG Server

FPG Server is a minimal FastAPI foundation for the upcoming FPG Core 0.3.0 integration. Floor-plan computation and related APIs are intentionally unavailable during this transition. The Core dependency remains declared but is not imported or initialized by the application.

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

Run `docker compose up --build` to build and start the API container. No database, profile file, Core computation, or background worker is required at startup.

See [architecture](docs/ARCHITECTURE.md) and [API](docs/API.md) for the current transitional state.
