# Performance and Configuration Guide

Floor-plan generation uses CPU-intensive constraint search, geometric refinement and architectural evaluation. Search is randomized, and convergence depends on the dimensions, room requirements and other constraints. More CPU time or a longer deadline may help a search find an eligible plan. Feasibility and completion time still depend on the problem.

In local runs on an AMD Ryzen 5 5600G (6 cores and 12 threads) with Windows Docker Desktop and WSL2, moderately complex plans were observed within about one minute. The backend was allocated 2 CPUs and 4 GB of RAM. Treat this as an anecdotal reference, with no controlled benchmark or guaranteed timing.

## Docker resources

`FPG_CPU_LIMIT` is a quota for the backend's total CPU time across cores. A limit of 2 allows up to the equivalent of two CPUs when host capacity is available. `FPG_MEMORY_LIMIT` caps the memory available to the backend. Docker's memory units are binary, so `4g` means 4 GiB and `512m` means 512 MiB. Docker's minimum of 6 MiB is an engine validation limit. The app's reference defaults are 2 CPUs and 4 GiB.

The Docker engine can only use resources available to it. On Windows, the WSL2 VM and any host resource limits also affect the CPUs and memory Docker can see. Other workloads share those resources. These commands can help you inspect your own deployment:

```sh
docker stats --no-stream
docker inspect fpg-app-backend-1 --format '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}'
docker info
```

Replace the container name in the second command if your deployment uses a different name. Docker reports the CPU quota in nano-CPUs and the memory limit in bytes.

## Solver and job budgets

Edit [fpg-server/app/config/server.toml](../fpg-server/app/config/server.toml). These excerpts show the existing tables and defaults. Update the keys in place to avoid duplicating TOML tables.

```toml
[computational.floor_plan_solver.initial.solver]
max_time_seconds = 30.0

[execution]
total_time_budget_seconds = 150
maximum_initial_solving_attempts = 5

[generation_policy]
default_budget_seconds = 150
maximum_budget_seconds = 600
minimum_score = 80
desired_score = 90
```

| Profile | Initial solver, seconds per attempt | Direct pipeline, seconds | Default job, seconds |
| --- | ---: | ---: | ---: |
| Default | 30 | 150 | 150 |
| Extended | 60 | 300 | 300 |
| High effort | 90 | 450 | 450 |

Extended and high effort are illustrative profiles. Keep the attempt count at 5, maximum job budget at 600 seconds and score thresholds at 80 and 90 when trying these examples.

- **Initial solver.** `max_time_seconds` caps search in one initial attempt. At most `maximum_initial_solving_attempts` attempts run per pipeline run. Search is capped by the remaining deadline. A longer attempt takes time from later attempts, refinement and evaluation. The shared budget reserves no time for later stages.
- **Direct pipeline.** `execution.total_time_budget_seconds` supplies the cooperative deadline for a single direct Python invocation of the floor-plan service when the caller supplies no deadline. Synchronous Core operations can overrun a cooperative deadline.
- **Background job.** The job budget covers all runs and stages after execution begins, excluding queue time. It supplies the pipeline deadline for those runs. The worker supervisor can terminate an overdue job and return the best acceptable result already retained. An acceptable plan passes critical checks and scores at least 80. A score of 90 or higher ends the search early.
- **Concurrency.** `jobs.max_concurrent_jobs` controls simultaneous background jobs (default 1). Each active job has a separate process. A solver's internal search worker count is a separate concern.

The browser reads the default and maximum job budget from `GET /configuration`. Its Time limit field is initially seeded from the default when there is no existing value. An edited value or a restored workflow can supply a different limit, which the browser sends as `budget_seconds`. API clients that omit that field get the configured default. The client and API enforce the configured maximum and a hard ceiling of 600 seconds. The bundled Nginx proxy allows 900 seconds between upstream reads and disables SSE buffering. SSE emits keep-alive comments during inactivity.

## Apply changes

- **Docker CPU or memory.** Rerun `scripts/setup.py`, choose **Local Docker deployment → Modify configuration** and confirm **Apply these settings and start deployment?**. Compose recreates affected containers as needed. The manager's **Restart application** operation keeps their existing settings.
- **Server TOML in Docker.** From the repository root, run `scripts/manage.py` with Python and choose **Rebuild application → Rebuild backend only**. The Docker image packages the TOML with the server code.
- **Native server.** Restart the server process to reload its configuration. If you run from a packaged installation, update the installed configuration or reinstall with the edited TOML.

Backend stops and recreation can discard active jobs and temporary results. Plans saved in the browser remain available on the same origin.
