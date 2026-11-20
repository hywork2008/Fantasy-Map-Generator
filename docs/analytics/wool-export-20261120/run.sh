#!/bin/sh
# Wool sold off the map from the ports for silver (docs/plan/wool-export.md): map 2103, 36 months, peace, no raids.
# Compare with docs/analytics/raw/livestock-values-20261120/horse-cap-2103.json (same probe, before wool export).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wool-export-20261120
P=docs/analytics/livestock-values-20261120/basket.mts
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/wool-export-2103.json 36 > $R/wool-export-2103.log 2>&1
# farmgate-2103.json: the farms at a port paid on the export price too (docs/plan/wool-export.md §2.3, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/farmgate-2103.json 36 > $R/farmgate-2103.log 2>&1
# home-wool-2103.json: the farm families keep a year of their homes' wool from the clip and spin it unpaid (§6, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/home-wool-2103.json 36 > $R/home-wool-2103.log 2>&1
