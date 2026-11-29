# FPG App

FPG App is the web application for automated single-story residential floor-plan generation. It combines two independently runnable projects in one repository.

| Project | Responsibility |
| --- | --- |
| [FPG Server](fpg-server/README.md) | FastAPI, buildable-space calculation, generation jobs, SQLite and SSE |
| [FPG Client](fpg-client/README.md) | React, TypeScript, Konva and the floor-plan workspace |

The client communicates with the server exclusively through HTTP APIs and Server-Sent Events (SSE). Neither project imports the other project's implementation or accesses its private files or database. [FPG Core](https://github.com/Mithila001/fpg-core) remains a separate Python package used by the server.

## Development

Set up and start each project in its own terminal using its linked README. The local server runs on port 8000; the client runs on port 5173. Install the server from its own `pyproject.toml`, which pins the Core Git revision, and the client with `npm ci`.

## Integration contract

- [HTTP API](fpg-server/docs/API.md)
- [Server-Sent Events](fpg-server/docs/SSE.md)
- [Server architecture](fpg-server/docs/ARCHITECTURE.md)
- [Configuration](fpg-server/docs/CONFIGURATION.md)

The imported client still needs to be aligned with the modernized server's API and SSE schemas. Running both projects independently does not establish end-to-end compatibility.

All architectural geometry uses project units: 10 units per meter and 100 square units per square meter. Generated plans support early planning and are not construction drawings.
