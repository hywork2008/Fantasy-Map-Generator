#!/usr/bin/env python3
"""Claude Code PreToolUse hook for Bash (.claude/settings.json): keeps heavy commands from running at the same time.

Refuses a command that puts work in the background or runs it in parallel, and one that may be heavy while as many heavy
processes run as the machine's memory allows, or memory is short. A machine with 32 GB or more runs several at once and
counts only this project's; a smaller one runs one and counts everybody's. See the rule on heavy processes in AGENTS.md.
Maps may also be measured two at a time through scripts/measureMaps.mjs. Any fault here lets the command through.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time

# Commands that can start a heavy process: any script may open browsers or generate cities.
MAY_BE_HEAVY = re.compile(r"(?:^|[\s;|&(/])(?:node|npm|npx|tsx|vitest|playwright|vite|tsc|biome)(?=\s|$)")
RUNNING = re.compile(
    r"node_modules/(?:\.bin/)?vitest|typescript/(?:bin|lib)/tsc|@typescript/\S*/tsc|playwright test"
    r"|ms-playwright/chromium|chrome-headless"
    # Map measurements: the runner that may pair them, and probes started by hand.
    r"|scripts/measureMaps\.mjs|docs/(?:analytics|run)/\S+\.m[jt]s"
)
# A shell only mentions the process it runs, which is listed itself.
SHELL = re.compile(r"\s*\d+ (?:\S*/)?-?(?:ba|z|da)?sh\s")
GIB = 1024**3
# A 32 GB machine reports a little less than 32 GiB.
LARGE_MACHINE_BYTES = 30 * GIB
LARGE_MACHINE_LIMIT = 4
LARGE_MACHINE_LEAST_FREE_BYTES = 12 * GIB
LEAST_FREE_MEMORY_PERCENT = 25
# A command let through is counted this long, until its processes show: calls sent together are checked together.
STARTING_SECONDS = 3
PROJECT = os.path.realpath(os.path.join(os.path.dirname(__file__), "../.."))


def deny(reason: str) -> None:
    decision = {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": f"{reason} See the rule on heavy processes in AGENTS.md; do not work around it.",
    }
    print(json.dumps({"hookSpecificOutput": decision}))
    sys.exit(0)


def output(*command: str) -> str:
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def shell_code(command: str) -> str:
    """The command without its here-documents and quoted text, where `&` starts nothing."""
    command = re.sub(r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n.*?\n\s*\2(?=\n|$)", r"\3", command, flags=re.S)
    if re.search(r"\b(?:ba|z|da)?sh\s+-\w*c\b|\beval\b", command):
        return command
    return re.sub(r"\\.|'[^']*'|\"(?:\\.|[^\"\\])*\"", "_", command, flags=re.S)


def memory() -> tuple[int, int]:
    """Total and available bytes; 0 for what the system does not tell."""
    try:
        with open("/proc/meminfo", encoding="ascii") as file:
            kib = {line.split(":")[0]: int(line.split()[1]) for line in file}
        return kib["MemTotal"] * 1024, kib["MemAvailable"] * 1024
    except (OSError, KeyError, ValueError):
        total = output("sysctl", "-n", "hw.memsize").strip()
        free = output("sysctl", "-n", "kern.memorystatus_level").strip()
        if not total.isdigit():
            return 0, 0
        return int(total), int(total) * int(free) // 100 if free.isdigit() else 0


def working_directory(pid: int) -> str:
    try:
        return os.readlink(f"/proc/{pid}/cwd")
    except OSError:
        if os.path.isdir("/proc/self"):
            return ""
    lines = output("lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn").splitlines()
    return next((line[1:] for line in lines if line.startswith("n")), "")


def heavy_processes(only_this_project: bool) -> list[str]:
    """The heavy processes, each with its children as one."""
    table = {}
    for line in output("ps", "-axo", "pid=,ppid=,command=").splitlines():
        pid, parent, command = line.split(None, 2) if len(line.split(None, 2)) == 3 else ("0", "0", "")
        table[int(pid)] = (int(parent), command)

    def ancestors(pid: int) -> list[int]:
        found = []
        while (pid := table.get(pid, (0, ""))[0]) > 1 and pid not in found:
            found.append(pid)
        return found

    def is_of_project(pid: int) -> bool:
        return any(f"{working_directory(p)}/".startswith(f"{PROJECT}/") for p in [pid, *ancestors(pid)])

    heavy = {pid for pid, (_, cmd) in table.items() if RUNNING.search(cmd) and not SHELL.match(f"{pid} {cmd}")}
    roots = [pid for pid in heavy if heavy.isdisjoint(ancestors(pid))]
    return [f"{pid} {table[pid][1]}"[:120] for pid in roots if not only_this_project or is_of_project(pid)]


def check_large_machine(available: int) -> None:
    import fcntl

    with open(os.path.join(tempfile.gettempdir(), f"fmg-heavy-{os.getuid()}"), "a+", encoding="ascii") as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        file.seek(0)
        now = time.time()
        starting = [started for started in file.read().split() if 0 <= now - float(started) < STARTING_SECONDS]
        running = heavy_processes(only_this_project=True)
        if len(running) + len(starting) >= LARGE_MACHINE_LIMIT:
            deny(
                f"{len(running)} heavy processes of this project run and {len(starting)} are starting; the limit is "
                f"{LARGE_MACHINE_LIMIT}. Wait for one to end, or stop one you started."
            )
        if 0 < available < LARGE_MACHINE_LEAST_FREE_BYTES:
            deny(f"Only {available / GIB:.1f} GiB of memory is free: wait, or find what uses it before starting more.")
        file.truncate(0)
        file.write(" ".join([*starting, str(now)]))


def check_small_machine(total: int, available: int) -> None:
    running = heavy_processes(only_this_project=False)
    if running:
        deny(f"A heavy process is already running ({running[0]}): wait for it to end, or stop it if you started it.")
    if total and available and available * 100 < total * LEAST_FREE_MEMORY_PERCENT:
        deny(f"Only {available * 100 // total}% of memory is free: find what uses it before starting more.")


def main() -> None:
    code = shell_code(json.load(sys.stdin).get("tool_input", {}).get("command", ""))
    # A lone `&`: not `&&`, `&>`, `>&`, `<&` or `|&`.
    if re.search(r"(?<![&<>|])&(?![&>])", code):
        deny("Do not start commands with `&`: give each its own Bash call, or a single server run_in_background.")
    if re.search(r"\bxargs\b[^|;\n]*\s(?:-P|--max-procs)|\bparallel\s", code):
        deny("Do not run commands in parallel inside one command: give each its own Bash call.")
    if MAY_BE_HEAVY.search(code):
        total, available = memory()
        if total >= LARGE_MACHINE_BYTES:
            check_large_machine(available)
        else:
            check_small_machine(total, available)


if __name__ == "__main__":
    main()
