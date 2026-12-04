#!/bin/sh
# docs/analytics/settlement-t11-20261204.md: map 2203 nudged by a few coins under the code before (755647528) and after
# (448526e14) settling by the settled month. Run from the root of the repository with two worktrees at those commits
# (node_modules linked from the main checkout, docs/analytics/settlement-wine-20261203/flows.mts copied into each).
#   git worktree add --detach $WT/before 755647528; git worktree add --detach $WT/after 448526e14
WT=${WT:?set WT to the folder holding the before/ and after/ worktrees}
ROOT=$(pwd)
R=$ROOT/docs/analytics/raw/settlement-t11-20261204
M=$ROOT/docs/analytics/raw/sheep-birth-20261130/maps/s2203-k2.8-opt2/world-2203.fmg
S='{"harvestVariability":0,"sheepPerRuralPerson":2.8,"sheepTargetRange":"province","horsePastureFeedShare":0.6,"woolExport":"barterAndCoin","byproductExport":"staple"}'
mkdir -p $R
run() { # code nudge
  (cd $WT/$1 && FMG_SETTINGS="$S" FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off FMG_MARKET_GOODS=Wine,Barrels,Grapes \
    FMG_NUDGE=$2 NODE_OPTIONS=--max-old-space-size=3072 \
    npx tsx docs/analytics/settlement-wine-20261203/flows.mts $M $R/$1-n$2-2203.json 25 > $R/$1-n$2-2203.log 2>&1) &
}
# Four at a time (M4, about 1.6-2.6 GB each, about 40 minutes for 25 months).
for N in 10 -10 100 -100; do run before $N; done
wait
for N in 10 -10 30 -30; do run after $N; done
wait
