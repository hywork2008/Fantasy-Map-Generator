#!/bin/sh
# Shipyard material procurement baseline (docs/plan/shipyard-hull-material-orders.md §6, H0):
# the golden map, two years day by day, current code. Deterministic (two runs gave the same JSON
# except the timings).
R=docs/analytics/shipyard-hull-orders-20261206
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h0.json 730

# H1b (§2 item 1): the same map with oceanGoingHulls lowered to "known" for State 1 at the start
# (sloops are laid down) and raised to "adopted" after 365 days (galleons unlock mid-build), six years.
# h1b-before.json was run at b92e1f318 (before H1b), h1b-after.json with H1b.
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h1b-after.json 2190 --at 0:$R/lower-hulls.json --at 365:$R/raise-hulls.json

# H2 (§3.1, §3.2, §3.4): monthly hull material outlook, one order per (State, market, material).
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h2.json 730

# H3 (§3.3): river shipments raised to the barge minimum, up to the hulls on the slip.
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h3.json 730
# The same with Sails set to 0.9 at market 3 and 20 at market 4 after 30 days (a shortfall below the
# minimum, and a supplier that has it). h2-sails.json was run with H2's strategicProcurement.ts.
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h3-sails.json 730 --at 30:$R/sails-short.json
