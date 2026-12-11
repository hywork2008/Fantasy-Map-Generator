#!/bin/bash
# I7 (docs/plan/iron-supply.md §17): 36 months on the SV3 maps after options I1 (no mine fuel factor) and J (mineral export demand), viability and material reach
# checks on, peace, no raids, normal weather. The before runs are I5's h-* (iron-supply-i5-20261210).
# $1 = raw dir.
set -u
raw=$1
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/ij-$seed.jsonl" 36 2> "$raw/ij-$seed.log"
    echo "ij-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
