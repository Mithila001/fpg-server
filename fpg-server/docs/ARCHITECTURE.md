# Architecture

The server is currently a small FastAPI application. `app/main.py` configures CORS, generic HTTP error responses, and the `/health` and `/ready` endpoints. FastAPI provides the OpenAPI schema and interactive documentation.

FPG Core 0.3.0 remains a declared package dependency, but the app does not import it or run computational operations. The previous generation pipeline, profile system, job manager, worker processes, SQLite store, generation API and SSE contract were removed. Direct Core integration will be designed and verified in a later phase.

The application has no database or background-service startup requirements. Deployment settings are limited to CORS origins and the Docker Compose host port and resource limits.
