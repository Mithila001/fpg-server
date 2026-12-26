# Architecture

The server is currently a small FastAPI application. `app/main.py` configures CORS, generic HTTP error responses, and the `/health` and `/ready` endpoints. FastAPI provides the OpenAPI schema and interactive documentation.

FPG Core 0.3.0 remains a declared package dependency, but the app does not import it or run computational operations. The previous generation pipeline, profile system, job manager, worker processes, SQLite store, generation API and SSE contract were removed. Direct Core integration will be designed and verified in a later phase.

The service foundation is organized under `app/services/spatial` and `app/services/floor_plan`; shared result and error types are in `app/services/contracts.py`. Their contracts are independent of HTTP and no computational pipelines are connected yet.

`app/config/server.toml` owns spatial policies and execution defaults. `app/configuration.py` combines those with FPG Core's public generation defaults using Core's public decoder and validator. The aggregate may contain Core's candidate configuration fields as part of Core's own schema; the server foundation does not expose or invoke candidate functionality.

The application has no database or background-service startup requirements. Deployment settings are limited to CORS origins and the Docker Compose host port and resource limits.
