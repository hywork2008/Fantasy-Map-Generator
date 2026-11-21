#!/bin/sh
# State reserve on the yearly income (docs/plan/state-reserve-annual-income.md): map 2103, 36 months, peace,
# no raids, default settings. Compare with firewood-price-20261120's basket-2103.json (reserve on the month's income).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/state-reserve-annual-20261121
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/annual-2103.json 36 > $R/annual-2103.log 2>&1
# start-2103.json: as above, with the start treasury at 1.4 instead of 2.5 per head and reserve year
# (share 1.4 / 2.5 = 0.56), the rest moved to households (startTreasury.mts).
FMG_START_TREASURY_SHARE=0.56 FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/start-2103.json 36 > $R/start-2103.log 2>&1
