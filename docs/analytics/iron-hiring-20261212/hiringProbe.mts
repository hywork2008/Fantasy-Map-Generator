// Whether iron mines and smelters cut their crews when the market price falls (docs/plan/iron-supply.md §26.6.1, item 2).
// Each month, for every active iron mine and smelter: its market, its crew (`workers`) against the crew it needs,
// the hiring share a mine's crew target is set by (`getMineHiringShare()`), the price ÷ base value of its ore and
// ingot at the market and at the pithead, and the ingots it holds back. Each month also records the market's Iron
// Ingot and Iron Ore stock and price ÷ base value, so the works can be read against their own market.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import {
  getMineHiringShare,
  getMineHeadPriceRatio,
  getMineRequiredWorkers,
  getMarketPriceRatio,
  getMineHaulageKm
} from "../../../src/extensions/economy/generators/mineOperations";
import { getSmelterRequiredWorkers } from "../../../src/extensions/economy/generators/smelterOperations";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const goodNamed = (name: string) => getGoods().find(good => good.name === name);
const ironOre = goodNamed("Iron Ore");
const ironIngot = goodNamed("Iron Ingot");
const depositsById = () => new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
const ironDepositIds = () =>
  new Set(getMineralDeposits().filter(deposit => deposit.commodities.includes("iron")).map(deposit => deposit.i));

const header = () => ({
  header: true,
  file: input,
  markets: getMarkets()
    .filter(Boolean)
    .map(market => ({ i: market!.i, burg: (getWorldContext() as any).pack.burgs[market!.centerBurgId]?.name })),
  scale: round((getWorldContext() as any).distanceScale ?? 1, 4)
});

const sim = host.simulation as any;
writeFileSync(output, "");
appendFileSync(output, `${JSON.stringify(header())}\n`);
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);

  const deposits = depositsById();
  const iron = ironDepositIds();
  const mines = getMineOperations()
    .filter(mine => mine.active && iron.has(mine.depositId))
    .map(mine => {
      const deposit = deposits.get(mine.depositId)!;
      const haulageKm = getMineHaulageKm(mine, deposit);
      return {
        i: mine.i,
        market: mine.marketId,
        burg: mine.burgId,
        workers: round(mine.workers, 2),
        required: round(getMineRequiredWorkers(deposit), 2),
        hiringShare: round(getMineHiringShare(mine, deposit), 3),
        oreRatioMarket: ironOre ? round(getMarketPriceRatio(mine.marketId, ironOre), 3) : null,
        oreRatioPithead: ironOre ? round(getMineHeadPriceRatio(mine.marketId, ironOre, haulageKm), 3) : null,
        haulageKm: Math.round(haulageKm)
      };
    });
  const smelters = getSmelterOperations()
    .filter(smelter => smelter.active && iron.has(smelter.depositId))
    .map(smelter => ({
      i: smelter.i,
      market: smelter.marketId,
      burg: smelter.burgId,
      workers: round(smelter.workers, 2),
      required: round(getSmelterRequiredWorkers(smelter), 2),
      capacityTons: round(smelter.annualCapacityTons, 1),
      ingotRatioMarket: ironIngot ? round(getMarketPriceRatio(smelter.marketId, ironIngot), 3) : null,
      heldIngots: round(Object.values(smelter.heldIngots ?? {}).reduce((sum, units) => sum + units, 0), 2)
    }));
  const markets: Record<number, Record<string, [number, number]>> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row: Record<string, [number, number]> = {};
    for (const good of [ironOre, ironIngot]) {
      if (!good) continue;
      const entry = market.goods[good.i];
      row[good.name] = [round(entry?.stock ?? 0), round((entry?.price ?? 0) / (good.value || 1), 3)];
    }
    markets[market.i] = row;
  }
  appendFileSync(output, `${JSON.stringify({ month, days, mines, smelters, markets })}\n`);
  console.error(`[hiring] month ${month}`);
}
