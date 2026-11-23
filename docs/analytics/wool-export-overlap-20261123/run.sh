#!/bin/sh
# Wool export against the map's own wool needs: map 2103, 18 months, peace, no raids, defaults.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-export-overlap-20261123
mkdir -p $R
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-export-overlap-20261123/probe.mts $M/world-2103.fmg $R/overlap-2103.json 18 > $R/overlap-2103.log 2>&1
