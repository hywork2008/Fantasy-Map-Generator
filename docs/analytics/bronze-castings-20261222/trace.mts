// Where the Bronze floor stops (docs/analytics/bronze-castings-20261222.md): each month, the towns' Bronze targets
// (the floor, the reserve throttle, what is left unmade), the manufacture attempts on Bronze and why they stopped, and
// the markets' Copper Ingot, Tin Ingot and Bronze stock and price. Usage (repo root): npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/economyContext";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
const id = (name: string) => getGoods().find(g => g.name === name)!.i;
const BRONZE = id("Bronze");
const COPPER = id("Copper Ingot");
const TIN = id("Tin Ingot");

let target = { towns: 0, floor: 0, lots: 0, left: 0 };
const caps = new Map<string, { n: number; made: number; materials: number; labour: number }>();
setBurgProductionEndObserver(event => {
  const t = event.calibratedTargets.get(BRONZE);
  if (!t) return;
  target.towns++;
  target.lots += t[0];
  target.floor += t[1];
  target.left += event.remainingCalibratedLots.get(BRONZE) ?? 0;
});
setManufactureCapObserver(event => {
  if (event.goodId !== BRONZE) return;
  const key = event.reason ?? "made";
  const c = caps.get(key) ?? { n: 0, made: 0, materials: 0, labour: 0 };
  c.n++;
  c.made += event.made;
  c.materials += event.materials;
  c.labour += event.labour;
  caps.set(key, c);
});

for (let month = 1; month <= Number(months); month++) {
  target = { towns: 0, floor: 0, lots: 0, left: 0 };
  caps.clear();
  await advanceWorld(host, { months: 1 });
  const sum = (goodId: number) =>
    getMarkets().reduce((s, m) => s + (m?.goods[goodId]?.stock ?? 0), 0);
  const withCopper = getMarkets().filter(m => (m?.goods[COPPER]?.stock ?? 0) >= 0.09).length;
  console.log(
    JSON.stringify({
      month,
      bronzeTarget: Object.fromEntries(Object.entries(target).map(([k, v]) => [k, Number(v.toFixed(4))])),
      caps: Object.fromEntries([...caps].map(([k, v]) => [k, { n: v.n, made: Number(v.made.toFixed(3)), materials: Number(v.materials.toFixed(3)) }])),
      stock: { copper: Number(sum(COPPER).toFixed(2)), tin: Number(sum(TIN).toFixed(2)), bronze: Number(sum(BRONZE).toFixed(2)) },
      marketsWithCopper: withCopper,
      copperByMarket: getMarkets()
        .filter(m => m)
        .map(m => {
          const g = m.goods[COPPER];
          const b = m.goods[BRONZE];
          return [m.i, Number((m.rawGoodDemand?.[COPPER] ?? 0).toFixed(3)), Number((g?.stock ?? 0).toFixed(2)), Number((g?.price ?? 0).toFixed(1)), Number((b?.price ?? 0).toFixed(1))];
        }),
      markets: getMarkets().length
    })
  );
}
