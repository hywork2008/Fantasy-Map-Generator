#!/bin/sh
# Shipyard material procurement baseline (docs/plan/shipyard-hull-material-orders.md §6, H0):
# the golden map, two years day by day, current code. Deterministic (two runs gave the same JSON
# except the timings).
R=docs/analytics/shipyard-hull-orders-20261206
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditShipyardHullOrders.mts tests/fixtures/sim-golden.fmg $R/h0.json 730
