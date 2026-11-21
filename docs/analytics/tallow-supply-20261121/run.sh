#!/bin/sh
# Tallow supply and farm uses (docs/plan/tallow-supply-and-farm-uses.md): map 2103, 36 months, peace,
# no raids, default settings. Compare with soap-value-20261121's soap-2103.json (the code before).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/tallow-supply-20261121
# tallow-2103.json: the supply and farm uses only, run before byproductPriceStockMonths (1 gives its rule).
FMG_SETTINGS='{"byproductPriceStockMonths":1}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/tallow-2103.json 36 > $R/tallow-2103.log 2>&1
# price-2103.json: as above, with the slaughter by-products priced from stock against 6 months of use
# (byproductPriceStockMonths, docs/plan/tallow-supply-and-farm-uses.md §7).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/price-2103.json 36 > $R/price-2103.log 2>&1
