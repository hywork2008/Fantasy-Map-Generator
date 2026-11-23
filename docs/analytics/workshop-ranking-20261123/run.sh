#!/bin/sh
# Town workshop ranking and idle labour: map 2103, 13 months (record 13), peace, no raids, defaults.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/workshop-ranking-20261123
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/workshop-ranking-20261123/probe.mts $M/world-2103.fmg $R/ranking-2103.json 13 1 > $R/ranking-2103.log 2>&1
