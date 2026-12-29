# FPG App — Floor Plan Generator

**A browser workspace and a backend foundation for residential floor-plan planning.**

![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue)
![React 19](https://img.shields.io/badge/React-19-blue)
[![License MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)
![Development status Alpha](https://img.shields.io/badge/Status-Alpha-orange)

FPG App is an early-stage project for residential floor-plan planning. The client supports land editing and spatial preparation, plus floor-plan generation from direct dimensions or prepared space. The FastAPI backend exposes spatial preparation and background generation jobs over HTTP.

The application is built for early-stage residential planning, rather than replacing architectural design or producing construction drawings.

## What it does

- Edit a land parcel, prepare its buildable space, configure requirements, and inspect generated floor plans.
- The HTTP backend provides spatial preparation, generation jobs, configuration discovery, health and readiness.

## How it works

The former computational pipeline was removed as part of the backend reset. The current service foundation uses FPG Core 0.3.0 for spatial preparation, requirements preprocessing, direct solving, refinement, post-processing, opening generation and architectural evaluation. These services are exposed over HTTP; the client integrates spatial preparation and generation jobs.

## Project structure

| Component | Responsibility |
| --- | --- |
| [FPG Client](fpg-client/README.md) | Browser land editing, spatial preparation and generation visualization. React, TypeScript, Vite, Tailwind CSS and Three.js. |
| [FPG Server](fpg-server/README.md) | FastAPI host with spatial preparation and background generation APIs backed by Core 0.3.0. |
| [FPG Core](https://github.com/Mithila001/fpg-core) | Independent Python package providing computational algorithms and domain contracts. |

The client and server are separate projects. The server exposes spatial and generation APIs over HTTP; the client integrates spatial preparation and generation jobs.

Clone the repository with Git, then choose one of the installation options below.

```sh
git clone -b v0-1-0 https://github.com/Mithila001/fpg-server.git
cd fpg-server
```

## Option A — Local Docker deployment

Use Docker to run FPG App without setting up the native development environment.

- **Windows:** Python 3.11 or newer and Docker Desktop with Linux containers enabled.
- **Ubuntu:** Python 3.11 or newer, Docker Engine, and the Docker Compose v2 plugin.

Install and start Docker before running setup. From the repository root, run the setup command for your operating system and select **2. Local Docker deployment**.

**Windows (PowerShell)**

```powershell
python scripts/setup.py
python scripts/manage.py
```

**Ubuntu**

```bash
python3 scripts/setup.py
python3 scripts/manage.py
```

Open the URL reported by setup, normally [http://127.0.0.1:8080](http://127.0.0.1:8080). Nginx serves the application and proxies API requests and live generation events through the same origin. The single-worker backend is reachable by the frontend over the Compose network.

### Manage the application

Run the management command shown above and select an operation.

| Operation | Behavior |
| --- | --- |
| Start application | Starts existing containers or creates missing ones. Builds an application image only if it is missing. |
| Stop application | Stops the containers gracefully and keeps them and their images available for the next start. |
| Restart application | Restarts the existing containers with their current images and configuration. |
| Rebuild application | Rebuilds both images or just the selected frontend or backend image using the Docker build cache. Compose recreates affected containers as needed. |
| View application logs | Shows the latest 100 lines for the frontend, backend, or both. You can follow new output and press Ctrl+C to return to the menu. |
| Check application status | Reports deployment and container states, backend health, and the configured URL. |

Restart when you need to cycle the running services. Rebuild when packaged source code, dependencies, or configuration changes. Stopping or recreating the backend can discard active jobs and temporary results.

For direct management, run these commands from the repository root. The Compose project is named `fpg-app`.

```sh
docker compose -p fpg-app up -d --build  # Initial deployment or explicit full rebuild
docker compose -p fpg-app up -d --no-build --pull never  # Start or apply deployment settings
docker compose -p fpg-app stop
docker compose -p fpg-app restart
docker compose -p fpg-app ps --all
docker compose -p fpg-app logs --tail 100 backend
```

To rebuild just the frontend, run `docker compose -p fpg-app build frontend` followed by `docker compose -p fpg-app up -d --no-deps --no-build --pull never frontend`. Substitute `backend` in both commands to rebuild only the backend.

### Deployment settings

Setup saves confirmed settings in the gitignored `.env` at the repository root. Rerun Docker setup and choose **Modify configuration** to use the current values as prompt defaults, or **Restore default configuration** to reset them. For direct Compose use, start with the defaults or copy [.env.example](.env.example) to `.env` and edit it. Shell environment variables take precedence over file values.

| Variable | Default | Accepted values and effect |
| --- | --- | --- |
| `FPG_APP_PORT` | `8080` | Port from 1 through 65535 that is available on `127.0.0.1`. |
| `FPG_CPU_LIMIT` | `2` | Positive decimal CPU count. The backend can use up to this amount of CPU time across cores. |
| `FPG_MEMORY_LIMIT` | `4g` | Positive Docker memory size, such as `512m` or `4g`. Caps the backend container's memory. |
| `FPG_RESTART_POLICY` | `unless-stopped` | `no`, `always`, `unless-stopped`, or `on-failure` with an optional retry limit such as `on-failure:3`. Applies to both containers. |

With `unless-stopped`, Docker restarts the containers after an unexpected exit and resumes them when Docker starts again unless you stopped them explicitly. Restart policies require the Docker daemon to be available.

Deployment setting changes can recreate affected containers without rebuilding images. Apply them through Docker setup without selecting a rebuild, or use the direct `up` command with `--no-build` above. Server computational settings live separately in `fpg-server/app/config/server.toml`. Rebuild the backend image to package TOML changes.

### Download and cache behavior

The first build normally downloads base images and application dependencies. Later starts and restarts normally need no downloads. Explicit rebuilds reuse available Docker layers and npm and pip download caches. Rebuilding only the changed service saves work. New dependencies, missing images, or invalidated caches can require downloads. Clearing Docker caches can increase the data needed for the next build.

### Troubleshooting

| Symptom | What to check |
| --- | --- |
| Docker is missing or unreachable | Check that Docker and the Compose plugin are installed. On Windows, open Docker Desktop and check that it is using Linux containers. On Ubuntu, check that Docker Engine is running. |
| Docker daemon permission denied on Ubuntu | Confirm that the account running setup has access to the active Docker socket. If you lack access, ask the system administrator to configure it. |
| Application port is occupied | Rerun setup and select a different port. An unrelated process can keep using its current port. |
| Containers fail to start or the backend stays unhealthy | Check status and view the combined or backend logs in the manager. From the repository root, run `docker compose -p fpg-app logs --tail 100 backend` for backend startup details. |
| The application is unreachable | Open the exact URL from setup on the Docker host. Check that both services are running, then open `/api/ready` at that same origin to check the proxied backend. Use frontend logs to investigate proxy errors. |
| A dependency download fails | Check access to the registry or download host shown in the build output. Retry the setup or the affected service build after connectivity is restored. |

### Deployment limitations

- The application targets local PCs and listens on loopback. Authentication, HTTPS, and public network exposure are outside this deployment.
- Generation jobs and temporary server-side results are held in memory and are lost when the backend restarts.
- Saved floor plans live in browser IndexedDB. Changing the hostname or port changes the browser storage origin, so plans saved at the previous URL may no longer appear. For example, `localhost:8080` and `127.0.0.1:8080` are different origins.
- The project owner manually verified deployment and management on Windows. Ubuntu is supported by the setup workflow and has no recorded runtime verification.

## Option B — Native development

### Prerequisites

- Python 3.11 or newer, with virtual environment support
- Node.js 24 LTS recommended, with npm

No separate database service or Docker installation is required for local development. On Ubuntu, install `python3-venv` if virtual environment creation is unavailable.

To install the development dependencies interactively, run `python scripts/setup.py` on Windows or `python3 scripts/setup.py` on Ubuntu and select **1. Local development**. Then continue with step 2 below. Step 1 and the `npm ci` command in step 3 cover manual dependency installation.

### 1. Set up the server

Create a Python virtual environment and install the server package from `fpg-server/`.

**Windows (PowerShell)**

```powershell
cd fpg-server
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install .
```

**Ubuntu**

```bash
cd fpg-server
python3 -m venv .venv
./.venv/bin/python -m pip install .
```

An internet connection is required to download the dependencies. The server does not create or use a database.

### 2. Start the server

Run from `fpg-server/` in the first terminal.

**Windows (PowerShell)**

```powershell
cd fpg-server
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

**Ubuntu**

```bash
cd fpg-server
./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

### 3. Start the client

If you installed dependencies manually, run `npm ci` from `fpg-client/`. Start the Vite development server in a second terminal.

**Windows (PowerShell)**

```powershell
cd fpg-client
npm.cmd run dev
```

**Ubuntu**

```bash
cd fpg-client
npm run dev
```

| Service | URL |
| --- | --- |
| Application | [http://localhost:5173](http://localhost:5173) |
| Interactive API documentation | [http://localhost:8000/docs](http://localhost:8000/docs) |
| Server readiness | [http://localhost:8000/ready](http://localhost:8000/ready) |

Open the client workspace in your browser to edit land and request spatial preparation. Generation runs in background jobs with live progress.

## Configuration and documentation

The server needs no database. Its local CORS defaults allow the client development server on port 5173. The server owns spatial and execution defaults in TOML and uses FPG Core's public computational defaults.

- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [Current server HTTP API](fpg-server/docs/API.md)
- [Client development and verification](fpg-client/README.md)
- [Server development and Docker setup](fpg-server/README.md)

## License

Released under the [MIT License](LICENSE).
