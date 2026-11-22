#!/bin/sh
# After trade-buyer-credit.md (tradeBuyerCreditMonths 1): map 2103, 36 months, peace, no raids, defaults.
# after-room-2103.json: probe.mts from month 13 (compare with room-2103.json via analyze.py);
# after-2103.json: basket (compare with town-money-20261122's after-2103.json via town-blankets-20261121/compare.py).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/buyer-room-20261122
E="env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536"
$E npx tsx docs/analytics/buyer-room-20261122/probe.mts $M/world-2103.fmg $R/after-room-2103.json 36 13 > $R/after-room-2103.log 2>&1
$E npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/after-2103.json 36 > $R/after-2103.log 2>&1
