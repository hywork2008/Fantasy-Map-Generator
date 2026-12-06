#!/bin/sh
# Rope demand floor, R2 (docs/plan/rope-demand-floor.md §5): plan A (Ropes and Tar floors as Sails) against e2bebd4a7.
# BASE is a checkout of e2bebd4a7 (git worktree, node_modules linked); run from the repository root with plan A applied.
# world-2102 (5,187 land cells, 1,032 burgs) takes about twice as long as the others; world-2106 replaces it
# (npm run fmg:small -- <maps> --scope world --start-seed 2105 --tries 12 --max-burgs 700
#  --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions; 3,343 land cells, 683 burgs).
BASE=${BASE:?set BASE to the e2bebd4a7 checkout}
ROOT=$(pwd)
D=docs/analytics/rope-demand-floor-20261206
R=$ROOT/docs/analytics/raw/rope-demand-floor-20261206
K=$ROOT/docs/analytics/raw/forest-tar-kilns-20261206
M=$ROOT/docs/analytics/raw/normal-weather-20261128/maps
P=docs/analytics/livestock-values-20261120/basket.mts
ENV_WORLD='{"harvestVariability":0}'
mkdir -p $R

# World, 36 months. The baseline of 2101, 2103 and 2104 is kilns-* (e2bebd4a7, same settings); 2106 needs its own.
(cd $BASE && FMG_SETTINGS=$ENV_WORLD FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 \
  nohup npx tsx $P $R/maps/world-2106.fmg $R/base-2106.json 36 > $R/base-2106.log 2>&1) &
for s in 2101 2103 2104; do
  FMG_SETTINGS=$ENV_WORLD FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 \
    nohup npx tsx $P $M/world-$s.fmg $R/after-$s.json 36 > $R/after-$s.log 2>&1 &
done
FMG_SETTINGS=$ENV_WORLD FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 \
  nohup npx tsx $P $R/maps/world-2106.fmg $R/after-2106.json 36 > $R/after-2106.log 2>&1 &
wait

# Golden: 12 months of flows and the shipyard audit (730 days), before and after.
for side in base after; do
  if [ $side = base ]; then DIR=$BASE; else DIR=$ROOT; fi
  (cd $DIR && NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/forest-tar-kilns-20261206/flows.mts \
    tests/fixtures/sim-golden.fmg $ROOT/$D/flows-$side.json 12 > $R/flows-$side.log 2>&1)
  (cd $DIR && NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts \
    tests/fixtures/sim-golden.fmg $ROOT/$D/shipyard-$side.json 730 > $R/shipyard-$side.log 2>&1)
done

python3 docs/analytics/forest-tar-kilns-20261206/compare.py $K/kilns-2101.json $R/after-2101.json \
  $K/kilns-2103.json $R/after-2103.json $K/kilns-2104.json $R/after-2104.json $R/base-2106.json $R/after-2106.json > $D/compare.md
python3 docs/analytics/normal-weather-20261128/rows.py $K/kilns-2101.json $R/after-2101.json \
  $K/kilns-2103.json $R/after-2103.json $K/kilns-2104.json $R/after-2104.json $R/base-2106.json $R/after-2106.json > $D/rows.txt
python3 $D/balance.py $K/kilns-2101.json $R/after-2101.json $K/kilns-2103.json $R/after-2103.json \
  $K/kilns-2104.json $R/after-2104.json $R/base-2106.json $R/after-2106.json > $D/balance.txt
python3 docs/analytics/forest-tar-kilns-20261206/summary.py $D/flows-base.json $D/flows-after.json > $D/flows.md
