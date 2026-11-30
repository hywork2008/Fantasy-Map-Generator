#!/bin/sh
# After wool-cloth-village-trade.md (Wool Cloth and Wool Blankets free of the village limit): map 2103,
# 36 months, peace, no raids, defaults. Run the three in parallel.
# after-2103.json: basket (compare with workshop-profit-20261122's after-2103.json via town-blankets-20261121/compare.py)
# after-probe-2103.json: town-blankets-20261121/probe.mts (compare with probe-2103.json via town-blankets-20261121/analyze.py)
# after-stages-2103.json: wool-dealers-20261119/stages.mts, trade stages and reach refusals for Wool, Wool Cloth, Wool Blankets
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-cloth-margin-20261122
E="env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072"
mkdir -p $R
$E npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/after-2103.json 36 > $R/after-2103.log 2>&1 &
$E npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/after-probe-2103.json 36 > $R/after-probe-2103.log 2>&1 &
$E npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/after-stages-2103.json 36 25 > $R/after-stages-2103.log 2>&1 &
wait
