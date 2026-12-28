#!/usr/bin/env python3
"""Claude Code PreToolUse hook for Bash (.claude/settings.json): keeps heavy commands from running at the same time.

Refuses a command that puts work in the background or runs it in parallel, and one that may be heavy while a heavy
process runs or memory is short. Maps are measured two at a time only through scripts/measureMaps.mjs. See the rule on heavy processes in AGENTS.md. Any fault here lets the command through.
"""
import json
import re
import subprocess
import sys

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
LEAST_FREE_MEMORY_PERCENT = 25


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


command = json.load(sys.stdin).get("tool_input", {}).get("command", "")
code = shell_code(command)
# A lone `&`: not `&&`, `&>`, `>&`, `<&` or `|&`.
if re.search(r"(?<![&<>|])&(?![&>])", code):
    deny("Do not start commands with `&`: run them one after another, or a single server with run_in_background.")
if re.search(r"\bxargs\b[^|;\n]*\s(?:-P|--max-procs)|\bparallel\s", code):
    deny("Do not run commands in parallel: run them one after another.")
if MAY_BE_HEAVY.search(code):
    processes = output("ps", "-axo", "pid=,command=").splitlines()
    running = [line.strip()[:120] for line in processes if RUNNING.search(line) and not SHELL.match(line)]
    if running:
        deny(f"A heavy process is already running ({running[0]}): wait for it to end, or stop it if you started it.")
    free = output("sysctl", "-n", "kern.memorystatus_level").strip()
    if free.isdigit() and int(free) < LEAST_FREE_MEMORY_PERCENT:
        deny(f"Only {free}% of memory is free: find what uses it before starting more.")
