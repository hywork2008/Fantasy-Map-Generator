#!/bin/sh
# Normal-weather baseline (docs/analytics/normal-weather-20261128.md): map 2103, 36 months, peace, no raids.
# harvestVariability 0 (normal years), 1 (default) and 2; the three ran at the same time.
M=docs/analytics/raw/dry-yield-20261125/maps
R=docs/analytics/raw/normal-weather-20261128
P=docs/analytics/livestock-values-20261120/basket.mts
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/basket-2103.json 36 > $R/basket-2103.log 2>&1 &
FMG_SETTINGS='{"harvestVariability":1}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/basket-2103-hv1.json 36 > $R/basket-2103-hv1.log 2>&1 &
FMG_SETTINGS='{"harvestVariability":2}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/basket-2103-hv2.json 36 > $R/basket-2103-hv2.log 2>&1 &
wait
python3 docs/analytics/normal-weather-20261128/rows.py docs/analytics/raw/firewood-price-20261120/basket-2103.json $R/basket-2103.json $R/basket-2103-hv1.json $R/basket-2103-hv2.json
for F in $R/basket-2103.json $R/basket-2103-hv1.json $R/basket-2103-hv2.json; do
  python3 docs/analytics/meat-salt-iron-wood-1300-20261120/compare.py $F
done
# fodder-2103.json, fodder-oldmap-2103.json: the hay price around the lords' buying (§6), before the fix; 14 and 6 months.
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/normal-weather-20261128/fodderprobe.mts $M/world-2103.fmg $R/fodder-2103.json 14 > $R/fodder-2103.log 2>&1
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/normal-weather-20261128/fodderprobe.mts docs/analytics/raw/state-reserve-20261117/maps/world-2103.fmg $R/fodder-oldmap-2103.json 6 > $R/fodder-oldmap-2103.log 2>&1
# hayprice-2103.json: hv0 after the hay bought through buyMarketGoods is priced from its stock (§6).
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $M/world-2103.fmg $R/hayprice-2103.json 36 > $R/hayprice-2103.log 2>&1
# hayprice-oldmap-2103.json: the same on the map of the 11-21 calibration, to part the map's change from the code's.
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P docs/analytics/raw/state-reserve-20261117/maps/world-2103.fmg $R/hayprice-oldmap-2103.json 36 > $R/hayprice-oldmap-2103.log 2>&1
# purses-2103.json: the coin of basket.mts totals plus the lords' and parishes' purses, 8 months (§8).
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/normal-weather-20261128/purseprobe.mts $M/world-2103.fmg $R/purses-2103.json 8 > $R/purses-2103.log 2>&1
# profile-bare-2103.json, profile-probe-2103.json: where a month's time goes, without and with basket.mts's observers (§9).
FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/normal-weather-20261128/tickprofile.mts $M/world-2103.fmg $R/profile-bare-2103.json 2 > $R/profile-bare-2103.log 2>&1 &
FMG_PROFILE_PROBE=1 FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx docs/analytics/normal-weather-20261128/tickprofile.mts $M/world-2103.fmg $R/profile-probe-2103.json 2 > $R/profile-probe-2103.log 2>&1 &
wait
# profile-cached-2103.json: the same after the market settings are cached (§9).
# maps/world-210{1,2,3,4}.fmg: four world maps made with the code of 2026-11-28 (§10), one seed per call:
#   npm run fmg:small -- $R/maps --scope world --seed <seed> --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions
# maps-<seed>.json: hv0, 36 months, the four at once.
for s in 2101 2102 2103 2104; do
  FMG_SETTINGS='{"harvestVariability":0}' env FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off NODE_OPTIONS=--max-old-space-size=3072 npx tsx $P $R/maps/world-$s.fmg $R/maps-$s.json 36 > $R/maps-$s.log 2>&1 &
done
wait
