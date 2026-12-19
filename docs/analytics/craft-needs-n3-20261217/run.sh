#!/bin/bash
# N3 (docs/plan/labor-per-good.md §7): needsProbe.mts on the working tree, one month, peace, no caravan raids.
# $1 = raw dir (absolute), $2 = file prefix, $3... = map seeds (docs/analytics/raw/ship-value-sv3/maps).
set -u
raw=$1; prefix=$2; shift 2
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/needsProbe.mts" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$?" ) &
done
wait
