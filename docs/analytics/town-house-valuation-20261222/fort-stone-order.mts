// Forts valued below the same fort with all its stone on the spot, at the old and the new daily wage
// (docs/analytics/town-house-valuation-20261222.md). Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { CASTLE_LABOR_SHARE_OF_TOTAL, evaluatePhysicalBill } from "../../../src/buildings/materials/valuation";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { evaluateFort, getFortSourcing } from "../../../src/extensions/economy/generators/fortValuation";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const bytes = readFileSync(process.argv[2]);
await loadWorld(createNodeSimulationHost(), new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const { pack } = getWorldContext() as any;
const total = (r: any, wage: number) => {
  const labor = r.laborPersonDays * wage;
  return Math.max(r.materialsValueSp + r.siteHaulageValueSp + labor, labor / CASTLE_LABOR_SHARE_OF_TOTAL);
};
const rows = pack.burgs
  .filter((b: any) => b.i && !b.removed && b.group === "fort")
  .map((b: any) => {
    const own = evaluateFort(b)!;
    const src = getFortSourcing(b.cell, Boolean(b.waterAccess?.sea || b.waterAccess?.lake));
    const onSpot = evaluatePhysicalBill(own.physical, {
      profile: "castle-site-sourced",
      siteSourcedShare: { stone: 1, lime: 1, wood: src.forestShare }
    });
    const ratio = (wage: number) => total(own, wage) / total(onSpot, wage);
    return { share: src.stoneShare, km: src.stoneRoadKm ?? -1, old: ratio(0.018), now: ratio(2.7 / 123) };
  });
const low = rows.filter((r: any) => r.share < 0.999);
const below = (key: "old" | "now") => low.filter((r: any) => r[key] < 0.999);
const mid = (l: number[]) => +l.toSorted((a, b) => a - b)[l.length >> 1]?.toFixed(3);
console.log(
  JSON.stringify({
    map: process.argv[2].split("/").pop(), forts: rows.length, partStone: low.length,
    belowOld: below("old").length, belowNow: below("now").length,
    medianOld: mid(low.map((r: any) => r.old)), medianNow: mid(low.map((r: any) => r.now)),
    minNow: Math.min(...low.map((r: any) => r.now)).toFixed(3),
    kmBelowNow: below("now").map((r: any) => Math.round(r.km)).sort((a: number, b: number) => a - b),
    kmMedian: mid(low.map((r: any) => r.km))
  })
);
process.exit(0);
