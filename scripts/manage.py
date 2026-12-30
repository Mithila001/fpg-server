"""Interactively manage the local FPG Docker deployment."""

import sys

import deployment as deploy


def show_status(containers, port):
    running = [record for record in containers.values() if record.get("State") == "running"]
    backend = containers.get("backend", {})
    health = backend.get("Health") or "unavailable"
    if not containers:
        status = "Not yet deployed"
    elif any(record.get("Health") == "unhealthy" or record.get("State") == "dead"
             for record in containers.values()):
        status = "Unhealthy"
    elif len(running) == len(deploy.SERVICES) and health == "healthy":
        status = "Running"
    elif running or any(record.get("State") in ("restarting", "paused") for record in containers.values()):
        status = "Partially running"
    else:
        status = "Stopped"
    print(f"\nApplication status: {status}\nBackend readiness: {health.capitalize()}"
          f"\nURL: {deploy.application_url(port)}")
    for service in deploy.SERVICES:
        print(f"  {service}: {containers.get(service, {}).get('State', 'not created')}")


def allow_backend_stop(containers):
    if containers.get("backend", {}).get("State") not in ("running", "restarting", "paused"):
        return True
    print(deploy.JOB_WARNING)
    return deploy.confirm("Continue?")


def rebuild(containers):
    print("\n1. Rebuild entire application\n2. Rebuild frontend only\n"
          "3. Rebuild backend only\n0. Cancel\n")
    choice = deploy.select("Select an option: ", ("0", "1", "2", "3"))
    if choice == "0":
        return
    services = {"1": deploy.SERVICES, "2": ("frontend",), "3": ("backend",)}[choice]
    if "backend" in services and not allow_backend_stop(containers):
        return
    deploy.compose("build", *services)
    if choice == "1":
        deploy.start()
    else:
        # Leave the other service alone, even if it is stopped or missing.
        deploy.start("--no-deps", *services)


def logs():
    print("\n1. Combined logs\n2. Frontend logs\n3. Backend logs\n0. Cancel\n")
    choice = deploy.select("Select an option: ", ("0", "1", "2", "3"))
    if choice == "0":
        return
    services = {"1": (), "2": ("frontend",), "3": ("backend",)}[choice]
    follow = ("--follow",) if deploy.confirm("Follow new log output?") else ()
    try:
        deploy.compose("logs", "--tail", "100", *follow, *services)
    except KeyboardInterrupt:
        print("\nStopped viewing logs.")


def main():
    if sys.version_info < (3, 11):
        raise RuntimeError("Python 3.11 or newer is required.")
    deploy.check_memory_override()
    deploy.check_docker()
    print("FPG Application Manager")
    while True:
        containers = deploy.containers()
        current = deploy.settings()
        port = current["FPG_APP_PORT"]
        show_status(containers, port)
        print("\n1. Start application\n2. Stop application\n3. Restart application\n"
              "4. Rebuild application\n5. View application logs\n6. Check application status\n0. Exit\n")
        choice = deploy.select("Select an option: ", ("0", "1", "2", "3", "4", "5", "6"))
        if choice == "0":
            return
        try:
            memory = deploy.MEMORY_KEY
            if choice in ("1", "4") and not deploy.valid_setting(memory, current[memory]):
                raise RuntimeError(f"Invalid or ambiguous {memory} in .env. {deploy.MEMORY_HINT} "
                                   f"Run {deploy.PYTHON} scripts/setup.py and choose Modify configuration.")
            if choice == "1":
                missing = deploy.missing_images()
                if missing:
                    deploy.compose("build", *missing)
                deploy.start("--no-recreate")
            elif choice in ("2", "3"):
                if not containers:
                    print("No application containers exist yet.")
                elif allow_backend_stop(containers):
                    deploy.compose("stop" if choice == "2" else "restart")
            elif choice == "4":
                rebuild(containers)
            elif choice == "5":
                logs()
        except (OSError, ValueError, RuntimeError) as exc:
            print(f"\nOperation failed: {exc}\nCheck logs with: {deploy.LOG_COMMAND}", file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"\nManager failed: {exc}", file=sys.stderr)
        sys.exit(1)
    except (EOFError, KeyboardInterrupt):
        print("\nExiting application manager.")
