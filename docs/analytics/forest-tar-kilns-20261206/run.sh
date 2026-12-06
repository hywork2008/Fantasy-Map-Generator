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
