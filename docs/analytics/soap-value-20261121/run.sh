#!/bin/sh
# Soft soap at c.1300 prices (docs/plan/soap-value-1300.md): map 2103, 36 months, peace, no raids,
# default settings. Compare with state-reserve-annual-20261121's annual-2103.json (the code before).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/soap-value-20261121
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/livestock-values-20261120/basket.mts $M/world-2103.fmg $R/soap-2103.json 36 > $R/soap-2103.log 2>&1
