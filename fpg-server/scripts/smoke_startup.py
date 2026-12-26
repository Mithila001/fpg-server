"""Start Uvicorn and check the minimal health and readiness endpoints."""

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request


def main() -> None:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    env = {
        **os.environ,
        "FPG_CORS_ORIGINS": "http://localhost:5173,http://127.0.0.1:5173",
    }
    env["PYTHONPATH"] = os.pathsep.join(
        path for path in sys.path if path
    )
    process = subprocess.Popen(
        [
            getattr(sys, "_base_executable", sys.executable),
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--workers",
            "1",
        ],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        deadline = time.monotonic() + 15
        for route in ("health", "ready"):
            while True:
                if process.poll() is not None:
                    raise RuntimeError("Uvicorn exited before startup completed")
                try:
                    with urllib.request.urlopen(
                        f"http://127.0.0.1:{port}/{route}", timeout=1
                    ) as response:
                        if response.status != 200:
                            raise RuntimeError(f"/{route} returned {response.status}")
                    break
                except (urllib.error.URLError, TimeoutError):
                    if time.monotonic() >= deadline:
                        raise RuntimeError(f"Timed out waiting for /{route}")
                    time.sleep(0.1)
        print("FastAPI startup, /health, and /ready: OK")
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


if __name__ == "__main__":
    main()
