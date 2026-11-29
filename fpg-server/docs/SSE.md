# Event replay

Subscribe to `/api/v1/floor-plan-jobs/{job_id}/events`. Every `job_event` carries a version 1 JSON envelope and its contiguous committed `sequence` as the SSE ID. OpenAPI publishes the 16 event variants as a discriminated union. The result in `best_plan.updated` is the same typed object used by terminal snapshots and REST.

Reconnect with `Last-Event-ID` or `?after=`. The header takes precedence, and the default is 0. Cursors must be nonnegative integers no greater than the last committed sequence; malformed or ahead cursors are rejected before streaming. Replay reads bounded batches of committed rows and then follows the same history live. De-duplicate by `(job_id, sequence)` and retain the last processed ID. Comments are heartbeats; proxies should honor `X-Accel-Buffering: no`. The stream closes after `job.finished`; a terminal job already fully replayed returns 204. Disconnecting releases its retention reservation and does not cancel generation.

## Spatial previews

The optional `candidate.preview` event supplies a sampled trial number, `phase` (`search` or `accepted`) and actual room hint points (room ID, nullable room type, x, y). Search previews are sampled at most every 200 ms; the selected candidate is emitted again before solver attempts, including fallback selection. These are positions, not probability or score-density estimates.

`attempt.preview` supplies candidate and attempt numbers, a stage (`initial`, `refinement`, `post_processing`, `openings`), optional refinement round, and the completed stage geometry. No geometry is emitted for an unsuccessful stage. Each preview payload is limited to 64 KiB before envelope serialization; malformed or oversized previews are omitted. Previews are replayable ordered events, but never update `best_plan` or the terminal outcome. The existing search and time budgets bound production. Clients should present only the latest preview, label it as provisional, and replace it with the committed eligible result when the job ends. Coordinates are unchanged project units; presentation orientation belongs to the client.
