# FPG Client

React, TypeScript and Vite application for residential floor-plan planning. The workspace supports land editing, server-backed spatial preparation, and floor-plan generation configuration using direct dimensions or prepared land. Generation jobs stream provisional geometry and display the selected result after completion.

## Development

For the full application served by Nginx with the backend on the same origin, see the [application Docker deployment guide](../README.md#option-a--local-docker-deployment).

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

## Viewport and architectural presentation

The workspace owns one `PlanViewport`, WebGL renderer and scene across Land and Floor Plan. Land editing, the setup envelope and the architectural result have separate scene groups and domain state. The final result hides the setup envelope; provisional geometry can retain it for context.

The floor plan has one set of floor, wall, opening and foundation geometry for both presentation modes. A 120 mm visual foundation follows the room footprints and supports retained walls. Mode, wall height, projection, labels, overall dimensions, grid and appearance are viewport or presentation settings; changing them does not modify the result or rebuild its architecture. The wall and opening-detail groups adapt to the presentation, while direction-neutral plan symbols fade during mode changes. Overall dimensions remain floor-aligned and visible in both modes when enabled. Completed orthogonal footprints have a visual concrete apron generated from room and retained-wall footprints; it does not change authoritative plan dimensions or validate setbacks. A 525 ms transition orbits the 3D camera and blends the existing 2D and 3D views; reduced-motion preferences switch immediately. Both cameras remain above the floor; architectural +Y maps to Three.js ?Z, and the transition orbits without changing domain geometry.

Exterior drawing dimensions and the result summary both report the axis-aligned extents of the finalized `floor_plan.boundary`. They describe the architectural footprint and are not necessarily finished external wall-face measurements. Irregular orthogonal footprints add concise exterior dimension chains; diagonal edges are omitted from detailed measurements. Room boundaries are treated as nominal room extents: no clear-face wall thickness is subtracted. With Dimensions enabled, suitable larger rooms show principal internal spans automatically, while small rooms retain compact width × length or area text. Selecting a room reveals additional contained internal spans. Each room owns a floor-aligned name and dimension texture shared by both modes. Labels use depth testing so walls can occlude them in 3D; their position and orientation are shared by both camera views. The room-label control is independent of the overall-dimensions control. Replaced scene groups, their materials, geometries and textures are disposed when the result changes. Run `node scripts/check-plan-presentation.mjs` from the client directory for the focused shared-geometry and presentation check.

Land edits are session-only. Spatial preparation currently requires exactly one main-entry road; boundary edits clear its edge association and any prior result. Run `node --experimental-strip-types scripts/check-land.mjs` for the focused land geometry and state check.

Floor Plan mode displays the configured floor envelope; choose **Use prepared space** in spatial review to configure from a prepared parcel. Generation requests are validated and submitted to the backend; the selected result is fetched after successful completion. The configuration API does not expose the separate mandatory-room list or attached-bathroom policy; the client uses published room-count limits and conservatively applies the server default bathroom rule, so server validation remains authoritative. Minimum-area estimates are advisory only.

Run `node --experimental-strip-types scripts/check-generation-config.mjs` for the focused generation configuration check.

Generation uses native EventSource with server status reconciliation after connection interruptions. The active job ID and submitted context are kept in session storage for reload recovery; the server stores jobs in memory, so expired jobs or server restarts cannot be recovered. Final result panels show the movement efficiency evaluation and expose route and heatmap visibility settings when their data is available. Walking routes and heatmaps use the authoritative traffic payload in both canvas modes. Routes support hover highlighting and wall occlusion. The heatmap smooths relative-density cells inside room footprints, respects wall and door passages, and estimates per-route endpoint suppression while retaining overlapping contributions. The same masked field renders as one floor-aligned plane in 2D and as 16 fixed horizontal slices in 3D. The volume expands to a fixed maximum of 5 project units (0.5 m) during the viewport transition, with soft vertical falloff. Route and heatmap visibility are independent, and analytical payloads remain part of saved and exported results.

Run `node --experimental-strip-types scripts/check-generation-events.mjs` for the focused event and result checks. The simulated lifecycle check can be bundled with the installed esbuild dependency and executed without a backend or browser.

Walking-route geometry, wall and door clearance, corner smoothing and shared-lane checks are covered by `node --experimental-strip-types scripts/check-walking-routes.mjs`.

Walking routes normalize only short, low-deviation turn clusters that remain walkable. During the viewport's existing 2D/3D transition, their horizontal lanes move toward the normalized centerlines and conflicting routes separate vertically; route ribbons remain flat and their marker bounds stay within 10 project units above the floor. Unsafe intermediate path morphs crossfade between validated route geometries. Focused checks for turn normalization and elevation assignment are in `scripts/check-walking-route-normalization.mjs` and `scripts/check-walking-route-presentation.mjs`.

Walking routes use a deterministic eight-color light/dark categorical palette. One flat circular marker per route travels between its trimmed endpoints and reverses continuously; reduced motion keeps the marker static. Run `node --experimental-strip-types scripts/check-walking-route-marker.mjs` for focused movement and marker-geometry checks.

Check heatmap density normalization, slice geometry and resource reuse with `node --experimental-strip-types scripts/check-traffic-heatmap.mjs`.

Check presentation-only traffic endpoint trimming and retained overlapping contributions with `node --experimental-strip-types scripts/check-traffic-heatmap-density.mjs`.

## Colour system

Application colours are defined once as foundation and semantic CSS custom properties in `src/index.css`. Use semantic roles such as `--surface-panel`, `--text-primary`, `--action-primary`, and `--state-error` in UI styles. The permanent Midnight Cobalt theme uses dark slate structural surfaces, panels and controls around a light architectural canvas. Cobalt owns primary interaction, selection and focus; Tangerine is a restrained highlight and provisional-geometry accent. Dark-compatible status tokens stay independent of the brand accents.

Three.js colours use the separate `--viz-*` token group in the same file, including the light canvas, grid, envelope and architectural linework palette. The optional dark canvas uses targeted `--viz-dark-*` overrides and falls back to the shared light token where a visualization color is intentionally unchanged. Read them through `src/visualization/colors.ts` so rendering code does not maintain duplicate hex values. Add new colours only when they serve a distinct UI semantic or visualization role. The canvas appearance is stored with workspace settings for the current browser session and updates the existing viewport in place.

## Development floor-plan fixtures

Export a saved plan using its download icon in the navbar's Saved floor plans dialog. Save the JSON unchanged under `fpg-client/dev/fixtures/floor-plans/`, for example as `standard-house.json`. Open `/workspace?fixture=standard-house` on the Vite development server. The existing saved-result renderer validates and displays the fixture without submitting a generation job. Normal configuration discovery may still contact the backend. Fixtures are local, gitignored and outside the production public directory; the URL loader is disabled in production. Do not export private plans without authorization.

The ventilation field uses persistent horizontal slices that expand with the architectural wall height and viewport transition. Opening-associated room metrics blend near passages, and adjacent sections of the same analytical hallway blend across their shared connection. The display represents aggregate metrics rather than simulated airflow; presentation height does not change analytical volumes or ACH. Run `node scripts/check-ventilation.mjs` for focused field and presentation checks.

Ventilation defaults to the aggregate view. The evaluation panel also offers available wind scenarios, directional connection streams, an external wind indicator, and room inspection. Stream direction comes from the analytical source and target nodes; animation speed and marker density are visual encodings, not measured air velocity. Reduced motion freezes the directional presentation, and aggregate mode does not animate it. Run `node scripts/check-ventilation.mjs`, `node scripts/check-ventilation-airflow.mjs`, and `node scripts/check-ventilation-wind.mjs` for focused mapping and presentation checks.
