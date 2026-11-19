#!/bin/sh
# Families clothe themselves from their garden flax before buying fibre (docs/plan/garden-flax-hemp.md §3.4):
# map 2103, 36 months, defaults. Compare with docs/analytics/raw/seasonal-textile-20261119/seasonal-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/garden-first-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/garden-first-2103.json 36 > $R/garden-first-2103.log 2>&1
