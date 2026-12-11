#!/bin/bash
# N4 (docs/plan/shipyard-nails-supply.md §12): 36 months on the SV3 maps with the yards served nails before the towns
# (`fmg-shipyard-nails-first` on), viability and material reach checks on, peace, no raids, normal weather.
# $1 = raw dir, $2 = file prefix, $3 = partial material draws (on/off, shipyard-nails-supply.md §11), $4... = maps.
# Off is N3 (partial-draws-n3-20261211, `p-*`): nails-first off reproduces it byte for byte.
set -u
raw=$1; prefix=$2; partial=$3; shift 3
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_SHIPYARD_NAILS_FIRST=on FMG_SHIPYARD_PARTIAL_MATERIAL_DRAWS=$partial \
      FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/$prefix-$seed.jsonl" 36 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
