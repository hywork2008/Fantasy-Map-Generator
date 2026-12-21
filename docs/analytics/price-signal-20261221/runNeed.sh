#!/bin/bash
# arms-stockpile.md §9.13 H16-H18: needProbe.mts on the tree this script sits in, measurement-maps-20261220-saddlery,
# all seeds at once. $1 = raw dir (absolute), $2 = file prefix, $3 = months, $4... = map seeds.
set -u
raw=$1; prefix=$2; months=$3; shift 3
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/measurement-maps-20261220-saddlery
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=3072 \
      npx tsx "$here/needProbe.mts" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" 24 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
