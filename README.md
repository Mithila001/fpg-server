# FPG App — Floor Plan Generator

**A web application for constraint-based residential floor-plan generation.**

![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue)
![React 19](https://img.shields.io/badge/React-19-blue)
[![License MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)
![Development status Alpha](https://img.shields.io/badge/Status-Alpha-orange)

FPG App is a web application that generates residential floor-plan concepts from a land boundary, road placement and room requirements. It combines spatial search and constraint solving to explore possible layouts and return the best eligible plan found within a configurable search budget.

The application is built for early-stage residential planning, rather than replacing architectural design or producing construction drawings.

## Preview

**Site and room requirements**

![Screenshot placeholder — site and room requirements](docs/images/workspace-placeholder.svg)

**Generated floor plan**

![Screenshot placeholder — generated floor plan](docs/images/result-placeholder.svg)

<!-- Replace the two local SVG placeholders with actual screenshots and update the image paths above. -->

## What it does

- Draw and edit convex land parcels, attach roads and calculate buildable and usable space.
- Configure room requirements and layout preferences.
- Generate floor plans with live spatial previews, progress and scoring updates.
- View the best eligible result, including rooms, doors, windows and dimensions.

## How it works

1. **Prepare the site:** calculate setbacks, usable space and room specifications from the supplied requirements.
2. **Explore candidates:** use Optuna to search for promising room positions and evaluate spatial and circulation constraints.
3. **Solve and refine:** attempt selected candidates with OR-Tools CP-SAT, refine the resulting geometry and place openings.
4. **Evaluate:** score the completed plan and retain it only if it passes critical checks and improves on the current best result. Continue exploring within the configured limits, stopping early when the target score is reached.

The search may return the best available eligible plan rather than an ideal one. If no plan passes the critical checks, no successful result is returned.

## Project structure

| Component | Responsibility |
| --- | --- |
| [FPG Client](fpg-client/README.md) | Browser workspace, land editing, generation visualization and floor-plan display. React, TypeScript, Vite, Tailwind CSS and Konva. |
| [FPG Server](fpg-server/README.md) | FastAPI endpoints, asynchronous generation jobs, SQLite persistence and live Server-Sent Events (SSE). |
| [FPG Core](https://github.com/Mithila001/fpg-core) | Independent Python package containing the geometric algorithms, candidate search, constraint solving, openings and scoring. |

The client communicates with the server through HTTP and SSE. The server runs generation using FPG Core in separate worker processes. Core does not depend on the web application.

## Quick start

### Prerequisites

- Git
- Python 3.11 or newer, with virtual environment support
- Node.js 24 LTS recommended, with npm

No separate database service or Docker installation is required for local development. On Ubuntu, install `python3-venv` if virtual environment creation is unavailable.

Clone the repository:

```sh
git clone -b architecture-update https://github.com/Mithila001/fpg-server.git
cd fpg-server
```

### 1. Set up the application

The setup script creates a Python virtual environment inside `fpg-server/`, installs the backend and its pinned FPG Core dependency, and installs the frontend dependencies using the npm lockfile. It works on Windows and Ubuntu and can be rerun when dependencies change.

**Windows (PowerShell)**

```powershell
python scripts/setup.py
```

**Ubuntu**

```bash
python3 scripts/setup.py
```

An internet connection is required to download the dependencies. Existing configuration and database files are not overwritten.

### 2. Start the server

Run from the repository root in the first terminal.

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

Open a second terminal at the repository root.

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

Open the application in your browser and start a new floor-plan design.

## Configuration and documentation

The default configuration works for local development. SQLite is created on first startup. The server must run as a single Uvicorn process; generation worker concurrency is configured separately.

- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [HTTP API](fpg-server/docs/API.md) and [SSE contract](fpg-server/docs/SSE.md)
- [Server configuration and generation profile](fpg-server/docs/CONFIGURATION.md)
- [Client development and verification](fpg-client/README.md)
- [Server development and Docker setup](fpg-server/README.md)

## Current limitations

This is an alpha project focused on single-story residential layouts and convex land parcels. Results depend on the supplied requirements and search limits. The included setbacks and dimensional rules are research settings, not verified local building regulations.

Generated floor plans are conceptual. They are not certified designs, construction drawings or substitutes for professional architectural and engineering review.

## License

Released under the [MIT License](LICENSE).
