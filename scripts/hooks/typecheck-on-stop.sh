#!/bin/bash
# Claude Code Stop hook (.claude/settings.json): keeps a turn open while the uncommitted TypeScript has type errors.
# Exit code 2 blocks the stop and hands stderr to Claude. Turns that leave no TypeScript change are not checked.
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
git status --porcelain --untracked-files=all -- src tsconfig.json | grep -qE '\.tsx?"?$|tsconfig\.json$' || exit 0
output=$(npm run --silent typecheck 2>&1) && exit 0
{
  echo "npm run typecheck failed. Fix these type errors before finishing:"
  printf '%s\n' "$output" | head -40
} >&2
exit 2
