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

The workspace persists parcel inputs, requirements, job state and the event timeline in browser local storage. Generation uses native EventSource, resumes from the last processed sequence, and reconciles the job snapshot through REST after a disconnect. The latest eligible best plan is displayed as it becomes available. Server retention still determines how long a job can be recovered.

The authoritative integration references are the [server HTTP API](../fpg-server/docs/API.md), [SSE contract](../fpg-server/docs/SSE.md) and runtime OpenAPI schema. With the server running, regenerate the checked-in TypeScript component contracts with `npm run generate:contracts`; pass a schema URL or local JSON file after `--` to select another source. Runtime validators remain responsible for untrusted responses. Keep API mapping inside the client service layer rather than coupling the client to server internals.

The generation canvas displays sampled real candidate positions and successful intermediate solver stages as provisional previews, while the best-result panel remains tied to validated results. Preview motion respects reduced-motion preferences. All workspace geometry is reflected vertically for display only (front toward the bottom in solver views); vertex input, requests and stored coordinates remain in the original coordinate system.
