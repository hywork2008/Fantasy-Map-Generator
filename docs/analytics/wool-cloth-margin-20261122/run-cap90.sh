#!/bin/sh
# After wool-cloth-village-trade.md §9 (woolClothMaxTradeDays 90): map 2103, 36 months, peace, no raids,
# defaults. The three runs go in parallel; compare with run-after.sh's after-*.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-cloth-margin-20261122
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/cap90-2103.json 36 > $R/cap90-2103.log 2>&1 &
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/cap90-probe-2103.json 36 > $R/cap90-probe-2103.log 2>&1 &
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/cap90-stages-2103.json 36 25 > $R/cap90-stages-2103.log 2>&1 &
wait
