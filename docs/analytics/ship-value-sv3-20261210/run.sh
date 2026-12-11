#!/bin/bash
# SV3 (docs/plan/ship-value.md): 36 months, viability check on, peace, no raids, normal weather.
# $1 = tree (before: 07720035a worktree, after: this tree), $2 = tag, $3 = raw dir
set -u
tree=$1; tag=$2; raw=$3
cd "$tree"
for seed in 2101 2103 2104 2113; do
  ( start=$(date +%s)
    FMG_SHIPYARD_VIABILITY_CHECK=on FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/auditShipEarnings.mts \
      "$raw/maps/world-$seed.fmg" "$raw/$tag-$seed.jsonl" 36 2> "$raw/$tag-$seed.log"
    echo "$tag-$seed exit=$? $(( $(date +%s) - start ))s" >> "$raw/times.txt" ) &
done
wait
