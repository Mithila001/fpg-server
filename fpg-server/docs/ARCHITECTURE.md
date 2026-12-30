# Architecture

`app/main.py` configures FastAPI, CORS, error responses and the application lifespan. The `app/api` layer defines external Pydantic contracts and explicit mappings to the spatial service and generation job manager. FastAPI provides OpenAPI and interactive documentation.

FPG Core 0.3.0 supplies the computational stages used by the Python services. Direct callers can invoke the services without FastAPI startup. The FastAPI lifespan validates configuration and initializes the in-memory job manager for HTTP callers.

The service foundation is organized under `app/services/spatial` and `app/services/floor_plan`; shared result and error types are in `app/services/contracts.py`. Spatial preparation uses Core's buildable-land and usable-land APIs. Floor-plan generation preprocesses requirements, solves directly, iteratively refines with profile B, post-processes geometry, generates openings and runs Core's configured architectural evaluation. HTTP clients call the spatial adapter and submit jobs through the application manager; they do not receive internal service dataclasses.

`app/config/server.toml` owns spatial, execution and job defaults. `app/configuration.py` can load spatial settings independently. For generation it combines the spatial and execution settings with Core's public generation defaults and the server's explicit computational overrides, using Core's public decoder and validator.

The application has no database or external background-service requirements. Deployment and solver settings are described in the [Performance and Configuration Guide](../../docs/PERFORMANCE.md).

See [Python service contracts and verification](SERVICES.md) for invocation examples, result/error semantics, generation defaults and deadline limitations.

Application orchestration lives in `app/application/generation.py` above the computational service. `generate_job(GenerationJobRequirements(...), progress=callback)` repeats complete runs, records run outcomes and selects the best result that passes critical validation and the configured minimum score. It stops at the desired score, a cooperative deadline, or a non-retryable service error. Each run receives the same monotonic deadline and a distinct base seed. Progress callbacks receive typed events; geometry is deep-copied at publication. Callback consumers should be fast and must handle their own errors. This synchronous layer does not provide jobs, transport, persistence, cancellation or strict interruption of Core operations.

The `[generation_policy]` table sets the job defaults (150 seconds, maximum 600 seconds, minimum score 80 and target score 90). Callers can override the job budget within the configured maximum. The job deadline is shared across all runs. The `[execution]` budget applies to a direct pipeline call without a supplied deadline.

## Generation job execution

`app.application.jobs.GenerationJobManager` owns an in-memory queue and a fixed number of supervisor threads. Each active job runs in a separately spawned process. The supervisor sets a monotonic deadline at execution start and terminates an overdue or cancelled worker, escalating to a kill if needed. The worker uses that deadline across all runs. The parent acknowledges each new best acceptable result before the worker continues, so a later timeout can return the last acknowledged result.

`submit(GenerationJobRequirements(...))` returns an ID; `get(id)` returns the current `JobSnapshot` with state, termination, selected result, latest progress and latest geometry. `cancel(id)` cancels a queued or running job. A full queue raises `QueueFullError`; unknown or expired IDs raise `KeyError`. `close()` cancels outstanding jobs and joins the supervisors. FastAPI creates the manager at startup and closes it on shutdown; direct Python users must close their own managers. The state and termination distinguish target success, acceptable timeout fallback, unsuccessful timeout, cancellation and failure. Finished snapshots expire after the configured retention period.

Progress is best effort: the worker forwards typed events through a bounded buffer. The parent keeps the latest progress and geometry and fans updates out to bounded, live per-connection queues. Slow consumers may miss updates. The SSE adapter takes an atomic initial snapshot, emits live updates and closes on terminal state; disconnection does not control the job. Checkpoints use a separate acknowledged channel, and the final result is retrieved through HTTP. There is no event history or replay.

The `[jobs]` table sets `max_concurrent_jobs` (default 1), `queue_capacity` (default 8), and `retention_seconds` (default 1800). The concurrency and retention values must be positive integers; queue capacity is a non-negative integer. These settings and `[generation_policy]` are server-owned. The maximum budget remains 600 seconds. Queue waiting time does not consume the computational budget. Deadline enforcement is subject to process scheduling and termination overhead; it is not a real-time guarantee.

All jobs and results are local to one server process and are lost on restart. Use one application instance and one ASGI worker until shared storage and coordination exist. This layer does not recover from abrupt parent-process termination. Run `python -m scripts.check_generation_jobs` for simulated spawned-process lifecycle checks.

The HTTP result adapter uses Core wall topology and analytical payloads from the completed traffic, privacy and natural-ventilation evaluations. The client owns their visual presentation. See the [HTTP API](API.md) for response details.

See [HTTP API: live generation events](API.md#live-generation-events) for event envelopes, limits, reconnect semantics and verification. SSE is independent of workers and has no persistent archive.
