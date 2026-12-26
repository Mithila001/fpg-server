# FPG App — Floor Plan Generator

**A browser workspace and a backend foundation for residential floor-plan planning.**

![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue)
![React 19](https://img.shields.io/badge/React-19-blue)
[![License MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)
![Development status Alpha](https://img.shields.io/badge/Status-Alpha-orange)

FPG App is an early-stage project for residential floor-plan planning. The client workspace remains available. The FastAPI surface currently provides health and readiness only; server-owned spatial preparation and floor-plan solving/refinement are available as direct Python services while later generation stages and HTTP integration remain pending.

The application is built for early-stage residential planning, rather than replacing architectural design or producing construction drawings.

## Preview

**Site requirements**

![Design workspace with site placement and room requirements](docs/images/img-1.png)

**Generated floor plan**

![Generated floor plan with room dimensions](docs/images/img-2.png)

## What it does

- Explore the browser workspace for land and room planning.
- The HTTP backend provides health and readiness endpoints. The server also has independently callable Python services for spatial preparation and initial floor-plan solving/refinement.

## How it works

The former computational pipeline was removed as part of the backend reset. The current service foundation uses FPG Core 0.3.0 for spatial preparation, requirements preprocessing, direct solving and refinement. Post-processing, openings, evaluation and HTTP integration are later phases.

## Project structure

| Component | Responsibility |
| --- | --- |
| [FPG Client](fpg-client/README.md) | Browser workspace, land editing, generation visualization and floor-plan display. React, TypeScript, Vite, Tailwind CSS and Konva. |
| [FPG Server](fpg-server/README.md) | Minimal FastAPI host with health and readiness endpoints. Core 0.3.0 computation is not yet connected. |
| [FPG Core](https://github.com/Mithila001/fpg-core) | Independent Python package; its 0.3.0 integration with the server is a later development phase. |

The client and server are separate projects. The server currently exposes health and readiness over HTTP; generation and related APIs are intentionally unavailable during the Core 0.3.0 integration transition.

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

Open the client workspace in your browser. The client workflow is not yet connected to the in-process server services.

## Configuration and documentation

The server needs no database. Its local CORS defaults allow the client development server on port 5173. The service foundation owns spatial and execution defaults in TOML and uses FPG Core's public computational defaults; complete architectural generation remains under development.

- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [Current server HTTP API](fpg-server/docs/API.md)
- [Client development and verification](fpg-client/README.md)
- [Server development and Docker setup](fpg-server/README.md)

## Current limitations

The server currently exposes only health, readiness and generated API documentation. Its direct Python services cover spatial preparation and solving/refinement; the client is not yet connected, and the remaining generation stages are pending.

## License

Released under the [MIT License](LICENSE).
