#!/bin/bash
# iron-supply.md §26.13 on the four maps: stockProbe.mts, peace, no raids (set in the probe), normal weather.
# $1 = raw dir, $2 = file prefix, $3 = market settings JSON, $4 = months, $5... = maps (seeds of
# docs/analytics/raw/ship-value-sv3/maps/world-<seed>.fmg).
set -u
raw=$1; prefix=$2; settings=$3; months=$4; shift 4
root=$(cd "$(dirname "$0")/../../.." && pwd)
maps=$root/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$root"
for seed in "$@"; do
  ( start=$(date +%s)
    PROBE_MARKET_SETTINGS=$settings FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx docs/analytics/iron-stock-hiring-20261213/stockProbe.mts \
      "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
