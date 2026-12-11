#!/bin/bash
# I9 (docs/plan/iron-supply.md §19): 36 months on the SV3 maps after option K (the towns buy their Tools floor), viability and material reach
# checks on, peace, no raids, normal weather. The before runs are I7's ij-* (iron-supply-i7-20261211).
# $1 = raw dir.
set -u
raw=$1
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/k-$seed.jsonl" 36 2> "$raw/k-$seed.log"
    echo "k-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
