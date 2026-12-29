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

## Local Docker deployment

From the repository root on Windows or Ubuntu with Docker Compose available, run:

```sh
docker compose up -d --build
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). Nginx serves the application, API and live generation events through this address. To override the published port, backend resource limits or restart policy, copy [.env.example](.env.example) to `.env` and edit the values.

## Quick start

### Prerequisites

- Git
- Python 3.11 or newer, with virtual environment support
- Node.js 24 LTS recommended, with npm

No separate database service or Docker installation is required for local development. On Ubuntu, install `python3-venv` if virtual environment creation is unavailable.

Clone the repository:

```sh
git clone -b v0-1-0 https://github.com/Mithila001/fpg-server.git
cd fpg-server
```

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

Install the client dependencies with `npm ci` from `fpg-client/`, then start its development server in a second terminal.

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

## Current limitations

Generation jobs and results are stored in memory on one server instance and are lost on restart. Active jobs may expire or be lost after a server restart.

## License

Released under the [MIT License](LICENSE).
