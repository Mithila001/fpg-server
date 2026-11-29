"""Verify profile, database initialization, and a real Uvicorn startup."""

import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path


def main():
    with tempfile.TemporaryDirectory(prefix="fpg-smoke-") as directory:
        database = Path(directory) / "jobs.sqlite3"
        env = {**os.environ, "FPG_DATABASE_PATH": str(database),
               "PYTHONPATH": os.pathsep.join(path for path in sys.path if path)}
        import app.main  # noqa: F401
        from app.config.profile import load_profile
        load_profile()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        process = subprocess.Popen(
            [getattr(sys, "_base_executable", sys.executable), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port), "--workers", "1"],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        try:
            deadline = time.monotonic() + 30
            for route in ("health", "ready"):
                while True:
                    if process.poll() is not None:
                        raise RuntimeError("Uvicorn exited before startup completed")
                    try:
                        with urllib.request.urlopen(f"http://127.0.0.1:{port}/{route}", timeout=1) as response:
                            assert response.status == 200
                        break
                    except (urllib.error.URLError, TimeoutError):
                        if time.monotonic() >= deadline:
                            raise RuntimeError(f"Timed out waiting for /{route}")
                        time.sleep(0.2)
            with closing(sqlite3.connect(database)) as connection:
                assert connection.execute("PRAGMA user_version").fetchone()[0] == 1
                tables = {r[0] for r in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                assert {"generation_jobs", "generation_events"} <= tables
            print("Profile, SQLite, /health, and /ready: OK")
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == "__main__":
    main()
