# FPG Client

React, TypeScript and Vite application for residential floor-plan planning. The workspace supports land editing, server-backed spatial preparation, and floor-plan generation configuration using direct dimensions or prepared land. Generation jobs stream provisional geometry and display the selected result after completion.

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

## Architectural coordinates

Domain coordinates use Front = −Y, Back = +Y, Left = −X and Right = +X. The default 2D viewport places Front at the bottom and Back at the top while preserving left/right orientation. Three.js mapping and camera up/orientation must preserve these meanings across 2D and 3D views; do not mirror or arbitrarily rotate domain geometry to correct a visualization. Land-specific orientation transforms remain governed by the spatial preparation contract. Project units remain 10 units per metre.

The sample geometry and visualization modules are in `src/visualization/`. Run `node --experimental-strip-types scripts/check-visualization.mjs` for the focused fixture and wall-opening check.

Land edits are session-only. Spatial preparation currently requires exactly one main-entry road; boundary edits clear its edge association and any prior result. Run `node --experimental-strip-types scripts/check-land.mjs` for the focused land geometry and state check.

Floor Plan mode displays the configured floor envelope; choose **Use prepared space** in spatial review to configure from a prepared parcel. Generation requests are validated and submitted to the backend; the selected result is fetched after successful completion. The configuration API does not expose the separate mandatory-room list or attached-bathroom policy; the client uses published room-count limits and conservatively applies the server default bathroom rule, so server validation remains authoritative. Minimum-area estimates are advisory only.

Run `node --experimental-strip-types scripts/check-generation-config.mjs` for the focused generation configuration check.

Generation uses native EventSource with server status reconciliation after connection interruptions. The active job ID and submitted context are kept in session storage for reload recovery; the server stores jobs in memory, so expired jobs or server restarts cannot be recovered. Analytical result payloads are retained for later use and are not visualized.

Run `node --experimental-strip-types scripts/check-generation-events.mjs` for the focused event and result checks. The simulated lifecycle check can be bundled with the installed esbuild dependency and executed without a backend or browser.

## Colour system

Application colours are defined once as foundation and semantic CSS custom properties in `src/index.css`. Use semantic roles such as `--surface-panel`, `--text-primary`, `--action-primary`, and `--state-error` in UI styles. The permanent Midnight Cobalt theme uses dark slate structural surfaces, panels and controls around a light architectural canvas. Cobalt owns primary interaction, selection and focus; Tangerine is a restrained highlight and provisional-geometry accent. Dark-compatible status tokens stay independent of the brand accents.

Three.js colours use the separate `--viz-*` token group in the same file, including the light canvas, grid, envelope and architectural linework palette. The optional dark canvas uses targeted `--viz-dark-*` overrides and falls back to the shared light token where a visualization color is intentionally unchanged. Read them through `src/visualization/colors.ts` so rendering code does not maintain duplicate hex values. Add new colours only when they serve a distinct UI semantic or visualization role. The canvas appearance is stored with workspace settings for the current browser session and updates the existing viewport in place.
