#!/bin/bash
# labor-per-good.md §10 L5: serviceProbe.mts on the checkout this script sits in; PROBE_WORLD_SETTINGS passes world settings.
# $1 = raw dir (absolute), $2 = file prefix, $3 = market settings JSON, $4 = months, $5... = map seeds.
set -u
probe=${PROBE:-serviceProbe.mts}
world=${WORLD:-'{}'}
raw=$1; prefix=$2; settings=$3; months=$4; shift 4
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=${MAPS:-$repo/docs/analytics/raw/ship-value-sv3/maps}
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( start=$(date +%s)
    PROBE_MARKET_SETTINGS=$settings PROBE_WORLD_SETTINGS=$world FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/$probe" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
