#!/bin/sh
# Livestock at c.1300 values (docs/plan/livestock-values-1300.md §3): map 2103, 36 months, peace, no raids.
# legacy-2103.json: the former livestock values put back after loading (LIVESTOCK_VALUES=legacy).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/livestock-values-20261120
P=docs/analytics/livestock-values-20261120/basket.mts
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/livestock-2103.json 36 > $R/livestock-2103.log 2>&1
FMG_SETTINGS='{}' env LIVESTOCK_VALUES=legacy FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/legacy-2103.json 36 > $R/legacy-2103.log 2>&1
# horse-intake-2103.json: after the market takes uneaten live animals only up to the months of demand
# (docs/plan/livestock-values-1300.md §7, 2026-11-20). Compare with livestock-2103.json.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/horse-intake-2103.json 36 > $R/horse-intake-2103.log 2>&1
# horse-return-2103.json: the market's horse stock above the keep goes back to the farms (§7.2, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/horse-return-2103.json 36 > $R/horse-return-2103.log 2>&1
# horse-cap-2103.json: the cap at any price, no longer taking every horse once the price reaches the value (§7.2).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/horse-cap-2103.json 36 > $R/horse-cap-2103.log 2>&1
