#!/bin/sh
# Town wool cloth and blanket workshops after town-workshop-profit.md: map 2103, 36 months, peace, no raids, defaults.
# probe-2103.json: town-blankets-20261121/probe.mts (stops of the Wool Blankets and Wool Cloth plans, prices, stocks)
# — compare with town-blankets-20261121's base-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-cloth-margin-20261122
mkdir -p $R
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/probe-2103.json 36 > $R/probe-2103.log 2>&1
