#!/bin/sh
# docs/analytics/settlement-baseline-20261202.md: Phase 0 items 1 and 4 of docs/plan/economy/advance-time-economy-pipeline.md.
# Maps and settings of docs/plan/economy/20261201-balance.md (25 months, peace, no raids). 2201 runs twice to check
# that the baseline is deterministic (every month's world digest must match).
M=docs/analytics/raw/sheep-birth-20261130/maps
R=docs/analytics/raw/settlement-baseline-20261202
P=docs/analytics/settlement-baseline-20261202/probe.mts
S='{"harvestVariability":0,"sheepPerRuralPerson":2.8,"sheepTargetRange":"province","horsePastureFeedShare":0.6,"woolExport":"barterAndCoin","byproductExport":"staple"}'
mkdir -p $R
for RUN in 2201:baseline-2201 2201:repeat-2201 2203:baseline-2203; do
  N=${RUN%%:*}; OUT=${RUN#*:}
  FMG_SETTINGS="$S" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/s$N-k2.8-opt2/world-$N.fmg $R/$OUT.json 25 > $R/$OUT.log 2>&1 &
done
wait
# dealtax-2201.json: the same probe with the deal-tax claim added, 13 months (classifies the tax timing).
# FMG_SETTINGS="$S" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/s2201-k2.8-opt2/world-2201.fmg $R/dealtax-2201.json 13
