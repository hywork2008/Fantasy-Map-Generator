#!/bin/sh
# urbanHouseholdReserveMonths 6 (the old fixed reserve was about 5 months of food at year-3 prices),
# other settings at their defaults: map 2103, 36 months, peace, no raids. Compare with after-2103.json (3 months).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-blankets-20261121
FMG_SETTINGS='{"urbanHouseholdReserveMonths":6}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/reserve6-2103.json 36 > $R/reserve6-2103.log 2>&1
