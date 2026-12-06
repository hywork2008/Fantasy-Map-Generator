#!/bin/sh
# Forest tar kilns, T2 (docs/plan/forest-tar-kilns.md §4): the golden map with the kilns off and on, at b7c82d8c4.
# "off" is the town workshops alone, as before the kilns. Logs go to docs/analytics/raw/forest-tar-kilns-20261206/.
D=docs/analytics/forest-tar-kilns-20261206
R=docs/analytics/raw/forest-tar-kilns-20261206
mkdir -p $R
for mode in off on; do
  # 12 months of Tar, Ropes, Wood, Charcoal and Resin flows and the kiln ledgers.
  FMG_SETTINGS="{\"forestTarKilns\":\"$mode\"}" NODE_OPTIONS=--max-old-space-size=1536 \
    npx tsx $D/flows.mts tests/fixtures/sim-golden.fmg $D/flows-$mode.json 12 > $R/flows-$mode.log 2>&1
  # Shipyard audit, 730 days (scripts/auditShipyardHullOrders.mts).
  FMG_SETTINGS="{\"forestTarKilns\":\"$mode\"}" NODE_OPTIONS=--max-old-space-size=1536 \
    npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $D/shipyard-$mode.json 730 > $R/shipyard-$mode.log 2>&1
done
python3 $D/summary.py $D/flows-off.json $D/flows-on.json

# T3: world-2101..2104, 36 months, as town-demand-coverage-20261206 (basket.mts records tarFlows and tarMarkets).
M=docs/analytics/raw/normal-weather-20261128/maps
P=docs/analytics/livestock-values-20261120/basket.mts
for mode in off on; do
  for s in 2101 2102 2103 2104; do
    FMG_SETTINGS="{\"harvestVariability\":0,\"forestTarKilns\":\"$mode\"}" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
      NODE_OPTIONS=--max-old-space-size=3072 nohup npx tsx $P $M/world-$s.fmg $R/$mode-$s.json 36 > $R/$mode-$s.log 2>&1 &
  done
  wait
done
python3 $D/compare.py $R/off-2101.json $R/on-2101.json $R/off-2102.json $R/on-2102.json \
  $R/off-2103.json $R/on-2103.json $R/off-2104.json $R/on-2104.json > $D/compare.md
python3 docs/analytics/normal-weather-20261128/rows.py $R/off-2101.json $R/on-2101.json $R/off-2102.json $R/on-2102.json \
  $R/off-2103.json $R/on-2103.json $R/off-2104.json $R/on-2104.json > $D/rows.txt

# T4 (forest-tar-kilns.md §8): river raft materials (Ropes 0.2, no Tar, rope taken back downstream), kilns on.
# 2102 is left out: it takes about twice as long and the run does not need its population.
for s in 2101 2103 2104; do
  FMG_SETTINGS='{"harvestVariability":0,"forestTarKilns":"on"}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
    NODE_OPTIONS=--max-old-space-size=3072 nohup npx tsx $P $M/world-$s.fmg $R/raft-$s.json 36 > $R/raft-$s.log 2>&1 &
done
FMG_SETTINGS='{"forestTarKilns":"on"}' NODE_OPTIONS=--max-old-space-size=1536 \
  npx tsx $D/flows.mts tests/fixtures/sim-golden.fmg $D/flows-raft.json 12 > $R/flows-raft.log 2>&1
wait
python3 $D/compare.py $R/on-2101.json $R/raft-2101.json $R/on-2103.json $R/raft-2103.json \
  $R/on-2104.json $R/raft-2104.json > $D/compare-raft.md
python3 docs/analytics/normal-weather-20261128/rows.py $R/off-2101.json $R/on-2101.json $R/raft-2101.json \
  $R/off-2103.json $R/on-2103.json $R/raft-2103.json $R/off-2104.json $R/on-2104.json $R/raft-2104.json > $D/rows-raft.txt
