# FPG App — Floor Plan Generator

**An interactive workspace for generating and evaluating residential floor plans.**

![Version 1.0.0-beta.1](https://img.shields.io/badge/Version-1.0.0--beta.1-blue)
![FPG Core 0.3.0](https://img.shields.io/badge/FPG_Core-0.3.0-blue)
![Status Beta](https://img.shields.io/badge/Status-Beta-orange)
[![App license MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

FPG App showcases the practical capabilities of [FPG Core](https://github.com/Mithila001/fpg-core), a reusable package for automated residential floor-plan generation. This reference application connects spatial preparation, constraint-based generation, geometric refinement and architectural evaluation through a FastAPI backend and an interactive React and Three.js workspace. It is designed for personal, educational and non-commercial exploration.

Floor-plan generation is a CPU-intensive process. Generation time and search success may vary depending on problem complexity, available computational resources and the execution environment. Both Docker resource limits and server-side solver settings are configurable. See the [Performance and Configuration Guide](docs/PERFORMANCE.md) for recommended adjustments.

## Workspace

1. **Define the site or enter dimensions.** Edit a convex parcel, select an entry-road edge and calculate buildable and usable space, or start with direct floor dimensions.
2. **Configure and generate.** Set room and size requirements. FPG Core preprocesses them, solves the initial constraints, refines and post-processes geometry, places openings and evaluates each completed plan. The FastAPI backend runs generation in background jobs and streams progress and provisional geometry over Server-Sent Events.
3. **Inspect and save.** Review the best eligible plan found within the time limit. Switch between 2D and 3D, inspect dimensions, walking routes, traffic density and estimated natural ventilation, and save results in the browser.

The [client](fpg-client/README.md) handles interaction and visualization, the [server](fpg-server/README.md) provides HTTP APIs and live generation events, and FPG Core supplies the independent computational algorithms.

## Getting started

Use Git to clone the repository and enter its root directory.

```sh
git clone -b v0-1-0 https://github.com/Mithila001/fpg-server.git
cd fpg-server
```

### Option A — Local Docker deployment

- **Windows:** Python 3.11 or newer and Docker Desktop configured for Linux containers. The project owner verified the deployment and management workflow on Windows.
- **Ubuntu:** Python 3.11 or newer, Docker Engine and Docker Compose v2. The setup workflow supports Ubuntu and has no recorded runtime verification there.

Start Docker, run setup and select **Local Docker deployment**. Confirm the resource settings and let setup build and start the containers. The first build needs internet access to download images and dependencies. Run the manager when you want to start, stop, rebuild or inspect the application.

**Windows (PowerShell)**

```powershell
python scripts/setup.py
python scripts/manage.py
```

**Ubuntu**

```sh
python3 scripts/setup.py
python3 scripts/manage.py
```

Open the URL printed by setup, normally `http://127.0.0.1:8080`. Nginx serves the client and proxies HTTP requests and live events to the backend under `/api` on the same origin. The bundled deployment binds to loopback for local use; authentication, HTTPS and public hosting are outside this deployment's scope.

### Option B — Native development

Use Python 3.11 or newer with virtual environment support and npm (Node.js 24 LTS recommended). On Ubuntu, install `python3-venv` if virtual environment creation is unavailable. You can select **Local development** in the setup script to install dependencies. Follow the [server startup](fpg-server/README.md#run-locally) and [client startup](fpg-client/README.md#development) instructions from their respective directories. Vite serves the workspace at `http://localhost:5173` and the backend listens on port 8000. The app requires no database.

## Configuration and documentation

Docker setup saves confirmed settings in a local, gitignored `.env`. Use **Modify configuration** to edit them or **Restore default configuration** to reset them. For direct Compose use, copy [.env.example](.env.example) to `.env` and edit it. Shell settings take precedence.

| Setting | Default | Purpose |
| --- | --- | --- |
| `FPG_APP_PORT` | `8080` | Loopback port for the browser. |
| `FPG_CPU_LIMIT` | `2` | Backend CPU quota across cores. |
| `FPG_MEMORY_LIMIT` | `4g` | Backend memory cap. Interactive setup treats bare values as GiB. Use explicit Docker units such as `4g` or `512m` in `.env` and shell overrides. |
| `FPG_RESTART_POLICY` | `unless-stopped` | Restarts containers after failures or a Docker restart unless stopped explicitly. |

Apply CPU and memory changes through setup so Compose can recreate the backend with the new limits. **Restart application** keeps the container's existing configuration.

- [Performance and Configuration Guide](docs/PERFORMANCE.md)
- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [HTTP API and live events](fpg-server/docs/API.md)
- [Direct Python services](fpg-server/docs/SERVICES.md)
- [Client development and viewport conventions](fpg-client/README.md)

## Scope and licensing

FPG App supports conceptual layouts for single-story homes. The results are for exploring layout ideas. Construction documentation, structural and building-services engineering, and regulatory approval require separate professional work.

Saved plans are stored in the browser's IndexedDB for the current origin. Changing the hostname or port opens a different storage origin. Active jobs and temporary results live in backend memory and are lost on restart.

The application is released under the [MIT License](LICENSE). The pinned [FPG Core 0.3.0 release](https://github.com/Mithila001/fpg-core/releases/tag/v0.3.0) is distributed under the [MIT license included in that version](https://github.com/Mithila001/fpg-core/blob/v0.3.0/LICENSE). Later Core versions may use different terms. Other dependencies carry their own licenses and notices.
