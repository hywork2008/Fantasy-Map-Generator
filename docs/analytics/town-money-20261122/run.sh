#!/bin/sh
# Town money by size and market (economy-calibration-standard.md §4 item 4): map 2103, 36 months, peace,
# no raids, default settings (after town-household-reserve.md and wool-domestic-trade.md).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-money-20261122
mkdir -p $R
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-money-20261122/bands.mts $M/world-2103.fmg $R/bands-2103.json 36 > $R/bands-2103.log 2>&1
# bands-2103.json above was written before bands.mts recorded the rural purse (`r:m`) and the town budget.
# rural-ratio-2103.json: rural and town people, rural purse and town spend by market after month 1 (ruralRatio.mts).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-money-20261122/ruralRatio.mts $M/world-2103.fmg $R/rural-ratio-2103.json
# budget-goods-m2-2103.json: month 2's goods flows by market, step, category and good, and the town budget (budgetGoods.mts).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-money-20261122/budgetGoods.mts $M/world-2103.fmg $R/budget-goods-m2-2103.json 2
