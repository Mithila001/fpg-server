# FPG Client

React 19, TypeScript, Tailwind CSS and Konva client for drawing residential land parcels, configuring rooms and displaying floor plans.

## Development

Run from this directory using a supported Node.js version (Node.js 24 LTS recommended):

```sh
npm ci
npm run dev
```

Set `VITE_API_BASE_URL` to the server origin in a local environment file, using [.env.example](.env.example) as a template. It defaults to `http://localhost:8000`; the client appends `/api/v1`. Vite uses port 5173.

## Verification

```sh
npm test
npm run lint
npm run build
```

The workspace persists parcel inputs, requirements, job state and the event timeline in browser local storage, and uses native EventSource for generation updates.

The imported API adapters still target the previous server contract. The authoritative integration references are the [server HTTP API](../fpg-server/docs/API.md), [SSE contract](../fpg-server/docs/SSE.md) and its runtime OpenAPI schema at `/openapi.json`. Keep API mapping inside the client service layer rather than coupling the client to server internals.
