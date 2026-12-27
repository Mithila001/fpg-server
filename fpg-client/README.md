# FPG Client

React, TypeScript and Vite application for residential floor-plan planning. The workspace displays a static sample plan in a persistent Three.js viewport with 2D and 3D views. Editing, generation and server integration are not yet implemented.

## Development

From this directory, using Node.js 24 LTS recommended:

```sh
npm ci
npm run dev
```

Vite uses port 5173 with strict port selection.

## Verification

```sh
npm run lint
npm run build
```

The [legacy frontend migration reference](docs/legacy-frontend-migration.md) records geometry and workflow decisions for future redevelopment. The [server HTTP API](../fpg-server/docs/API.md) is authoritative for future integration. Project units remain 10 per meter and 100 square units per square meter.

The sample geometry and visualization modules are in `src/visualization/`. Run `node --experimental-strip-types scripts/check-visualization.mjs` for the focused fixture and wall-opening check.
