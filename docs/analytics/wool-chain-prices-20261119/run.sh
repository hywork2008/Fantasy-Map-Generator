#!/bin/sh
# Wool and the wool goods at c.1300 prices (docs/plan/wool-chain-prices-1300.md §5): map 2103, defaults.
# Compare with docs/analytics/raw/wool-village-20261119/.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-chain-prices-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wool-chain-2103.json 36 > $R/wool-chain-2103.log 2>&1
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/legs-2103.json 30 25 > $R/legs-2103.log 2>&1
