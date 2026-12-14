#!/bin/bash
# iron-distribution.md §5 J-1.10 option F-town: townToolsProbe.mts on the working tree, peace, no raids, normal weather.
# $1 = raw dir (absolute), $2 = file prefix, $3 = market settings JSON, $4 = months, $5... = map seeds
# (docs/analytics/raw/ship-value-sv3/maps/world-<seed>.fmg).
set -u
raw=$1; prefix=$2; settings=$3; months=$4; shift 4
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( start=$(date +%s)
    PROBE_MARKET_SETTINGS=$settings FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/townToolsProbe.mts" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
