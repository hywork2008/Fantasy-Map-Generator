#!/bin/bash
# N3 (docs/plan/shipyard-nails-supply.md §11): 36 months on the SV3 maps with partial material draws on
# (`fmg-shipyard-partial-material-draws`), viability and material reach checks on, peace, no raids, normal weather.
# Off is I12 (arms-stockpile-i12-20261211, `s-*`): off reproduces it byte for byte.
# $1 = raw dir.
set -u
raw=$1
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_PARTIAL_MATERIAL_DRAWS=on FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/p-$seed.jsonl" 36 2> "$raw/p-$seed.log"
    echo "p-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
