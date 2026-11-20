#!/bin/sh
# Salt and iron price probe (docs/analytics/salt-iron-price-20261120.md): map 2103, 36 months, peace, no raids.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/salt-iron-price-20261120
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/probe-2103.json 36 > $R/probe-2103.log 2>&1
# limits-2103.json: the same with the saltworks' limit diagnostics (monthlyLimitBags, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/limits-2103.json 36 > $R/limits-2103.log 2>&1
# tools-2103.json: town Tools target from townToolsKgPerPerson 1.4 (docs/plan/tools-iron-1300.md, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/tools-2103.json 36 > $R/tools-2103.log 2>&1
# salt-season-2103.json: shortfall imports and a 7-month reserve (docs/plan/salt-season-trade.md, 2026-11-20).
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/salt-season-2103.json 36 > $R/salt-season-2103.log 2>&1
