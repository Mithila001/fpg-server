"""Install the FPG server and client dependencies on Windows or Ubuntu."""

import os
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]


def require_command(name):
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"'{name}' was not found. Install it and add it to PATH.")
    return path


def run(command, directory):
    print(f"\n[{directory.name}] {' '.join(map(str, command))}", flush=True)
    subprocess.run(command, cwd=directory, check=True)


def main():
    if sys.version_info < (3, 11):
        raise RuntimeError("Python 3.11 or newer is required.")

    server = ROOT / "fpg-server"
    client = ROOT / "fpg-client"
    require_command("git")
    require_command("node")
    npm = require_command("npm.cmd" if os.name == "nt" else "npm")

    venv = server / ".venv"
    python = venv / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.is_file():
        run([sys.executable, "-m", "venv", str(venv)], server)

    run([str(python), "-m", "pip", "install", "."], server)
    run([npm, "ci"], client)
    print("\nSetup complete. See the root README for the two startup commands.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"\nSetup failed: {exc}", file=sys.stderr)
        sys.exit(1)
