# FPG Server

FastAPI backend for FPG App. It exposes spatial preparation, configuration discovery and background generation with live Server-Sent Events. FPG Core 0.3.0 provides the computational stages. Direct Python callers can use the spatial and floor-plan services independently of HTTP.

## Run locally

From this directory, use Python 3.11 or newer. Create a virtual environment with `python -m venv .venv` and activate it with `.\.venv\Scripts\Activate.ps1` on Windows PowerShell or `source .venv/bin/activate` on Ubuntu. Then run:

```sh
python -m pip install .
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

Open `http://127.0.0.1:8000/docs` for interactive API documentation. Health and readiness are available at `/health` and `/ready`. The backend validates configuration on startup and runs jobs in memory. It needs no database or separate worker service.

## Configuration and deployment

- `FPG_CORS_ORIGINS` accepts a comma-separated list of browser origins. The defaults allow the Vite client on port 5173 for both `localhost` and `127.0.0.1`.
- [app/config/server.toml](app/config/server.toml) owns spatial, computational override and job settings. See the [Performance and Configuration Guide](../docs/PERFORMANCE.md) for budgets and how to apply changes.
- Run `docker compose up --build` from this directory for the standalone API container. It publishes container port 8000 on `FPG_HOST_PORT` (default 8001) using Docker's default host binding. The [bundled deployment](../README.md#option-a--local-docker-deployment) instead publishes the loopback frontend on port 8080 by default and proxies API requests internally.

See the [HTTP API](docs/API.md), [architecture](docs/ARCHITECTURE.md) and [direct Python services](docs/SERVICES.md) for contracts and verification entry points.
