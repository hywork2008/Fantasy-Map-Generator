#!/bin/sh
# Spare town hands and the wool workshops: map 2103, 30 months (record 25-30), peace, no raids, defaults.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-cloth-labor-20261123
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/town-cloth-labor-20261123/probe.mts $M/world-2103.fmg $R/labor-2103.json 30 6 > $R/labor-2103.log 2>&1
