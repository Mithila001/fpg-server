# FPG Client

React, TypeScript, Vite, Tailwind CSS and Three.js workspace for residential floor-plan generation. Edit a parcel, prepare buildable space or enter direct dimensions, then configure rooms and inspect generated plans.

## Development

From this directory, using Node.js 24 LTS:

```sh
npm ci
npm run dev
```

Vite uses port 5173 with strict port selection. The client connects to `http://localhost:8000` by default. Set `VITE_API_BASE_URL` in a local environment file to use another origin. See [.env.example](.env.example), the [HTTP API](../fpg-server/docs/API.md) and [bundled Docker deployment](../README.md#option-a--local-docker-deployment).

Use `npm run lint` and `npm run build` for client checks. Focused geometry and presentation checks are in [scripts/](scripts/). See the [local fixture instructions](dev/fixtures/floor-plans/README.md) to open an exported plan without submitting a generation job.

## Workspace conventions

- Spatial preparation uses a convex land boundary. Select one entry-road edge and a road type. Selecting another edge replaces the attachment. Changing the boundary clears the attachment and prepared result.
- The client uses HTTP and EventSource. After an interruption it reconciles the current status and reconnects as needed. Session storage holds the active job ID and request context for reload recovery. Saved plans and their analytical data are stored separately in IndexedDB and can be exported.
- All geometry uses [project units](src/measurement/README.md) of 10 units per metre and 100 square units per square metre. Architectural Front = −Y, Back = +Y, Left = −X and Right = +X. The default 2D view places Front at the bottom. Three.js maps architectural +Y to −Z and preserves left and right.
- Land, the setup envelope and floor-plan geometry have separate state and scene groups in one persistent viewport. The 2D and 3D views share the floor, wall, opening and floor-aligned annotation geometry. Camera changes preserve the plan and its orientation. Reduced-motion preferences skip viewport animation.
- Overall dimensions show the finalized boundary's axis-aligned footprint extents. The Dimensions control also reveals supported room measurement labels. Room names have their own control. The detailed dimension-chain overlay is currently disabled.
- Walking routes and the traffic heatmap have independent controls. In 3D, conflicting routes can stack with marker bounds within 10 project units (1 m) above the floor. The traffic heatmap uses 16 horizontal slices with a fixed height of 5 project units (0.5 m). Ventilation can show aggregate metrics or available wind scenarios with directional streams. Animated markers communicate direction and relative presentation values. The analysis payload supplies the physical metrics.

The Midnight Cobalt interface and light/dark canvas palettes use CSS tokens in [src/index.css](src/index.css). Read visualization tokens through [colors.ts](src/visualization/colors.ts) when adding a Three.js presentation setting.
