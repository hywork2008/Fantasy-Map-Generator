#!/bin/sh
# Rural goods bought up to the market's demand and paid at the farmgate
# (docs/plan/rural-goods-farmgate-payment.md): map 2103, 36 months, defaults.
# Compare with docs/analytics/raw/staple-price-20261118/normal2-2103.json.
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/rural-goods-20261118
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/paid-2103.json 36 > $R/paid-2103.log 2>&1
# The run above is the final rule (buy all while the price is at or over the value, else cap at the
# months of demand). paid-demandcap-2103.json is the earlier cap-only rule, kept from a run of the
# same command before the price condition was added.
