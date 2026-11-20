#!/bin/sh
# Money-stock trial (docs/analytics/money-1300-20261121.md §5): map 2103, 36 months, peace, no raids, default
# settings, every holder's coin doubled once at load (scaleMoney.mts). Compare with firewood-price-20261120's basket-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/money-1300-20261121
FMG_MONEY_SCALE=2 FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/money2-2103.json 36 > $R/money2-2103.log 2>&1
