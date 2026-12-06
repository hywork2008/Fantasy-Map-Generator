#!/bin/sh
# Town category purchases on the calibrated coverage (docs/plan/town-demand-coverage.md §5).
# base-*: b02a40003 (a worktree), after-*: with the change. Raw outputs (about 2 MB each with checkpoints)
# stay in docs/analytics/raw/town-demand-coverage-20261206/ (not in Git).
R=docs/analytics/raw/town-demand-coverage-20261206
M=docs/analytics/raw/normal-weather-20261128/maps
P=docs/analytics/livestock-values-20261120/basket.mts
mkdir -p $R
for s in 2101 2102 2103 2104; do
  FMG_SETTINGS='{"harvestVariability":0}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
    NODE_OPTIONS=--max-old-space-size=3072 nohup npx tsx $P $M/world-$s.fmg $R/after-$s.json 36 > $R/after-$s.log 2>&1 &
done
wait
python3 docs/analytics/normal-weather-20261128/rows.py $R/base-2101.json $R/after-2101.json $R/base-2102.json $R/after-2102.json \
  $R/base-2103.json $R/after-2103.json $R/base-2104.json $R/after-2104.json
python3 docs/analytics/town-demand-coverage-20261206/compare.py $R/base-2101.json $R/after-2101.json \
  $R/base-2102.json $R/after-2102.json $R/base-2103.json $R/after-2103.json $R/base-2104.json $R/after-2104.json

# The golden map: shipyard audit (730 days, scripts/auditShipyardHullOrders.mts) and 12 months of settlement reports.
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg \
  docs/analytics/town-demand-coverage-20261206/shipyard-after.json 730
