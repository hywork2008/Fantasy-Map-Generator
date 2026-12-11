#!/bin/bash
# Wardrobes and blankets against need (textileProbe.mts), 36 months on the standard maps, same conditions as run.sh.
# $1 = tree (holding docs/analytics/advance-time-speed-20261212/textileProbe.mts), $2 = tag, $3 = raw dir
set -u
tree=$1; tag=$2; raw=$3
cd "$tree"
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx docs/analytics/advance-time-speed-20261212/textileProbe.mts \
      "$raw/maps/world-$seed.fmg" "$raw/textile-$tag-$seed.jsonl" 36 2> "$raw/textile-$tag-$seed.log"
    echo "textile-$tag-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/textile-times.txt" ) &
done
wait
