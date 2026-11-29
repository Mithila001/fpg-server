# Service layer

API request/response shapes and validation stay within the service modules. Application models are exported from `src/types`; the UI receives application-level data rather than raw transport payloads.

- Metadata and buildable-space services use JSON HTTP requests.
- Floor-plan generation manages job submission, status, cancellation and native EventSource subscriptions.
- Measurement conversion at the API boundary is separate from UI display conversion.

The [server HTTP API](../../../fpg-server/docs/API.md) and [SSE contract](../../../fpg-server/docs/SSE.md) are authoritative. Regenerate `openapi.generated.ts` from the active server schema with `npm run generate:contracts`; response validation remains in the adapters.
