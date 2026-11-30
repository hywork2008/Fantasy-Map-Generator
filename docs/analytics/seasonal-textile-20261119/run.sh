#!/bin/sh
# Home textile days follow each month's slack (docs/plan/seasonal-home-textile-labour.md): map 2103, 36 months,
# defaults. Compare with docs/analytics/raw/garden-flax-20261119/garden-store-2103.json (uniform reservation).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/seasonal-textile-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/seasonal-2103.json 36 > $R/seasonal-2103.log 2>&1
# Home textile work by month (labor.mts), 12 months.
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/garden-flax-20261119/labor.mts $M/world-2103.fmg $R/labor-2103.json 12 > $R/labor-2103.log 2>&1
