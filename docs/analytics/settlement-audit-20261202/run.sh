#!/bin/sh
# docs/analytics/settlement-audit-20261202.md: §2.4 A/B of docs/plan/economy/advance-time-economy-pipeline.md.
# Maps and settings of docs/plan/economy/20261201-balance.md (25 months, peace, no raids).
M=docs/analytics/raw/sheep-birth-20261130/maps
R=docs/analytics/raw/settlement-audit-20261202
P=docs/analytics/settlement-audit-20261202/probe.mts
S='{"harvestVariability":0,"sheepPerRuralPerson":2.8,"sheepTargetRange":"province","horsePastureFeedShare":0.6,"woolExport":"barterAndCoin","byproductExport":"staple"}'
mkdir -p $R
for N in 2201 2203; do
  FMG_SETTINGS="$S" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P advance $M/s$N-k2.8-opt2/world-$N.fmg $R/advance-$N.json 25 > $R/advance-$N.log 2>&1 &
  FMG_SETTINGS="$S" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P load $M/s$N-k2.8-opt2/world-$N.fmg $R/load-$N.json > $R/load-$N.log 2>&1 &
done
wait
