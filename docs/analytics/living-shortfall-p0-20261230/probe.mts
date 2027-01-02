/**
 * P0 of docs/plan/living-shortfall-penalties.md: for every town and month, the deaths by reason, the household money in
 * and out by channel, what the needs of life cost, and what was got of them. JSONL: a header, then one line a month.
 *
 *   FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/living-shortfall-p0-20261230/probe.mts \
 *     --out <dir> <maps>
 *
 * FMG_HARVEST: percent of the normal harvest in every state in the second year (months 13-24), a bad year made on
 * purpose with the debug disaster pins (default 100, no change).
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getBurgMonthlyFoodBill } from "../../../src/extensions/economy/generators/burgFoodNeed";
import { getHouseholdWealth, setHouseholdWealthFlowObserver } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { type DebugDisasterPin, setDebugDisasterPins } from "../../../src/extensions/economy/generators/climateDisasters";
import { getBurgAverageMonthlyFuelCost } from "../../../src/extensions/economy/generators/heating";
import { getStapleFoodGood } from "../../../src/extensions/economy/generators/stapleFood";
import { HOUSEHOLD_GARMENT_NAMES } from "../../../src/extensions/economy/generators/textileRecipeContracts";
import { setTownVitalObserver } from "../../../src/generators/townVitalObserver";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const simulation = host.simulation as unknown as { worldSettings?: Record<string, string> };
simulation.worldSettings = { ...simulation.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });

const round = (value: number) => Number((Number.isFinite(value) ? value : 0).toPrecision(5));
type Sums = Record<string, number>;
const add = (map: Map<number, Sums>, id: number, key: string, amount: number) => {
  const row = map.get(id) ?? {};
  row[key] = (row[key] ?? 0) + amount;
  map.set(id, row);
};
const rounded = (row: Sums | undefined) => Object.fromEntries(Object.entries(row ?? {}).map(([k, v]) => [k, round(v)]));

let vital = new Map<number, Sums>();
let money = new Map<number, Sums>();
/** Household cash posted without a town (written past credit/debitHouseholdWealth), by channel. */
let townless: Sums = {};
// setUrbanHouseholdCash posts the channel to the money ledger, then the wallet observer names the town.
let pending: { channel: string; delta: number } | null = null;
const flushPending = () => {
  if (pending) townless[pending.channel] = (townless[pending.channel] ?? 0) + pending.delta;
  pending = null;
};
addMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "urbanHousehold") return;
    flushPending();
    pending = { channel, delta };
  }
});
setHouseholdWealthFlowObserver((burgId, amount) => {
  if (!pending) throw new Error("A wallet moved without a ledger post");
  add(money, burgId, `${amount >= 0 ? "+" : "-"}${pending.channel}`, amount);
  pending = null;
});
setTownVitalObserver((burgId, reason, people) => add(vital, burgId, reason, people));

const COLUMNS = ["id", "people", "children", "adults", "elders", "temperature", "purse", "treasury", "foodBill", "fuelBill", "clothesBill", "blanketBill", "foodNeed", "foodEaten", "foodSecurity", "coldExposure", "waterSecurity", "clothesNeed", "clothesGot", "blanketNeed", "blanketGot", "market", "fuelStock"];
writeFileSync(output, `${JSON.stringify({ map: basename(input), columns: COLUMNS, harvest: process.env.FMG_HARVEST ?? "100", coldRate: getMarketSettings().coldElderDeathRate })}\n`);

const cheapest = (market: ReturnType<typeof getMarkets>[number], names: ReadonlySet<string>) => {
  const prices = getGoods()
    .filter(good => names.has(good.name) && (market.goods[good.i]?.price ?? 0) > 0)
    .map(good => market.goods[good.i].price);
  return prices.length ? Math.min(...prices) : 0;
};
const BLANKETS = new Set(["Wool Blankets"]);

const harvest = Number(process.env.FMG_HARVEST ?? 100);
for (let month = 1; month <= Number(monthsArg); month++) {
  // Every map starts in January and the year's harvest weather settles in January: the pin waits for month 13.
  if (month === 12 && harvest < 100)
    setDebugDisasterPins(
      getWorldContext()
        .pack.states.filter(state => state?.i && !state.removed)
        // Without a stage the state's own rule sets it from the shortfall.
        .map(state => ({ stateId: state.i, kind: "wetHarvest", shortfall: 1 - harvest / 100, once: true }) as DebugDisasterPin)
    );
  await advanceWorld(host, { months: 1 });
  flushPending();
  const world = getWorldContext();
  const scale = world.populationRate * world.urbanization;
  const breadShare = getMarketSettings().townBreadDietShare;
  const rows: number[][] = [];
  for (const market of getMarkets().filter(Boolean)) {
    const got = new Map<number, number[]>();
    for (const [at, ledger] of [[0, market.textileLedger], [2, market.blanketLedger]] as const)
      for (const buyer of ledger?.settlementDiagnostics?.buyers ?? []) {
        if (buyer.burgId === null) continue;
        const row = got.get(buyer.burgId) ?? [0, 0, 0, 0];
        row[at] += buyer.need;
        row[at + 1] += buyer.supplied;
        got.set(buyer.burgId, row);
      }
    const clothesPrice = cheapest(market, HOUSEHOLD_GARMENT_NAMES);
    const staple = getStapleFoodGood();
    const staplePrice = staple ? (market.goods[staple.i]?.price ?? 0) : 0;
    /** Wood and Peat left after the month, in the market's units: none left means the cold is not for want of money. */
    const fuelStock = getGoods()
      .filter(good => good.name === "Wood" || good.name === "Peat")
      .reduce((sum, good) => sum + (market.goods[good.i]?.stock ?? 0), 0);
    const blanketPrice = cheapest(market, BLANKETS);
    for (const burg of world.pack.burgs) {
      if (!burg?.i || burg.removed || burg.market !== market.i) continue;
      const d = burg.demographics;
      const cloth = got.get(burg.i) ?? [0, 0, 0, 0];
      const diet = market.foodLedger?.monthlyConsumption?.dietByBurg?.[burg.i];
      const foodBill = getBurgMonthlyFoodBill(burg, market);
      rows.push(
        [
          burg.i,
          (burg.population ?? 0) * scale,
          (d?.children ?? 0) * scale,
          ((d?.maleAdults ?? 0) + (d?.femaleAdults ?? 0)) * scale,
          (d?.elders ?? 0) * scale,
          world.grid.cells.seasonalTemp?.[world.pack.cells.g[burg.cell]] ?? Number.NaN,
          getHouseholdWealth(burg.i),
          burg.treasury ?? 0,
          foodBill,
          getBurgAverageMonthlyFuelCost(burg, market),
          cloth[0] * clothesPrice,
          cloth[2] * blanketPrice,
          // A region that eats no bread (Japan) records no bread wanted: the bill at the staple's price instead.
          diet && breadShare > 0 ? diet.breadWanted / breadShare : staplePrice > 0 ? foodBill / staplePrice : 0,
          diet ? diet.millBread + diet.quernBread + diet.pottage : 0,
          burg.foodSecurity ?? 1,
          burg.coldExposure ?? 0,
          burg.waterSecurity ?? 50,
          ...cloth,
          market.i,
          fuelStock
        ].map(round)
      );
    }
  }
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendarMonth: host.simulation.currentMonth,
      rows,
      vital: Object.fromEntries([...vital].map(([id, row]) => [id, rounded(row)])),
      money: Object.fromEntries([...money].map(([id, row]) => [id, rounded(row)])),
      townless: rounded(townless)
    })}\n`
  );
  vital = new Map();
  money = new Map();
  townless = {};
  console.log(`month ${month}`);
}
process.exit(0);
