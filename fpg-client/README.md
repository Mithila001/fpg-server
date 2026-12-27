# FPG Client

React, TypeScript and Vite application for residential floor-plan planning. The workspace supports land editing, server-backed spatial preparation, and floor-plan generation configuration using direct dimensions or prepared land. Job submission and generation are not yet implemented.

## Development

From this directory, using Node.js 24 LTS recommended:

```sh
npm ci
npm run dev
```

Vite uses port 5173 with strict port selection. Spatial preparation calls the server at `http://localhost:8000` by default; set `VITE_API_BASE_URL` in a local environment file to use another origin (see [.env.example](.env.example)).

## Verification

```sh
npm run lint
npm run build
```

The [legacy frontend migration reference](docs/legacy-frontend-migration.md) records geometry and workflow decisions for future redevelopment. The [server HTTP API](../fpg-server/docs/API.md) is authoritative for future integration. Project units remain 10 per meter and 100 square units per square meter.

The sample geometry and visualization modules are in `src/visualization/`. Run `node --experimental-strip-types scripts/check-visualization.mjs` for the focused fixture and wall-opening check.

Land edits are session-only. Spatial preparation currently requires exactly one main-entry road; boundary edits clear its edge association and any prior result. Run `node --experimental-strip-types scripts/check-land.mjs` for the focused land geometry and state check.

Floor Plan mode displays the configured floor envelope; choose **Use prepared space** in spatial review to configure from a prepared parcel. Requests are validated locally but not submitted in this phase. The configuration API does not expose the separate mandatory-room list or attached-bathroom policy; the client uses published room-count limits and conservatively applies the server default bathroom rule, so server validation remains authoritative. Minimum-area estimates are advisory only.

Run `node --experimental-strip-types scripts/check-generation-config.mjs` for the focused generation configuration check.
