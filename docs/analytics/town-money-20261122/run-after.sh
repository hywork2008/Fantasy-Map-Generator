#!/bin/sh
# After rural-town-payment-share.md (ruralTownPaymentShare 0.3): map 2103, 36 months, peace, no raids, defaults.
# after-2103.json: basket (compare with town-blankets-20261121's reserve6-2103.json via
# town-blankets-20261121/compare.py); after-bands-2103.json: bands.mts with the rural purse and town budget.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-money-20261122
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/after-2103.json 36 > $R/after-2103.log 2>&1
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-money-20261122/bands.mts $M/world-2103.fmg $R/after-bands-2103.json 36 > $R/after-bands-2103.log 2>&1
