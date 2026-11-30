#!/bin/sh
# After workshop-toll-war-subsidy.md (craftSaleToll 0.01, war subsidy on movables): map 2103, 36 months, peace, no raids, defaults.
# after-2103.json: basket (compare with buyer-room-20261122's after-2103.json via town-blankets-20261121/compare.py);
# after-bands-2103.json: bands.mts (workshop money; compare with town-money-20261122's after-bands-2103.json via workshops.py).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/workshop-toll-20261122
mkdir -p $R
E="env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536"
$E npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/after-2103.json 36 > $R/after-2103.log 2>&1
$E npx tsx docs/analytics/town-money-20261122/bands.mts $M/world-2103.fmg $R/after-bands-2103.json 36 > $R/after-bands-2103.log 2>&1
