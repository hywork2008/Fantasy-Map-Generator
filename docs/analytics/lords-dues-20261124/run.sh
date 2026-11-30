#!/bin/sh
# Map 2103, 36 months, peace, no raids. dues: defaults (rent 0.16, harvest tithe on). base: rent 0, tithe off.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/lords-dues-20261124
nohup env FMG_SETTINGS='{}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/lords-dues-20261124/probe.mts $M/world-2103.fmg $R/dues-2103.json 36 > $R/dues-2103.log 2>&1 &
nohup env FMG_SETTINGS='{"lordsRentIncomeShare":0,"harvestTithe":"off"}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/lords-dues-20261124/probe.mts $M/world-2103.fmg $R/base-2103.json 36 > $R/base-2103.log 2>&1 &
