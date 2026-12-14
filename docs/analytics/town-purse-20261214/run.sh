#!/bin/bash
# town-purse-intra-month.md P1: a probe of this folder on the working tree (PROBE, default townPurseByTownProbe.mts).
# $1 = raw dir (absolute), $2 = file prefix, $3 = market settings JSON, $4 = months, $5... = map seeds.
set -u
probe=${PROBE:-townPurseByTownProbe.mts}
raw=$1; prefix=$2; settings=$3; months=$4; shift 4
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( start=$(date +%s)
    PROBE_MARKET_SETTINGS=$settings FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/$probe" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
