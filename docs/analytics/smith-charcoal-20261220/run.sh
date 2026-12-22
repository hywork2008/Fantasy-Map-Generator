#!/bin/bash
# arms-stockpile.md §9.12 H6: charcoalProbe.mts on the working tree, measurement-maps-20261220-saddlery, all seeds at once.
# $1 = raw dir (absolute), $2 = file prefix, $3 = months, $4 = first recorded month, $5... = map seeds.
set -u
raw=$1; prefix=$2; months=$3; first=$4; shift 4
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
maps=$repo/docs/analytics/raw/measurement-maps-20261220-saddlery
mkdir -p "$raw"
cd "$repo"
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx "$here/charcoalProbe.mts" "$maps/world-$seed.fmg" "$raw/$prefix-$seed.jsonl" "$months" "$first" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
