# Generation investigation

Temporary, removable workspace. Keep experiment-specific files and outputs here; do not modify production settings or source during trials.

From the backend fpg-server directory, with its existing virtual environment active:

    python -m experiments.generation.run --validate-only
    python -m experiments.generation.run

The first command validates the fixture and server configuration without solving. The second executes one real synchronous production generation job (default fixture budget 150 seconds). No HTTP server, frontend, spatial preparation or SSE is needed.

Use --request path/to/request.json to select another client-shaped request. Keep trial requests in this directory. Copy requirements.json before changing a scenario. Units: 10 units per metre, 100 square units per square metre. Omitted requested_size means Automatic.

Each trial creates a unique ignored results directory containing input.json, configuration.json, events.jsonl, and result.json (or error.txt on an exception). Events include elapsed wall time and geometry when supplied; result contains retained runs, stage records, effective configurations, solver attempts, preprocessing and selected result. summary.json provides a compact overview. Non-finite numbers are represented by strings; unsupported objects are explicitly marked with type and repr rather than silently dropped.

The runner uses GenerationRequest, generation_request and generate_job unchanged. It retains all runs for diagnostics. It bypasses worker-process isolation, hard deadline enforcement, queueing and SSE; synchronous stages may exceed the cooperative budget. Seeds are randomized without reuse within a job and recorded, not overridden. Results are not a deterministic replay or an HTTP integration test.

Start with one baseline run. Read summary.json first, then inspect relevant events and run details. Record findings in NOTES.md. Do not change solver constraints, budgets, production code or the runner during a trial without agreement.
