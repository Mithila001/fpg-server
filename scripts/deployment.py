"""Shared Docker Compose operations for the local FPG deployment."""

from decimal import Decimal
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
from tempfile import NamedTemporaryFile
import time
from urllib.request import build_opener, ProxyHandler


ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env"
EXAMPLE = ROOT / ".env.example"
PROJECT = "fpg-app"
SERVICES = ("backend", "frontend")
WINDOWS = os.name == "nt"
PYTHON = "python" if WINDOWS else "python3"
LOG_COMMAND = "docker compose -p fpg-app logs --tail 100"
JOB_WARNING = "Stopping or recreating the backend may lose active generation jobs and in-memory results."
MEMORY_KEY = "FPG_MEMORY_LIMIT"
MEMORY_HINT = "Use an explicit Docker size such as 4g or 512m (minimum 6 MiB)."


def docker(*args, capture=False):
    command = ["docker", *args]
    if not capture:
        print(f"\n{' '.join(command)}", flush=True)
    try:
        result = subprocess.run(
            command, cwd=ROOT, text=True, encoding="utf-8", errors="replace",
            capture_output=capture, timeout=20 if capture else None,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Docker timed out while running {args[0]}.") from exc
    if result.returncode:
        detail = (result.stderr or result.stdout or "").strip()
        raise RuntimeError(detail or f"Docker exited with status {result.returncode}.")
    return result.stdout


def compose(*args, capture=False, env_file=None):
    if env_file is None:
        env_file = ENV_FILE if ENV_FILE.exists() else EXAMPLE
    return docker(
        "compose", "-p", PROJECT, "-f", "docker-compose.yml",
        "--env-file", env_file.name, *args, capture=capture,
    )


def check_docker():
    installation = "Docker Desktop" if WINDOWS else "Docker Engine"
    if not shutil.which("docker"):
        raise RuntimeError(f"Docker CLI is missing. Install {installation} and add docker to PATH.")
    try:
        version = docker("compose", "version", "--short", capture=True).strip()
    except RuntimeError as exc:
        raise RuntimeError(f"Docker Compose v2 is unavailable. Check {installation}'s Compose installation.") from exc
    match = re.match(r"v?(\d+)\.", version)
    if not match or int(match[1]) < 2:
        raise RuntimeError(f"Docker Compose v2 or newer is required (found {version}).")
    try:
        engine = docker("info", "--format", "{{.OSType}}", capture=True).strip()
    except RuntimeError as exc:
        detail = str(exc)
        if any(word in detail.lower() for word in ("permission denied", "access is denied", "access denied", "privilege")):
            advice = ("Check your Docker Desktop access." if WINDOWS
                      else "Check your account's access to the Docker socket.")
            raise RuntimeError(f"Docker daemon access was denied. {advice}") from exc
        advice = "Open Docker Desktop" if WINDOWS else "Check that Docker Engine is running"
        raise RuntimeError(f"Cannot reach the Docker daemon. {advice} and check the active Docker context.") from exc
    if engine != "linux":
        advice = "Switch Docker Desktop to Linux containers." if WINDOWS else "Select a Linux Docker Engine context."
        raise RuntimeError(f"FPG requires Linux containers. {advice}")


def defaults():
    lines = EXAMPLE.read_text(encoding="utf-8").splitlines()
    return dict(line.strip().split("=", 1) for line in lines if line.strip() and not line.lstrip().startswith("#"))


def settings():
    values = defaults()
    output = compose("config", "--environment", capture=True)
    resolved = dict(line.split("=", 1) for line in output.splitlines() if "=" in line)
    return {key: resolved.get(key) or default for key, default in values.items()}


def normalize_memory(value, *, interactive=False):
    amount_pattern = r"([0-9]*\.?[0-9]+)"
    unit_pattern = r"(b|[kmgtp](?:i?b)?)"
    units = rf"(?:\s*{unit_pattern})?" if interactive else rf" ?{unit_pattern}"
    match = re.fullmatch(amount_pattern + units, value, re.IGNORECASE | re.ASCII)
    if not match:
        return None
    amount, suffix = match.groups()
    unit = (suffix or "g")[0].lower()
    # Docker parses binary sizes as float64 before converting to signed bytes.
    size = float(amount) * 1024 ** "bkmgtp".index(unit)
    if 6 * 1024**2 <= size < 2**63:
        return f"{amount}{unit}"
    return None


def valid_setting(key, value):
    if key == "FPG_APP_PORT":
        return bool(re.fullmatch(r"[0-9]{1,5}", value)) and 1 <= int(value) <= 65535
    if key == "FPG_CPU_LIMIT":
        return bool(re.fullmatch(r"[0-9]*\.?[0-9]+", value)) and Decimal(value) > 0
    if key == MEMORY_KEY:
        return normalize_memory(value) is not None
    return bool(re.fullmatch(r"no|always|unless-stopped|on-failure(?::[0-9]+)?", value))


def check_memory_override():
    if MEMORY_KEY in os.environ and not valid_setting(MEMORY_KEY, os.environ[MEMORY_KEY]):
        raise RuntimeError(f"Correct or unset the {MEMORY_KEY} shell override. {MEMORY_HINT}")


def write_settings(changes):
    if not changes:
        return
    original = ENV_FILE.read_bytes().decode("utf-8") if ENV_FILE.exists() else ""
    marker = "# FPG setup settings"
    # Compose uses the last assignment, so existing dotenv entries can remain verbatim.
    prefix, separator, block = original.rpartition(f"{marker}\n")
    assignments = block.splitlines()
    keys = defaults()
    if separator and assignments and all(
        (parts := line.partition("="))[0] in keys and parts[1]
        for line in assignments
    ):
        original = prefix
        changes = dict(line.split("=", 1) for line in assignments) | changes
    ending = "\n" if original and not original.endswith("\n") else ""
    content = original + ending + marker + "\n"
    content += "".join(f"{key}={value}\n" for key, value in changes.items())
    with NamedTemporaryFile(dir=ROOT, delete=False) as temporary:
        path = Path(temporary.name)
    try:
        path.write_bytes(content.encode("utf-8"))
        path.replace(ENV_FILE)
    finally:
        path.unlink(missing_ok=True)


def containers():
    # The fixed project name identifies existing containers independently of unapplied dotenv settings.
    output = compose("ps", "--all", "--format", "json", capture=True, env_file=EXAMPLE).strip()
    if output.startswith("["):
        records = json.loads(output)
    else:
        records = [json.loads(line) for line in output.splitlines()]
    return {record["Service"]: record for record in records if record["Service"] in SERVICES}


def missing_images():
    images = set(docker("image", "ls", "--format", "{{.Repository}}:{{.Tag}}", capture=True).splitlines())
    return [service for service in SERVICES if f"{PROJECT}-{service}:latest" not in images]


def check_port(port, frontend):
    if frontend.get("State") == "running" and any(
        binding.get("URL") == "127.0.0.1" and binding.get("PublishedPort") == port
        and binding.get("TargetPort") == 80 and binding.get("Protocol") == "tcp"
        for binding in frontend.get("Publishers") or []
    ):
        return
    try:
        with socket.socket() as probe:
            if WINDOWS:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", port))
    except OSError as exc:
        raise RuntimeError(f"Port {port} is unavailable on 127.0.0.1. Choose another application port.") from exc


def start(*options):
    compose("up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "120", *options)


def application_url(port):
    return f"http://127.0.0.1:{port}"


def check_http(port):
    url = application_url(port)
    opener = build_opener(ProxyHandler({}))
    deadline = time.monotonic() + 20
    for path in ("/", "/api/ready"):
        problem = "HTTP check timed out"
        while time.monotonic() < deadline:
            try:
                with opener.open(url + path, timeout=2) as response:
                    if response.status != 200:
                        raise ValueError(f"HTTP {response.status}")
                    if path == "/api/ready" and json.load(response) != {"status": "ready"}:
                        raise ValueError("Unexpected backend readiness response")
                break
            except (OSError, ValueError) as exc:
                problem = str(exc)
                time.sleep(0.5)
        else:
            raise RuntimeError(f"{url}{path} is unavailable ({problem}).")


def select(prompt, choices):
    while (choice := input(prompt).strip().lower()) not in choices:
        print("Select one of the listed options.")
    return choice


def confirm(prompt):
    return select(f"{prompt} [y/N] ", ("", "y", "n")) == "y"
