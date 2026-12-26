# Architecture

The server is currently a small FastAPI application. `app/main.py` configures CORS, generic HTTP error responses, and the `/health` and `/ready` endpoints. FastAPI provides the OpenAPI schema and interactive documentation. Computational services are independently callable in Python and are not yet HTTP routes.

FPG Core 0.3.0 remains a declared package dependency and is imported by the direct Python service modules. The previous generation job manager, worker processes, SQLite store, generation HTTP API and SSE contract were removed. The current services do not require startup initialization.

The service foundation is organized under `app/services/spatial` and `app/services/floor_plan`; shared result and error types are in `app/services/contracts.py`. Spatial preparation uses Core's buildable-land and usable-land APIs. Floor-plan generation preprocesses requirements, solves directly, iteratively refines with profile B, post-processes geometry, generates openings and runs Core's configured architectural evaluation. The direct Python services are not exposed as HTTP routes.

`app/config/server.toml` owns spatial policies and execution defaults. `app/configuration.py` loads spatial settings independently and combines the buildable policy and execution settings with FPG Core's public generation defaults using Core's public decoder and validator. The aggregate may contain Core's candidate configuration fields as part of Core's own schema; the server foundation does not expose or invoke candidate functionality.

The application has no database or background-service startup requirements. Deployment settings are limited to CORS origins and the Docker Compose host port and resource limits.

See [Python service contracts and verification](SERVICES.md) for invocation examples, result/error semantics, generation defaults and deadline limitations.
