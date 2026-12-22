// Settlement value of the towns, forts and states of a map (docs/analytics/town-house-valuation-20261222.md).
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getBurgSettlementValue, getStateSettlementValue } from "../../../src/extensions/economy/generators/settlementValuation";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const bytes = readFileSync(process.argv[2]);
await loadWorld(createNodeSimulationHost(), new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const { pack } = getWorldContext() as any;
const burgs = pack.burgs.filter((b: any) => b.i && !b.removed);
const values = (fort: boolean) =>
  burgs.filter((b: any) => (b.group === "fort") === fort).map((b: any) => getBurgSettlementValue(b.i)).filter(Boolean);
const spread = (list: number[]) => {
  const s = list.toSorted((a, b) => a - b);
  return [s[0], s[s.length >> 1], s[s.length - 1]];
};
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const towns = values(false);
const forts = values(true);
const dwellings = sum(towns.map((v: any) => v.dwellingStock));
console.log(
  JSON.stringify({
    map: process.argv[2].split("/").pop(),
    towns: towns.length,
    dwellings: Math.round(dwellings),
    unitCostMean: +(sum(towns.map((v: any) => v.housingValue)) / dwellings).toFixed(3),
    unitCostSpread: spread(towns.map((v: any) => v.unitCost)),
    townSpread: spread(towns.map((v: any) => v.total)),
    townHousing: Math.round(sum(towns.map((v: any) => v.housingValue))),
    townTotal: Math.round(sum(towns.map((v: any) => v.total))),
    forts: forts.length,
    fortSpread: spread(forts.map((v: any) => v.total)),
    fortTotal: Math.round(sum(forts.map((v: any) => v.total))),
    states: Math.round(sum(pack.states.filter((s: any) => s.i && !s.removed).map((s: any) => getStateSettlementValue(s.i))))
  })
);
process.exit(0);
