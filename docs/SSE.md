# Event replay

Subscribe to `/api/v1/floor-plan-jobs/{job_id}/events`. Every `job_event` carries a version 1 JSON envelope and its contiguous committed `sequence` as the SSE ID. OpenAPI publishes the 14 event variants as a discriminated union. The result in `best_plan.updated` is the same typed object used by terminal snapshots and REST.

Reconnect with `Last-Event-ID` or `?after=`. The header takes precedence, and the default is 0. Cursors must be nonnegative integers no greater than the last committed sequence; malformed or ahead cursors are rejected before streaming. Replay reads bounded batches of committed rows and then follows the same history live. De-duplicate by `(job_id, sequence)` and retain the last processed ID. Comments are heartbeats; proxies should honor `X-Accel-Buffering: no`. The stream closes after `job.finished`; a terminal job already fully replayed returns 204. Disconnecting releases its retention reservation and does not cancel generation.
