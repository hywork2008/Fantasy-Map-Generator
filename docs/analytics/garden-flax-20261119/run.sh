#!/bin/sh
# Garden flax for the farm families' own linen (docs/plan/garden-flax-hemp.md): map 2103, 36 months,
# defaults. Compare with docs/analytics/raw/rural-goods-20261118/newcrop-2103.json (no garden flax).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/garden-flax-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/garden-first-2103.json 36 > $R/garden-first-2103.log 2>&1
# The run above is the first rule (garden flax not stored, and recorded as a recipe draw on the market).
# garden-first-2103.json keeps it. The rule below holds a year's garden flax and records no flax flow.
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/garden-store-2103.json 36 > $R/garden-store-2103.log 2>&1
# Home textile work: reserved workers, adults after farm work, capacity and use (labor.mts), 12 months.
env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/garden-flax-20261119/labor.mts $M/world-2103.fmg $R/labor-2103.json 12 > $R/labor-2103.log 2>&1
