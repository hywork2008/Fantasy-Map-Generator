#!/bin/bash
# Nails waits (docs/plan/arms-stockpile.md §9.8): 36 months on 2103 (markets 4, 18) and 2104 (markets 22, 3),
# conditions as I12. $1 = tree to run in, $2 = output prefix (absolute), $3 = maps dir (absolute).
set -u
tree=$1; out=$2; maps=$3
cd "$tree"
for run in "2103 4,18" "2104 22,3"; do
  set -- $run
  ( start=$(date +%s)
    FMG_CONFLICT_AUTONOMY=peace NODE_OPTIONS=--max-old-space-size=4096 \
      npx tsx docs/analytics/nails-wait-20261211/nailsWait.mts "$maps/world-$1.fmg" "$out-$1.jsonl" 36 "$2" 2> "$out-$1.log"
    echo "$(basename $out)-$1 exit=$? $(( $(date +%s) - start ))s" >> "$(dirname $out)/times.txt" ) &
done
wait
