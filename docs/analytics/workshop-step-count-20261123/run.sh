#!/bin/sh
# Workshop step count (workshop-step-count.md, phase 1 and phase 2 rules): 36 months of the basket,
# the blanket probe and the trade stages, all at once. Map 2103, peace, no raids, defaults.
# Month 13 alone was re-read from the ranking probe's month-12 checkpoint (workshop-ranking-20261123.md §7).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/workshop-step-count-20261123
mkdir -p $R
ENV="FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072"
env $ENV npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/steps-2103.json 36 > $R/steps-2103.log 2>&1 &
env $ENV npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/steps-probe-2103.json 36 > $R/steps-probe-2103.log 2>&1 &
env $ENV npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/steps-stages-2103.json 36 25 > $R/steps-stages-2103.log 2>&1 &
wait
