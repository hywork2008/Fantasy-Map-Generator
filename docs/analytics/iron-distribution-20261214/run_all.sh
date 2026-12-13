#!/bin/bash
# iron-distribution.md §5 J-1.6 step 3: allGoodsProbe.mts on the code at $1 (a repo root: the working tree, or a
# worktree of the commit before options R1 and R2), peace, no raids, normal weather.
# $1 = code root, $2 = raw dir (absolute), $3 = file prefix, $4 = market settings JSON, $5 = months, $6... = maps
# (seeds of docs/analytics/raw/ship-value-sv3/maps/world-<seed>.fmg in this repo).
set -u
code=$1; raw=$2; prefix=$3; settings=$4; months=$5; shift 5
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$code"
for seed in "$@"; do
  ( start=$(date +%s)
    PROBE_STAGE_GOODS=${PROBE_STAGE_GOODS:-} PROBE_MARKET_SETTINGS=$settings FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/allGoodsProbe.mts" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
