# HTTP API

The transitional server exposes only:

- `GET /health` returns `{"status":"ok"}` when the process responds.
- `GET /ready` returns `{"status":"ready"}` when the application is available.
- `GET /docs` serves FastAPI's interactive API documentation.
- `GET /redoc` serves ReDoc API documentation.
- `GET /openapi.json` serves the generated OpenAPI document.

Request validation errors use `{ "code": "invalid_request", "message": "The request is invalid." }`. HTTP errors use the same shape; unexpected server errors return a generic message without exposing internal details.

No floor-plan generation or buildable-space computation HTTP endpoints are currently available. Those capabilities can be called directly through the server's Python service modules.
