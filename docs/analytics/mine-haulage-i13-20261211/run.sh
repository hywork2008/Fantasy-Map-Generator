#!/bin/bash
# I13 (docs/plan/iron-supply.md §21): the SV3 maps with mines paying their carting instead of losing output to
# their accessibility (`fmg-mine-haulage-freight` $3), conditions as I12/N4: yards served nails first, viability and
# material reach checks on, peace, no raids, normal weather. $1 = raw dir, $2 = file prefix, $3 = on/off,
# $4 = months, $5... = maps.
set -u
raw=$1; prefix=$2; haulage=$3; months=$4; shift 4
for seed in "$@"; do
  ( start=$(date +%s)
    FMG_MINE_HAULAGE_FREIGHT=$haulage FMG_SHIPYARD_NAILS_FIRST=on \
      FMG_SHIPYARD_VIABILITY_CHECK=on FMG_SHIPYARD_MATERIAL_REACH_CHECK=on \
      FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      docs/analytics/raw/ship-value-sv3/maps/world-$seed.fmg "$raw/$prefix-$seed.jsonl" "$months" 2> "$raw/$prefix-$seed.log"
    echo "$prefix-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
