#!/bin/bash
# docs/analytics/metal-charcoal-20261221.md: probe.mts (from this script's folder) on the tree given, all seeds at once.
# $1 = tree to run (repo root), $2 = map folder, $3 = raw dir (absolute), $4 = file prefix, $5 = months, $6... = map seeds.
set -u
tree=$1; maps=$2; raw=$3; prefix=$4; months=$5; shift 5
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$raw" "$tree/docs/analytics/metal-charcoal-20261221"
cp "$here/probe.mts" "$tree/docs/analytics/metal-charcoal-20261221/probe.mts"
cd "$tree"
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=3072 \
      npx tsx docs/analytics/metal-charcoal-20261221/probe.mts "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
