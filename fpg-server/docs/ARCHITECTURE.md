# Architecture

The server is currently a small FastAPI application. `app/main.py` configures CORS, generic HTTP error responses, and the `/health` and `/ready` endpoints. FastAPI provides the OpenAPI schema and interactive documentation. Computational services are independently callable in Python and are not yet HTTP routes.

FPG Core 0.3.0 remains a declared package dependency and is imported by the direct Python service modules. The previous generation job manager, worker processes, SQLite store, generation HTTP API and SSE contract were removed. The current services do not require startup initialization.

The service foundation is organized under `app/services/spatial` and `app/services/floor_plan`; shared result and error types are in `app/services/contracts.py`. Spatial preparation uses Core's buildable-land and usable-land APIs. Floor-plan generation preprocesses requirements, solves directly, iteratively refines with profile B, post-processes geometry, generates openings and runs Core's configured architectural evaluation. The direct Python services are not exposed as HTTP routes.

`app/config/server.toml` owns spatial policies and execution defaults. `app/configuration.py` loads spatial settings independently and combines the buildable policy and execution settings with FPG Core's public generation defaults using Core's public decoder and validator. The aggregate may contain Core's candidate configuration fields as part of Core's own schema; the server foundation does not expose or invoke candidate functionality.

The application has no database or background-service startup requirements. Deployment settings are limited to CORS origins and the Docker Compose host port and resource limits.

See [Python service contracts and verification](SERVICES.md) for invocation examples, result/error semantics, generation defaults and deadline limitations.

Application orchestration lives in `app/application/generation.py` above the computational service. `generate_job(GenerationJobRequirements(...), progress=callback)` repeats complete runs, records run outcomes and selects the best result that passes critical validation and the configured minimum score. It stops at the desired score, a cooperative deadline, or a non-retryable service error. Each run receives the same monotonic deadline and a distinct base seed. Progress callbacks receive typed events; geometry is deep-copied at publication. Callback consumers should be fast and must handle their own errors. This synchronous layer does not provide jobs, transport, persistence, cancellation or strict interruption of Core operations.

The `[generation_policy]` table in `app/config/server.toml` sets `default_budget_seconds` (120), `maximum_budget_seconds` (600), `minimum_score` (80), and `desired_score` (90). A caller may supply only the job budget; invalid or excessive budgets raise `ValueError`. Policy budgets must be positive and no more than 600 seconds; score thresholds must be ordered in the range 0–100. The existing `[execution]` budget remains the default for callers invoking a single computational run directly.
