#!/bin/sh
# Buyer purchase room: map 2103, 36 months (recorded from month 13), peace, no raids, defaults (after rural-town-payment-share.md).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/buyer-room-20261122
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/buyer-room-20261122/probe.mts $M/world-2103.fmg $R/room-2103.json 36 13 > $R/room-2103.log 2>&1
