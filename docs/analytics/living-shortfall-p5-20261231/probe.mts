/**
 * P5 of docs/plan/living-shortfall-penalties.md, the P3 probe with the work of each town (labour points: what its
 * workshops could give and gave, its market labour force and the part of it with no work): for every town and month, the deaths by reason, the household money in
 * and out by channel, what the needs of life cost, and what was got of them. JSONL: a header, then one line a month.
 *
 *   FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/living-shortfall-p5-20261231/probe.mts \
 *     --out <dir> <maps>
 *
 * The deaths of cold are also given as coldFuel and coldTextiles: the part an unheated town with a full set would have
 * had, and the rest. FMG_SETTINGS: market settings as JSON.
 *
 * The part of the map's file name before the seed picks the case, so that one call runs them all; link the maps under
 * these names: `world-onbad-2101.fmg` has the work lost to hunger and cold and the bad year, `offbad` the bad year
 * without it, `on` and `off` the normal years; `onbad2` and `offbad2` have a second bad year after the first.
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
import { getBurgAverageMonthlyFuelCost, setTownColdObserver, type TownColdEvent } from "../../../src/extensions/economy/generators/heating";
import { getStapleFoodGood } from "../../../src/extensions/economy/generators/stapleFood";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { getBasicWorkersBreakdownByBurg } from "../../../src/extensions/economy/generators/craftWorkforce";
import { setBurgProductionEndObserver } from "../../../src/extensions/economy/generators/production/productionObservers";
import { getHarvestWeatherFactor } from "../../../src/extensions/economy/context/agriculture";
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
const [, loss, bad] = basename(input).match(/^world-(on|off)(bad2?)?-/) ?? [];
const lossOff = loss === "off" ? { hungerWorkLoss: 0, coldWorkLoss: 0 } : {};
setMarketSettings({ harvestVariability: 0, ...lossOff, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });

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
const coldOf = new Map<number, TownColdEvent>();
setTownColdObserver(event => coldOf.set(event.burgId, event));
setTownVitalObserver((burgId, reason, people) => {
  add(vital, burgId, reason, people);
  if (reason !== "cold") return;
  // Deaths follow the exposure of the last settlement in proportion.
  const cold = coldOf.get(burgId);
  if (!cold) return;
  const lack = cold.fuel + (1 - cold.fuel) * (1 - (1 - cold.blankets) * (1 - cold.clothes));
  add(vital, burgId, "coldFuel", lack > 0 ? (people * cold.fuel) / lack : people);
  add(vital, burgId, "coldTextiles", lack > 0 ? people * (1 - cold.fuel / lack) : 0);
});

const craft = new Map<number, [number, number]>();
setBurgProductionEndObserver(({ burgId, workforce, used }) => craft.set(burgId, [workforce, used]));

const meanHarvest = () => {
  const factor = getHarvestWeatherFactor();
  const { i: cells, h } = getWorldContext().pack.cells;
  let sum = 0;
  let land = 0;
  for (const cell of cells) {
    if (h[cell] < 20) continue;
    sum += factor[cell] ?? 1;
    land++;
  }
  return sum / land;
};

const COLUMNS = ["id", "people", "children", "adults", "elders", "temperature", "purse", "treasury", "foodBill", "fuelBill", "clothesBill", "blanketBill", "foodNeed", "foodEaten", "foodSecurity", "coldExposure", "waterSecurity", "clothesNeed", "clothesGot", "blanketNeed", "blanketGot", "market", "fuelStock", "heldBlankets", "heldClothes", "coldness", "bodyReserve", "craftForce", "craftUsed", "labourForce", "idle"];
writeFileSync(output, `${JSON.stringify({ map: basename(input), columns: COLUMNS, harvest: bad ? "70" : (process.env.FMG_HARVEST ?? "100"), coldRate: getMarketSettings().coldElderDeathRate })}\n`);

const cheapest = (market: ReturnType<typeof getMarkets>[number], names: ReadonlySet<string>) => {
  const prices = getGoods()
    .filter(good => names.has(good.name) && (market.goods[good.i]?.price ?? 0) > 0)
    .map(good => market.goods[good.i].price);
  return prices.length ? Math.min(...prices) : 0;
};
const BLANKETS = new Set(["Wool Blankets"]);

const harvest = bad ? 70 : Number(process.env.FMG_HARVEST ?? 100);
for (let month = 1; month <= Number(monthsArg); month++) {
  // Every map starts in January and the year's harvest weather settles in January: the pin waits for month 13 (or 25).
  if ((month === 12 || (month === 24 && bad === "bad2")) && harvest < 100)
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
  const basic = getBasicWorkersBreakdownByBurg(world.pack.burgs);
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
      const work = getBurgEmploymentComposition(burg.i, basic);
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
          fuelStock,
          burg.householdTextiles?.blankets ?? 1,
          burg.householdTextiles?.clothes ?? 1,
          coldOf.get(burg.i)?.coldness ?? 0,
          burg.bodyReserve ?? 1,
          ...(craft.get(burg.i) ?? [0, 0]),
          work?.marketLaborForce ?? 0,
          work?.residual ?? 0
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
      townless: rounded(townless),
      // What the year's weather left of the harvest, over the land cells: 1 in a normal year.
      harvest: round(meanHarvest())
    })}\n`
  );
  vital = new Map();
  money = new Map();
  townless = {};
  console.log(`month ${month}`);
}
process.exit(0);
