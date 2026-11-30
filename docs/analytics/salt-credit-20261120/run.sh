#!/bin/sh
# Salt credit probe (docs/analytics/salt-credit-20261120.md): map 2103, 20 months, peace, no raids, default settings.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/salt-credit-20261120
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-credit-20261120/probe.mts $M/world-2103.fmg $R/credit-2103.json 20 > $R/credit-2103.log 2>&1
# reference-2103.json: the same for 12 months with the market's priced need and the Salt price reference parts.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-credit-20261120/probe.mts $M/world-2103.fmg $R/reference-2103.json 12 > $R/reference-2103.log 2>&1
# credit7-2103.json: saltCreditMonths 7 (docs/plan/salt-credit-reserve.md), 36 months.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-credit-20261120/probe.mts $M/world-2103.fmg $R/credit7-2103.json 36 > $R/credit7-2103.log 2>&1
# credit7-season-2103.json: the price probe of salt-iron-price-20261120.md on the same run settings, for its salt_season.py.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/credit7-season-2103.json 36 > $R/credit7-season-2103.log 2>&1
# reserve9-2103.json / reserve9-season-2103.json: the same with saltReserveMonths 9 (salt-credit-reserve.md §6).
FMG_SETTINGS='{"saltReserveMonths":9}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-credit-20261120/probe.mts $M/world-2103.fmg $R/reserve9-2103.json 36 > $R/reserve9-2103.log 2>&1
FMG_SETTINGS='{"saltReserveMonths":9}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/salt-iron-price-20261120/probe.mts $M/world-2103.fmg $R/reserve9-season-2103.json 36 > $R/reserve9-season-2103.log 2>&1
