#!/bin/bash
# I12 (docs/plan/arms-stockpile.md §9.6): 36 months on the SV3 maps after option S2 (the towns burn their forging Charcoal first, to their forged goods' floors), viability and material reach
# checks on, peace, no raids, normal weather. The before runs are I11's q-* (arms-stockpile-i11-20261211).
# $1 = raw dir.
set -u
raw=$1
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/s-$seed.jsonl" 36 2> "$raw/s-$seed.log"
    echo "s-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
