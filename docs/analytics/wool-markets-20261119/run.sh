#!/bin/sh
# Wool by market: unsold wool, the families' wool shortfall, stock, price and trade flows
# (basket.mts woolMarkets). Map 2103, 36 months, defaults; same rules as wool-intake-20261119.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-markets-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/wool-markets-2103.json 36 > $R/wool-markets-2103.log 2>&1
