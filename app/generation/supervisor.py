"""Run Core in a spawned process; only the parent writes persistent state."""

import asyncio
import multiprocessing
from time import monotonic

from app.generation.flow import compute


def _run(connection, request, configuration, deadline, cancelled):
    compute(connection, request, configuration["generation_runtime"],
            configuration["effective_flow_configuration"], deadline, cancelled)


async def run_worker(request, configuration, cancellation, on_message, grace_seconds=2.0):
    context = multiprocessing.get_context("spawn")
    parent, child = context.Pipe(duplex=False)
    cancelled = context.Event()
    deadline = monotonic() + configuration["generation_runtime"]["time_limit_seconds"]
    process = context.Process(target=_run, args=(child, request, configuration, deadline, cancelled))
    reason = None
    cancellation_deadline = None
    pending = None
    terminal_seen = False
    normal_exit = False

    async def dispatch(message):
        nonlocal terminal_seen
        if message["at"] <= deadline:
            await on_message(message)
            if message["kind"] in ("finished", "failure"):
                terminal_seen = True

    try:
        process.start()
        child.close()
        while True:
            if cancellation.is_set() and cancellation_deadline is None:
                cancelled.set()
                reason = "user_cancellation"
                cancellation_deadline = monotonic() + grace_seconds
            if pending is None and parent.poll():
                pending = asyncio.create_task(asyncio.to_thread(parent.recv))
            if pending is not None:
                done, _ = await asyncio.wait({pending}, timeout=0.05)
                if done:
                    try:
                        message = pending.result()
                    except (EOFError, OSError):
                        pending = None
                        reason = reason or "worker_lost"
                        break
                    pending = None
                    await dispatch(message)
                    if terminal_seen:
                        break
            else:
                await asyncio.sleep(0.05)
            if cancellation_deadline is not None and monotonic() >= cancellation_deadline:
                break
            if cancellation_deadline is None and monotonic() >= deadline:
                reason = "overall_time_limit_reached"
                break
            if not process.is_alive() and pending is None and not parent.poll():
                reason = reason or "worker_lost"
                break
        normal_exit = True
    finally:
        child.close()
        if process.is_alive():
            process.terminate()
        if process.pid is not None:
            await asyncio.to_thread(process.join, grace_seconds)
            if process.is_alive():
                process.kill()
                await asyncio.to_thread(process.join)
        try:
            if normal_exit:
                if pending is not None:
                    try:
                        message = await pending
                    except (EOFError, OSError):
                        pass
                    else:
                        await dispatch(message)
                while not terminal_seen and parent.poll():
                    try:
                        message = await asyncio.to_thread(parent.recv)
                    except (EOFError, OSError):
                        break
                    await dispatch(message)
        finally:
            parent.close()
    if terminal_seen and reason in ("overall_time_limit_reached", "worker_lost"):
        reason = None
    return reason
