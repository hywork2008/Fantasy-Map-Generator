#!/bin/sh
# Wool dealers buy the sheep country's unsold wool for other markets' families (docs/plan/wardrobe-fibre-mix.md §8):
# map 2103, 36 months, defaults. Compare with docs/analytics/raw/wool-markets-20261119/wool-markets-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-dealers-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wool-dealers-2103.json 36 > $R/wool-dealers-2103.log 2>&1
# Wool trade stages and market wool stocks (stages.mts), 14 months.
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/stages-2103.json 14 > $R/stages-2103.log 2>&1
