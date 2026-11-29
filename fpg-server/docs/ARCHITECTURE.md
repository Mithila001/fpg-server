# Architecture

Floor plans use the Core coordinate convention: front is -Y, back is +Y,
left is -X, and right is +X. Ten project units equal one meter. API room types
use the exact canonical `fpg_core.domain.RoomType` values.

One Uvicorn process owns the FastAPI application, the FIFO waiting queue, and all SQLite writes. Each running job receives a private pipe and a spawned Core process. Its monotonic deadline begins before preprocessing. The worker reports observations; the parent commits each event with its corresponding job snapshot. At cancellation it signals the worker at stage boundaries and terminates it after the grace period. A completed terminal commit wins over later cancellation; an accepted cancellation wins over later worker messages. Shutdown joins children. Startup marks abandoned jobs as interrupted failures.

The worker prepares the request once and uses one incremental Optuna search. For each trial it runs circulation using prepared relations, validates the cleaned candidate's solving specification, and scores against the original prepared specification. Expected candidate rejections are recorded as unusable zeroes; unexpected trial errors are failed. Candidates deduplicate on the cleaned candidate and solving specification. Each distinct candidate at score 70 is attempted; when search is exhausted, the highest-scoring unattempted candidate is tried once, with trial order breaking ties.

Each attempt performs initial solve, one Refinement A round, post-processing using the last successful solver profile, openings, and official scoring. There is no Refinement B or geometry mutation after openings. Only critical-passing results can become best; strictly higher scores replace the saved result, and 85 stops the job. Outcomes and stop reasons remain separate; failed and cancelled jobs retain their last committed eligible result.

SQLite uses WAL, foreign keys, busy timeout, indexed retention, and `user_version` 1. Events have contiguous per-job sequences and are replayed from committed rows. Active replays reserve terminal jobs against expiration. The queue and parent IPC processing must stay in one Uvicorn process; worker count is configurable independently.
