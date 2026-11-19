#!/bin/sh
# The market buys the farms' wool for what the families' clothes and blankets went without
# (docs/plan/wardrobe-fibre-mix.md §7): map 2103, 36 months, defaults.
# Compare with docs/analytics/raw/wardrobe-fibre-20261119/wardrobe-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-intake-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wool-intake-2103.json 36 > $R/wool-intake-2103.log 2>&1
