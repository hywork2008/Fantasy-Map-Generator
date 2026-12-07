#!/usr/bin/env bash
# Same map, two runs of 36 months: no Characters made (none) / the "All master opening characters" preset
# (`master-all`) made before time advances (master). Outputs go to docs/analytics/raw/ (not in Git).
set -euo pipefail
A=docs/analytics/master-characters-economy-20261208
D=docs/analytics/raw/master-characters-economy-20261208
mkdir -p "$D"
npm run sim -- --generate --seed 4242 --settings "$A/settings.json" --out "$D/base.fmg"
run() {
  local name=$1; shift
  npm run sim -- "$D/base.fmg" "$@" --months 36 --sample-every-months 1 \
    --samples "$D/$name-samples.ndjson" --money-flows "$D/$name-flows.ndjson" \
    --settlement-reports "$D/$name-settle.ndjson" --out "$D/$name-36.fmg" > "$D/$name.log" 2>&1
}
run none &
run master --commands "$A/master-all.json" --command-results "$D/master-all-results.ndjson" &
wait
npx tsx "$A/compare.mts" "$D" > "$A/compare.md"
