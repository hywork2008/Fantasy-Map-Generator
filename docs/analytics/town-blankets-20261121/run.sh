#!/bin/sh
# Town blankets and town food budget (docs/plan/economy-calibration-standard.md §4 item 3): map 2103,
# 36 months, peace, no raids, default settings, the code after tallow-supply-20261121.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-blankets-20261121
mkdir -p $R
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/base-2103.json 36 > $R/base-2103.log 2>&1
# stages-2103.json: where wool trade between markets stops in months 25-30, with the unit prices and costs
# of the pairs (wool-dealers-20261119/stages.mts, as wool-price-gap-20261119).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/stages-2103.json 30 25 > $R/stages-2103.log 2>&1
# deal-tax-2103.json: the deals' sales tax and import duty by kind of deal, 18 months (dealTax.mts).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-blankets-20261121/dealTax.mts $M/world-2103.fmg $R/deal-tax-2103.json 18 > $R/deal-tax-2103.log 2>&1
