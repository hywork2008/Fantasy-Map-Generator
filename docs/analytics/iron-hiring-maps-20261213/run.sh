#!/bin/bash
# iron-supply.md §26.8 on the four maps: hiringProbe.mts in the tree $1 (the repo or a worktree holding the same
# probe path), peace, no raids (set in the probe), normal weather. $2 = raw dir, $3 = file prefix, $4 = months,
# $5... = maps (seeds of docs/analytics/raw/ship-value-sv3/maps/world-<seed>.fmg in the main repo).
set -u
tree=$1; raw=$2; prefix=$3; months=$4; shift 4
maps=$(cd "$(dirname "$0")/../../.." && pwd)/docs/analytics/raw/ship-value-sv3/maps
mkdir -p "$raw"
cd "$tree"
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx docs/analytics/iron-hiring-maps-20261213/hiringProbe.mts \
      "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
