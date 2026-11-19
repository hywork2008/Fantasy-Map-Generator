#!/bin/sh
# Households buy the wool and linen parts of their wardrobes from their own fibre (docs/plan/wardrobe-fibre-mix.md §12):
# map 2103, defaults. Compare with docs/analytics/raw/wool-chain-prices-20261119/. compare.py: ../wool-chain-prices-20261119/compare.py
# buying-only-2103.json: after keeping only the buying rules (§12, 2026-11-19).
M=docs/analytics/raw/state-reserve-20261117/maps
R=docs/analytics/raw/wardrobe-fibre-buying-20261119
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/fibre-buying-2103.json 36 > $R/fibre-buying-2103.log 2>&1
FMG_SETTINGS='{}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/household-basket-20261116/basket.mts $M/world-2103.fmg $R/buying-only-2103.json 36 > $R/buying-only-2103.log 2>&1
