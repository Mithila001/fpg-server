<p align="center">
  <img src="docs/images/banner.svg" alt="FPG App — Residential Floor Plan Generation, powered by FPG Core" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-1.0.0--beta.1-blue" alt="Version 1.0.0-beta.1">
  <img src="https://img.shields.io/badge/FPG_Core-0.3.0-blue" alt="FPG Core 0.3.0">
  <img src="https://img.shields.io/badge/Python-3.11%2B-blue" alt="Python 3.11+">
  <img src="https://img.shields.io/badge/React-19-blue" alt="React 19">
  <img src="https://img.shields.io/badge/Three.js-Visualization-blue" alt="Three.js">
  <img src="https://img.shields.io/badge/Deployment-Docker-blue" alt="Docker">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green" alt="MIT license"></a>
</p>

## Overview

FPG App is a reference application developed to showcase the practical capabilities of [FPG Core](https://github.com/Mithila001/fpg-core), an independent computational package for automated residential floor-plan generation.

It brings together constraint-based spatial generation, geometric refinement and architectural evaluation in an interactive workspace, allowing users to explore residential layouts from initial land and room requirements through to evaluated 2D and 3D floor plans.

The project demonstrates how computational floor-plan generation can be integrated into a complete, usable application while keeping the underlying computational capabilities independent of application infrastructure. It is intended for personal, educational and non-commercial exploration.

> **Runtime considerations:** Floor-plan generation is CPU-intensive. Generation time and search success vary with layout complexity, available resources and the execution environment. Docker resource limits and server-side solver settings can be adjusted. See the [Performance and Configuration Guide](docs/PERFORMANCE.md).

## Application preview

<table>
<tr>
<td width="50%"><a href="docs/images/workspace-placeholder.svg"><img src="docs/images/workspace-placeholder.svg" alt="Land and spatial preparation screenshot slot" width="100%"></a><br><strong>Land and spatial preparation</strong></td>
<td width="50%"><a href="docs/images/generation-placeholder.svg"><img src="docs/images/generation-placeholder.svg" alt="Live generation screenshot slot" width="100%"></a><br><strong>Live floor-plan generation</strong></td>
</tr>
<tr>
<td><a href="docs/images/result-placeholder.svg"><img src="docs/images/result-placeholder.svg" alt="2D and 3D visualization screenshot slot" width="100%"></a><br><strong>2D and 3D floor-plan visualization</strong></td>
<td><a href="docs/images/evaluation-placeholder.svg"><img src="docs/images/evaluation-placeholder.svg" alt="Spatial and ventilation analysis screenshot slot" width="100%"></a><br><strong>Spatial and ventilation analysis</strong></td>
</tr>
</table>

## Capabilities

| Area | What the application provides |
| --- | --- |
| Spatial preparation | Edit convex land parcels, attach an entry road, calculate buildable and usable space, or start from direct floor dimensions. |
| Floor-plan generation | Configure room requirements and explore constraint-based layouts with live progress and provisional geometry. |
| Geometric processing | Refine initial room arrangements, post-process geometry and place doors, windows and cased openings. |
| Interactive visualization | Inspect a shared architectural model in 2D and 3D, including room measurements and openings. |
| Architectural evaluation | Inspect walking routes, traffic density, estimated natural ventilation and evaluation scores. |
| Plan exploration | Save generated plans and their analytical results locally in the browser for later inspection. |

## How it works

```text
Land boundary or direct dimensions
                |
       Spatial preparation
                |
     Initial constraint solving
                |
 Refinement and post-processing
                |
       Opening generation
                |
    Evaluation and selection
```

FPG Core handles the computational stages. The server coordinates generation attempts within a configurable time budget, retains eligible results and can stop early when the desired score is reached. A successful result is not guaranteed for every set of requirements.

## Project architecture

```text
 FPG Client       React / TypeScript / Three.js
      |
      | HTTP + Server-Sent Events
      v
 FPG Server       FastAPI / background generation jobs
      |
      | Python API
      v
 FPG Core         Independent computational package
```

| Component | Responsibility |
| --- | --- |
| [FPG Client](fpg-client/README.md) | Browser interaction, architectural visualization and analytical inspection. |
| [FPG Server](fpg-server/README.md) | HTTP contracts, configuration, job execution and live progress. |
| [FPG Core](https://github.com/Mithila001/fpg-core) | Spatial preparation, constraint solving, geometry processing, openings and evaluation. |

Core does not depend on the client or server.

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

## Performance and configuration

Docker setup saves confirmed settings in a local, gitignored `.env`. Use **Modify configuration** to edit them or **Restore default configuration** to reset them. For direct Compose use, copy [.env.example](.env.example) to `.env` and edit it. Shell settings take precedence.

| Setting | Default | Purpose |
| --- | --- | --- |
| `FPG_APP_PORT` | `8080` | Loopback port for the browser. |
| `FPG_CPU_LIMIT` | `2` | Backend CPU quota across cores. |
| `FPG_MEMORY_LIMIT` | `4g` | Backend memory cap. Interactive setup treats bare values as GiB. Use explicit Docker units such as `4g` or `512m` in `.env` and shell overrides. |
| `FPG_RESTART_POLICY` | `unless-stopped` | Restarts containers after failures or a Docker restart unless stopped explicitly. |

Apply CPU and memory changes through setup so Compose can recreate the backend with the new limits. **Restart application** keeps the container's existing configuration.

Server-side computational settings are available in [fpg-server/app/config/server.toml](fpg-server/app/config/server.toml). The default initial solver limit is 30 seconds per attempt, with a default background job budget of 150 seconds. Increasing both can help difficult searches, but does not guarantee feasibility. In observed local runs on a Ryzen 5 5600G with Windows Docker/WSL2 and a backend allocation of 2 CPUs and 4 GB RAM, moderately complex plans were generated within approximately one minute. This is a reference observation, not a benchmark or guaranteed runtime. Rebuild the backend image after editing the server TOML. See the [Performance and Configuration Guide](docs/PERFORMANCE.md) for tuning profiles and instructions.

## Technical documentation

- [Performance and Configuration Guide](docs/PERFORMANCE.md)
- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [HTTP API and live events](fpg-server/docs/API.md)
- [Direct Python services](fpg-server/docs/SERVICES.md)
- [Client development and viewport conventions](fpg-client/README.md)

## Scope and licensing

FPG App supports conceptual layouts for single-story homes. The results are for exploring layout ideas. Construction documentation, structural and building-services engineering, and regulatory approval require separate professional work.

Saved plans are stored in the browser's IndexedDB for the current origin. Changing the hostname or port opens a different storage origin. Active jobs and temporary results live in backend memory and are lost on restart.

The application is released under the [MIT License](LICENSE). The pinned [FPG Core 0.3.0 release](https://github.com/Mithila001/fpg-core/releases/tag/v0.3.0) is distributed under the [MIT license included in that version](https://github.com/Mithila001/fpg-core/blob/v0.3.0/LICENSE). Later Core versions may use different terms. Other dependencies carry their own licenses and notices.
