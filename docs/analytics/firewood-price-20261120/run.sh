#!/bin/sh
# Firewood price probe (docs/analytics/firewood-price-20261120.md): map 2103, 12 months, peace, no raids, default settings.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/firewood-price-20261120
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/firewood-price-20261120/probe.mts $M/world-2103.fmg $R/probe-2103.json 12 > $R/probe-2103.log 2>&1
# priced-2103.json: Wood priced from the draw (docs/plan/firewood-pricing.md), 36 months.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/firewood-price-20261120/probe.mts $M/world-2103.fmg $R/priced-2103.json 36 > $R/priced-2103.log 2>&1
# basket-2103.json: the household basket probe of livestock-values-20261120 on the same run, for GDP and the town fuel cost.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/basket-2103.json 36 > $R/basket-2103.log 2>&1
