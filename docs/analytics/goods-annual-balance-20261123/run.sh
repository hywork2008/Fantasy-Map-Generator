#!/bin/sh
# Goods annual balance on map 2103: 13 months, peace, no raids, defaults.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/goods-annual-balance-20261123
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/goods-annual-balance-20261123/check.mts $M/world-2103.fmg $R/check-2103.json 13 > $R/check-2103.log 2>&1
