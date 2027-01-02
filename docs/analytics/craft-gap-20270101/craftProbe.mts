// Why the towns' craftsmen are fewer than the sources' (docs/analytics/craft-gap-20270101.md): by month, the labour the
// towns spend on each good and the lots made, the craft labour by guild (services included), the output multiplier and
// the tool stock the workshops feel, the townspeople and countrypeople, and who takes each good.
// Changes nothing but the settings in FMG_SETTINGS (JSON). Usage: npx tsx <this> <map.fmg> <out.json> <months>
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getCraftDomainEmploymentRecords } from "../../../src/extensions/economy/context/knowledge";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { laborPointsForLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { GOOD_MEASURES } from "../../../src/extensions/economy/generators/goodMeasureCatalog";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getGuildBonus } from "../../../src/extensions/economy/generators/guildKnowledge";
import { getMarketBuyerFactor } from "../../../src/extensions/economy/generators/footwearDemand";
import { setBurgProductionEndObserver, setManufactureCapObserver } from "../../../src/extensions/economy/generators/production/productionObservers";
import { getFeltTownToolStock, getTownToolOutputMultiplier } from "../../../src/extensions/economy/generators/townToolStock";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const world = getWorldContext(), rate = world.populationRate;
const names = new Map(getGoods().map(g => [g.i, g.name]));
let goods: Record<string, number[]> = {}, village = 0, workshops = 0;
setManufactureCapObserver(e => {
  if (!(e.made > 0)) return;
  const row = (goods[names.get(e.goodId)!] ??= [0, 0]);
  row[0] += e.made; row[1] += e.made * e.laborPerLot;
});
setBurgProductionEndObserver(e => { village += e.villageShoemakerUsed; workshops += e.used; });
const out: any[] = [];
for (let month = 1; month <= Number(months); month++) {
  goods = {}; village = 0; workshops = 0;
  await advanceWorld(host, { months: 1 });
  const burgs = (world.pack.burgs as any[]).filter(b => b?.i && !b.removed);
  const town = burgs.reduce((s, b) => s + b.population, 0);
  let rural = 0;
  for (const c of world.pack.cells.i) if (world.pack.cells.h[c] >= 20) rural += world.pack.cells.pop[c];
  const domains: Record<string, number> = {};
  for (const r of getCraftDomainEmploymentRecords()) domains[r.domain] = (domains[r.domain] ?? 0) + r.workers;
  const weigh = (f: (b: any) => number) => burgs.reduce((s, b) => s + f(b) * b.population, 0) / town;
  const felt = weigh(b => getFeltTownToolStock(b.market, b.state ?? 0));
  const tool = weigh(b => getTownToolOutputMultiplier(getFeltTownToolStock(b.market, b.state ?? 0)));
  const guild = Object.fromEntries(Object.keys(domains).map(d => [d, weigh(b => getGuildBonus(b.i, d as never))]));
  const buyers = weigh(b => getMarketBuyerFactor(getMarkets().find(m => m.i === b.market)));
  out.push({ month, town, rural, goods, village, workshops, domains, felt, tool, guild, buyers });
}
const settings = getMarketSettings() as any;
writeFileSync(output, JSON.stringify({
  rate, months: out,
  lots: Object.fromEntries(getGoods().map(g => [g.name, { kg: GOOD_MEASURES[g.name]?.kg, liters: GOOD_MEASURES[g.name]?.liters, days: (laborPointsForLots(g.name, 1, rate) * rate * 250) / 12 }])),
  settings: Object.fromEntries(Object.entries(settings).filter(([k]) => /Labor|labour|Tool|Pairs|Wardrobe|shoemaker|Share$/i.test(k))),
  balance: getGoodsAnnualBalance({ months: 12 }).rows.map(r => ({ good: r.goodName, groups: r.groups, supply: r.supply, uses: r.uses }))
}));
host.dispose();
