#!/bin/sh
# After merchant-production-orders.md (orders on, the default): map 2103, 36 months, peace, no raids,
# defaults. The three runs go in parallel; compare with wool-export-overlap-20261123's off-*.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/merchant-production-orders-20261123
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/orders-2103.json 36 > $R/orders-2103.log 2>&1 &
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/orders-probe-2103.json 36 > $R/orders-probe-2103.log 2>&1 &
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/orders-stages-2103.json 36 25 > $R/orders-stages-2103.log 2>&1 &
wait
