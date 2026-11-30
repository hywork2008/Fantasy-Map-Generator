#!/bin/sh
# Unit prices and costs of the unprofitable wool pairs in months 25-30 (docs/plan/wardrobe-fibre-mix.md §11):
# map 2103, defaults.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-price-gap-20261119
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/wool-dealers-20261119/stages.mts $M/world-2103.fmg $R/legs-2103.json 30 25 > $R/legs-2103.log 2>&1
