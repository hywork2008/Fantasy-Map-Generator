#!/bin/sh
# Wardrobes in a wool part and a linen part, 0.45 + 0.15 kg a person a year (docs/plan/wardrobe-fibre-mix.md):
# map 2103, 36 months, defaults. Compare with docs/analytics/raw/garden-first-20261119/garden-first-2103.json
# and docs/analytics/raw/seasonal-textile-20261119/seasonal-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wardrobe-fibre-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wardrobe-2103.json 36 > $R/wardrobe-2103.log 2>&1
