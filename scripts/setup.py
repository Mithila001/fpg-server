"""Set up FPG for local development or Docker deployment."""

import os
import shutil
import subprocess
import sys


import deployment as deploy


ROOT = deploy.ROOT


def require_command(name):
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"'{name}' was not found. Install it and add it to PATH.")
    return path


def run(command, directory):
    print(f"\n[{directory.name}] {' '.join(map(str, command))}", flush=True)
    subprocess.run(command, cwd=directory, check=True)


def setup_development():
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


def ask_setting(key, default, label, frontend):
    while True:
        if key == "FPG_RESTART_POLICY":
            enabled = default != "no"
            hint = "Y/n" if enabled else "y/N"
            answer = input(f"{label} [{hint}]: ").strip().lower()
            value = {"y": default if enabled else "unless-stopped", "n": "no"}.get(answer, answer or default)
        else:
            value = input(f"{label} [{default}]: ").strip() or default
        if key == deploy.MEMORY_KEY:
            normalized = deploy.normalize_memory(value, interactive=True)
            if normalized is not None:
                return normalized
            print("Invalid memory limit. Enter GB, for example 4 or 2.5, or specify a Docker unit. "
                  + deploy.MEMORY_HINT)
            continue
        if not deploy.valid_setting(key, value):
            print(f"Invalid value for {label.lower()}.")
            continue
        if key == "FPG_APP_PORT":
            try:
                deploy.check_port(int(value), frontend)
            except RuntimeError as exc:
                print(exc)
                continue
        return value


def setup_docker():
    memory = deploy.MEMORY_KEY
    deploy.check_memory_override()
    deploy.check_docker()
    default = deploy.defaults()
    existing = deploy.ENV_FILE.exists()
    action = "2"
    if existing:
        print("\nExisting deployment configuration detected.\n"
              "\n1. Reuse existing configuration\n2. Modify configuration\n"
              "3. Restore default configuration\n0. Cancel\n")
        action = deploy.select("Select an option: ", ("0", "1", "2", "3"))
        if action == "0":
            return

    current = deploy.settings()
    overrides = {key: current[key] for key in default if key in os.environ}
    if memory not in overrides and not deploy.valid_setting(memory, current[memory]):
        print(f"The {memory} value in .env is invalid or has no unit. {deploy.MEMORY_HINT}")
        if action == "1":
            print("Modify configuration to confirm a valid memory limit.")
            action = "2"
        current[memory] = default[memory]
    containers = deploy.containers()
    frontend = containers.get("frontend", {})
    changes = {}
    labels = {
        "FPG_APP_PORT": "Application port",
        "FPG_CPU_LIMIT": "Backend CPU limit",
        memory: "Backend memory limit (GB by default)",
        "FPG_RESTART_POLICY": "Automatic restart",
    }
    if action == "2":
        if memory not in overrides:
            print("Docker memory units are binary. 1g = 1 GiB and 1m = 1 MiB.")
        for key, label in labels.items():
            if key in overrides:
                print(f"{label} is set by {key} ({overrides[key]}).")
                if not existing:
                    changes[key] = default[key]
            else:
                changes[key] = ask_setting(key, current[key], label, frontend)
    elif action == "3":
        changes = default

    effective = current | changes | overrides
    for key, value in effective.items():
        if not deploy.valid_setting(key, value):
            raise RuntimeError(f"Invalid {key} value. Check the shell environment and .env.")
    port = int(effective["FPG_APP_PORT"])
    deploy.check_port(port, frontend)

    build = deploy.missing_images()
    if len(build) < len(deploy.SERVICES) and deploy.confirm("Rebuild existing application images?"):
        build = deploy.SERVICES
    print(f"\nApplication: {deploy.application_url(port)}")
    for key, value in effective.items():
        suffix = " (shell override)" if key in overrides else ""
        if key == memory:
            value = deploy.normalize_memory(value)
        print(f"  {key}={value}{suffix}")
    print("Images to build: " + (", ".join(build) if build else "none"))
    if containers.get("backend", {}).get("State") in ("running", "restarting"):
        print(deploy.JOB_WARNING)
    if not deploy.confirm("Apply these settings and start deployment?"):
        return

    deploy.write_settings(changes)
    if build:
        deploy.compose("build", *build)
    deploy.start()
    deploy.check_http(port)
    print(f"\nApplication successfully deployed.\n\nApplication: {deploy.application_url(port)}"
          f"\n\nManage the application:\n  {deploy.PYTHON} scripts/manage.py")


def main():
    if sys.version_info < (3, 11):
        raise RuntimeError("Python 3.11 or newer is required.")
    system = "Windows" if deploy.WINDOWS else "Ubuntu"
    print(f"FPG Application Setup\n\nOperating system: {system}\n"
          "\n1. Local development\n2. Local Docker deployment\n0. Exit\n")
    mode = deploy.select("Select an option: ", ("0", "1", "2"))
    if mode == "1":
        setup_development()
    elif mode == "2":
        try:
            setup_docker()
        except (OSError, ValueError, RuntimeError) as exc:
            raise RuntimeError(f"{exc}\nFrom the repository root, check logs with: {deploy.LOG_COMMAND}") from exc


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"\nSetup failed: {exc}", file=sys.stderr)
        sys.exit(1)
    except (EOFError, KeyboardInterrupt):
        print("\nSetup cancelled.")
