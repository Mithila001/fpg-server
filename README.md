# FPG Server

FPG Server calculates buildable land and asynchronously generates residential floor plans with FPG Core. All coordinates and lengths use project units: 10 units equal one meter.

## Run

Use Python 3.11 and Git, then install the project and start a single Uvicorn process:

```sh
python -m pip install .
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
python -m scripts.smoke_startup
python -m scripts.verify_phase2 --export path/to/research-export.json
```

Add `--benchmark` to run one real floor-plan generation and record its elapsed
time, outcome, and best-plan result. The Phase 2 verifier also checks profile
parity, database transactions and recovery, cancellation, API validation,
buildable-space calculation, and SSE replay.

Alternatively run `docker compose up --build`. Compose stores the fresh SQLite database in a named volume and exposes port 8001 by default. `/health` checks process liveness; `/ready` checks startup, worker tasks, and SQLite. Do not run multiple Uvicorn processes against the same queue.

Set deployment variables from [.env.example](.env.example) in the environment or Compose. Algorithm settings are held separately in [the research profile](app/data/p02a_profile.json).

See [architecture](docs/ARCHITECTURE.md), [API](docs/API.md), [SSE](docs/SSE.md), and [configuration](docs/CONFIGURATION.md). Docker Compose configuration can be validated with `docker compose config`; image build and runtime checks require an available Docker daemon.
