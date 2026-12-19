// docs/plan/labor-per-good.md §11 N5: laborProbe.mts (labor-l2-20261217) plus, per market, the families' wool and
// wardrobe shortfalls, and after the last month the world's annual balance of the wool, linen and leather goods.
// Market rows: { m, lu: laborUsed, lc: laborCapacity, g: garments, bl: blankets, pg: garments from bought cloth,
//   pb: blankets from bought cloth, lg: linen garments, wn: woolNeedLots, ws: woolShortLots, gn: garment need,
//   bn: blanket need, gu: garments unmet after home, bu: blankets unmet after home, hk: homeWoolStock,
//   wst: wool stock, wpr: wool price over value, rp: {product:primary: count} of the home routes }.
// The last line: { months, balance: [{ good, groups, entries, supply, uses, unused, stockChange }] }.
// Below, the L2 probe's notes. L1 probe plus `vu`, the village shoemakers' labour points: craftGapProbe.mts
// (town-craft-gap-20261215) plus, each month and market, the farm households' home textile work.
// Below, the original probe's notes. Why the towns' workshops use a tenth of their craft workforce (docs/plan/town-employment-and-poor.md E2). Each
// month, per town: the craft workforce and the points the worker loop used; the craft work done outside the loop
// (`recordServiceEmployment`, by domain); the urban table's expected workers by craft; and, per good, the
// calibrated target the month began with (the floor before the reserve, the reserve factor, the orders), what was
// made and the labour it took, and what capped each manufacture (`setManufactureCapObserver`); and the planning and
// execution diagnostics (why a good was not made).
// Rows: { month, towns: [{ b: burgId, p: population, wf: workforce, u: used, t0: treasury at start, cr: credit drawn,
//   t1: treasury at end, hw: household wealth, sv: {domain: points}, ex: {pool: points},
//   g: [[goodId, startLots, floorLots, reserve, orderedLots, remainingLots, madeLots, madeLabor, nominalLaborPerLot,
//        attempts, {cap: count}]], d: [[stage, goodId, constraints, count]] }] }.
// Goods without a calibrated target have startLots, floorLots, reserve, orderedLots and remainingLots null.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { laborPointsForLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import {
  type BurgProductionEndEvent,
  type ManufactureCapEvent,
  ProductionModule,
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { Goods } from "../../../src/extensions/economy/generators/goods-generator";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 4) =>
  Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null;
const near = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && a <= b * 1.01 + 1e-6;

/** What capped a manufacture: its failure, or the smallest of the caps it reached. */
function bindingCap(event: ManufactureCapEvent): string {
  if (event.reason) return `fail:${event.reason}`;
  const first = Math.min(event.labour, event.target, event.funds);
  if (event.made >= first * 0.99) {
    if (near(event.labour, first)) return "labour";
    if (near(event.target, first)) return "recipe";
    return "funds";
  }
  if (Number.isFinite(event.materials) && event.made >= event.materials * 0.99) return "materialsOrHeadroom";
  return "freshCost";
}

type GoodRow = { lots: number; labor: number; attempts: number; caps: Record<string, number> };
let manufactures = new Map<number, Map<number, GoodRow>>();
setManufactureCapObserver(event => {
  let byGood = manufactures.get(event.burgId);
  if (!byGood) manufactures.set(event.burgId, (byGood = new Map()));
  let row = byGood.get(event.goodId);
  if (!row) byGood.set(event.goodId, (row = { lots: 0, labor: 0, attempts: 0, caps: {} }));
  row.attempts++;
  if (event.made > 0) {
    row.lots += event.made;
    row.labor += event.made * event.laborPerLot;
  }
  const cap = bindingCap(event);
  row.caps[cap] = (row.caps[cap] ?? 0) + 1;
});

let ends = new Map<number, BurgProductionEndEvent>();
let diagnostics = new Map<number, unknown[]>();
setBurgProductionEndObserver(event => {
  ends.set(event.burgId, event);
  diagnostics.set(
    event.burgId,
    (event.diagnostics?.rows ?? [])
      .filter(row => row.stage !== "loop" || row.constraints.length)
      .map(row => [row.stage, row.goodId, row.constraints.join(","), row.count])
  );
});

let services = new Map<number, Record<string, number>>();
const recordServiceEmployment = ProductionModule.prototype.recordServiceEmployment;
ProductionModule.prototype.recordServiceEmployment = function (cycle, burgId, domain, points) {
  if (points > 0) {
    const row = services.get(burgId) ?? {};
    row[domain] = (row[domain] ?? 0) + points;
    services.set(burgId, row);
  }
  return recordServiceEmployment.call(this, cycle, burgId, domain, points);
};

/** How often each home route stopped short, and on what (`homeDiagnostic.routes`). */
function routePrimaries(home: { homeDiagnostic?: { routes: { productGoodId: number; primary: string | null }[] } }) {
  const counts: Record<string, number> = {};
  for (const route of home.homeDiagnostic?.routes ?? []) {
    const key = `${Goods.get(route.productGoodId)?.name ?? route.productGoodId}:${route.primary ?? "met"}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

const BALANCE_GOODS = new Set([
  "Wool", "Wool Cloth", "Undyed Wool Cloth", "Cloth", "Wool Garments", "Undyed Wool Garments", "Garments",
  "Wool Blankets", "Flax", "Linen", "Linen Garments", "Leather", "Boots", "Leather Goods"
]);

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
const goodNames: Record<number, string> = {};
for (let month = 1; month <= months; month++) {
  manufactures = new Map();
  ends = new Map();
  diagnostics = new Map();
  services = new Map();
  await advanceWorld(host, { months: 1 });
  const rate = Math.max(1, getWorldContext().populationRate || 1);
  const towns: unknown[] = [];
  for (const burg of getWorldContext().pack.burgs as any[]) {
    if (!burg?.i || burg.removed) continue;
    const end = ends.get(burg.i);
    if (!end) continue;
    const made = manufactures.get(burg.i) ?? new Map<number, GoodRow>();
    const goodIds = new Set<number>([...end.calibratedTargets.keys(), ...made.keys()]);
    const goods: unknown[] = [];
    for (const goodId of goodIds) {
      const target = end.calibratedTargets.get(goodId);
      const row = made.get(goodId);
      if (!row && !(target && target[0] > 1e-6)) continue;
      const name = Goods.get(goodId)?.name ?? String(goodId);
      goodNames[goodId] = name;
      goods.push([
        goodId,
        target ? round(target[0]) : null,
        target ? round(target[1]) : null,
        target ? round(target[2], 3) : null,
        target ? round(target[3]) : null,
        target ? round(end.remainingCalibratedLots.get(goodId) ?? 0) : null,
        round(row?.lots ?? 0),
        round(row?.labor ?? 0, 5),
        round(laborPointsForLots(name, 1, rate), 6),
        row?.attempts ?? 0,
        row?.caps ?? {}
      ]);
    }
    const expected: Record<string, number> = {};
    for (const [pool, points] of end.expectedByPool) if (points > 0) expected[pool] = round(points, 5) ?? 0;
    const service: Record<string, number> = {};
    for (const [domain, points] of Object.entries(services.get(burg.i) ?? {})) service[domain] = round(points, 5) ?? 0;
    towns.push({
      b: burg.i,
      p: round(burg.population || 0),
      wf: round(end.workforce),
      u: round(end.used, 5),
      t0: round(end.treasuryAtStart, 2),
      cr: round(end.creditDrawn, 2),
      t1: round(burg.treasury ?? 0, 2),
      hw: round(getHouseholdWealth(burg.i), 2),
      sv: service,
      // The village shoemakers' labour points (L2); absent before L2.
      vu: round((end as { villageShoemakerUsed?: number }).villageShoemakerUsed ?? 0, 5),
      ex: expected,
      g: goods,
      d: diagnostics.get(burg.i) ?? []
    });
  }
  const wool = getGoods().find(good => good.name === "Wool");
  const homeTextiles = getMarkets().flatMap(market => {
    const home = market.ruralTextileProduction;
    if (!home) return [];
    return [
      {
        m: market.i,
        lu: round(home.laborUsed, 5),
        lc: round(home.laborCapacity, 5),
        g: round(home.garments, 5),
        bl: round(home.blankets, 5),
        pg: round(home.purchasedClothGarments ?? 0, 5),
        pb: round(home.purchasedClothBlankets ?? 0, 5),
        lg: round(home.linenGarments ?? 0, 5),
        wn: round(home.woolNeedLots ?? 0, 5),
        ws: round(home.woolShortLots ?? 0, 5),
        gn: round(home.homeDiagnostic?.garmentNeed ?? 0, 5),
        bn: round(home.homeDiagnostic?.blanketNeed ?? 0, 5),
        gu: round(home.homeDiagnostic?.garmentUnmetAfterHome ?? 0, 5),
        bu: round(home.homeDiagnostic?.blanketUnmetAfterHome ?? 0, 5),
        hk: round(market.homeWoolStock ?? 0, 4),
        wst: wool ? round(market.goods[wool.i]?.stock ?? 0, 4) : null,
        wpr: wool
          ? round((market.goods[wool.i]?.price ?? 0) / Math.max(1e-9, wool.value * getMarketPriceLevel(market)), 3)
          : null,
        rp: routePrimaries(home)
      }
    ];
  });
  appendFileSync(output, `${JSON.stringify({ month, rate, towns, markets: homeTextiles })}\n`);
  console.error(`[craftGap] month ${month}`);
}
const view = getGoodsAnnualBalance({ scope: "world", months: 12 });
const balance = view.rows
  .filter(row => BALANCE_GOODS.has(row.goodName))
  .map(row => ({
    good: row.goodName,
    groups: Object.fromEntries(Object.entries(row.groups).map(([k, v]) => [k, round(v[0], 3)])),
    entries: Object.fromEntries(Object.entries(row.entries).map(([k, v]) => [k, round(v[0], 3)])),
    supply: round(row.supply[0], 3),
    uses: round(row.uses[0], 3),
    unused: round(row.unused[0], 3),
    stockChange: row.stockChange == null ? null : round(row.stockChange, 3)
  }));
appendFileSync(output, `${JSON.stringify({ months: view.months, balance })}\n`);
appendFileSync(output, `${JSON.stringify({ goodNames })}\n`);
setBurgProductionEndObserver(null);
setManufactureCapObserver(null);
process.exit(0);
