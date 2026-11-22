#!/bin/sh
# After town-household-reserve.md and wool-domestic-trade.md (urbanHouseholdReserveMonths 3,
# woolExportDomesticMonths 12, domesticTradeToll 0.02): map 2103, 36 months, peace, no raids, defaults.
# Compare with tallow-supply-20261121's price-2103.json (basket) and base-2103.json (probe).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/town-blankets-20261121
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/after-2103.json 36 > $R/after-2103.log 2>&1
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=1536 npx tsx docs/analytics/town-blankets-20261121/probe.mts $M/world-2103.fmg $R/after-probe-2103.json 36 > $R/after-probe-2103.log 2>&1
