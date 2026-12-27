# Architecture

`app/main.py` configures FastAPI, CORS, error responses and the application lifespan. The `app/api` layer defines external Pydantic contracts and explicit mappings to the spatial service and generation job manager. FastAPI provides OpenAPI and interactive documentation.

FPG Core 0.3.0 remains a declared package dependency and is imported by the direct Python service modules. The previous generation job manager, worker processes, SQLite store, generation HTTP API and SSE contract were removed. The direct computational services do not require startup initialization; the application lifespan initializes the in-memory job manager.

The service foundation is organized under `app/services/spatial` and `app/services/floor_plan`; shared result and error types are in `app/services/contracts.py`. Spatial preparation uses Core's buildable-land and usable-land APIs. Floor-plan generation preprocesses requirements, solves directly, iteratively refines with profile B, post-processes geometry, generates openings and runs Core's configured architectural evaluation. HTTP clients call the spatial adapter and submit jobs through the application manager; they do not receive internal service dataclasses.

`app/config/server.toml` owns spatial policies and execution defaults. `app/configuration.py` loads spatial settings independently and combines the buildable policy and execution settings with FPG Core's public generation defaults using Core's public decoder and validator. The aggregate may contain Core's candidate configuration fields as part of Core's own schema; the server foundation does not expose or invoke candidate functionality.

The application has no database or external background-service requirements. Deployment settings are limited to CORS origins and the Docker Compose host port and resource limits.

See [Python service contracts and verification](SERVICES.md) for invocation examples, result/error semantics, generation defaults and deadline limitations.

Application orchestration lives in `app/application/generation.py` above the computational service. `generate_job(GenerationJobRequirements(...), progress=callback)` repeats complete runs, records run outcomes and selects the best result that passes critical validation and the configured minimum score. It stops at the desired score, a cooperative deadline, or a non-retryable service error. Each run receives the same monotonic deadline and a distinct base seed. Progress callbacks receive typed events; geometry is deep-copied at publication. Callback consumers should be fast and must handle their own errors. This synchronous layer does not provide jobs, transport, persistence, cancellation or strict interruption of Core operations.

The `[generation_policy]` table in `app/config/server.toml` sets `default_budget_seconds` (120), `maximum_budget_seconds` (600), `minimum_score` (80), and `desired_score` (90). A caller may supply only the job budget; invalid or excessive budgets raise `ValueError`. Policy budgets must be positive and no more than 600 seconds; score thresholds must be ordered in the range 0–100. The existing `[execution]` budget remains the default for callers invoking a single computational run directly.

## Generation job execution

`app.application.jobs.GenerationJobManager` owns an in-memory queue and a fixed number of supervisor threads. Each active job runs in a separately spawned process. The supervisor starts its monotonic execution deadline when it starts the process, terminates an overdue or cancelled worker, and escalates to a kill if necessary. The process uses that same deadline for all Phase 1 runs. A completed acceptable best run is acknowledged by the parent before the worker continues, so a later forced termination can return that checkpoint. Results still being transferred at the deadline have not been acknowledged and cannot be recovered.

`submit(GenerationJobRequirements(...))` returns an ID; `get(id)` returns the current `JobSnapshot` with state, termination, selected result, latest progress and latest geometry. `cancel(id)` cancels a queued or running job. A full queue raises `QueueFullError`; unknown or expired IDs raise `KeyError`. `close()` cancels outstanding jobs and joins the supervisors. FastAPI creates the manager at startup and closes it on shutdown; direct Python users must close their own managers. The state and termination distinguish target success, acceptable timeout fallback, unsuccessful timeout, cancellation and failure. Finished snapshots expire after the configured retention period.

Progress is best effort: the worker forwards typed events through a bounded buffer. The parent keeps the latest progress and geometry and fans updates out to bounded, live per-connection queues. Slow consumers may miss updates. The SSE adapter takes an atomic initial snapshot, emits live updates and closes on terminal state; disconnection does not control the job. Checkpoints use a separate acknowledged channel, and the final result is retrieved through HTTP. There is no event history or replay.

The `[jobs]` table sets `max_concurrent_jobs` (default 1), `queue_capacity` (default 8), and `retention_seconds` (default 1800). The concurrency and retention values must be positive integers; queue capacity is a non-negative integer. These settings and `[generation_policy]` are server-owned. The maximum budget remains 600 seconds. Queue waiting time does not consume the computational budget. Deadline enforcement is subject to process scheduling and termination overhead; it is not a real-time guarantee.

All jobs and results are local to one server process and are lost on restart. Use one application instance and one ASGI worker until shared storage and coordination exist. This layer does not recover from abrupt parent-process termination. Run `python -m scripts.check_generation_jobs` for simulated spawned-process lifecycle checks.

The HTTP result adapter uses Core wall topology and selected scoring payloads. Traffic and privacy routes and natural-ventilation analysis come from the completed evaluation; rendering-specific transformations and Lab's separate session-local analyses remain outside the server. See [HTTP API](API.md) for response semantics and data availability.

See [HTTP API: live generation events](API.md#live-generation-events) for event envelopes, limits, reconnect semantics and verification. SSE is independent of workers and has no persistent archive.
