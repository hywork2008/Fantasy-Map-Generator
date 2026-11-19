#!/bin/sh
# Wool in the trade between markets and in the recipes' draws (docs/plan/wardrobe-fibre-mix.md §9):
# map 2103, defaults. Compare with docs/analytics/raw/wool-dealers-20261119/.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-trade-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wool-trade-2103.json 36 > $R/wool-trade-2103.log 2>&1
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/stages-2103.json 14 > $R/stages-2103.log 2>&1
