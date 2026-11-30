#!/bin/sh
# Farm stores in the goods annual balance (byproduct-surplus-20261123.md §7): months 13-24 of map 2103 from
# the ranking probe's month-12 checkpoint (workshop-ranking-20261123.md), peace, no raids, defaults.
# Copy ranking-2103.json.ckpt-12.fmg to $R/farm-2103.json.ckpt-12.fmg and write
# $R/farm-2103.json.ckpt.json = {"month":12,"archive":"farm-2103.json.ckpt-12.fmg","state":{"times":[]}} first.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/byproduct-surplus-20261123
env FMG_SETTINGS={} FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/goods-annual-balance-20261123/check.mts $M/world-2103.fmg $R/farm-2103.json 24 > $R/farm-2103.log 2>&1
