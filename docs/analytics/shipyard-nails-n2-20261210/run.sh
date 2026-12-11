#!/bin/bash
# N2 (docs/plan/shipyard-nails-supply.md §7): 36 months, viability check on, peace, no raids, normal
# weather, the material reach check on or off. Maps: the SV3 maps (ship-value-sv3-20261210.md §1).
# $1 = tag (on|off), $2 = raw dir. Run both tags at once (8 runs).
set -u
tag=$1; raw=$2
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=$tag \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/$tag-$seed.jsonl" 36 2> "$raw/$tag-$seed.log"
    echo "$tag-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
