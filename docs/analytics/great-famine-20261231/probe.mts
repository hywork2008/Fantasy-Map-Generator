/**
 * docs/plan/great-famine-mortality.md, the P5 probe of living-shortfall-penalties.md with the countryside added: a famine
 * of years with their own harvests, and what towns and countryside each lost by it. JSONL: a header, then one line a
 * month with
 * - `rows`, `vital`, `money`, `townless`: every town, as in the P5 probe;
 * - `cells`: every countryside cell (CELL_COLUMNS), its people, larder, staple needed and eaten, deaths by reason;
 * - `markets`: every market (MARKET_COLUMNS), its staple price, granary and what country and town paid;
 * - `states`: this year's fled, emigrated and immigrated adults, relief stage;
 * - `queue`: adults on the road, in neither town nor countryside;
 * - `refugees`: the hungry who `left` for a town, `died` there and `returned` this month, and those `there` at its end.
 *
 *   FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/great-famine-20261231/probe.mts \
 *     --out <dir> --months 72 <maps>
 *
 * The map's file name picks the harvests of years 2, 3 and 4 in every state (percent of normal), made with the debug
 * disaster pins; link the maps under these names: `world-famine-2101.fmg` 60, 40, 90; `world-mild-2101.fmg` 75, 53, 90;
 * `world-one-2101.fmg` 70 in year 2 alone; `world-normal-2101.fmg` none. FMG_HARVESTS ("70,70") overrides them, FMG_SETTINGS gives market settings as JSON,
 * FMG_STRUCK_NORTH_OF a latitude south of which harvests stay normal.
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
import { setFamineRefugeeObserver } from "../../../src/extensions/economy/generators/famineRefugees";
import { setBurgProductionEndObserver } from "../../../src/extensions/economy/generators/production/productionObservers";
import { getHarvestWeatherFactor, getRuralBodyReserve, getRuralPoorBodyReserve } from "../../../src/extensions/economy/context/agriculture";
import { HOUSEHOLD_GARMENT_NAMES } from "../../../src/extensions/economy/generators/textileRecipeContracts";
import { getRuralHouseholdFoodStock } from "../../../src/extensions/economy/economyContext";
import { getFamineRefugees, getMobileAdultCohorts } from "../../../src/extensions/economy/context/population";
import { type RuralFoodEvent, setRuralFoodObserver } from "../../../src/extensions/economy/generators/ruralFoodObserver";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/ruralHouseholdWealth";
import { setRuralVitalObserver } from "../../../src/generators/ruralVitalObserver";
import { getCellSubsistenceCapacity } from "../../../src/generators/subsistenceCapacity";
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
const CASES: Record<string, number[]> = { normal: [], one: [70], famine: [60, 40, 90], mild: [75, 53, 90] };
const [, name] = basename(input).match(/^world-([a-z]+)-/) ?? [];
const harvests = process.env.FMG_HARVESTS ? process.env.FMG_HARVESTS.split(",").map(Number) : CASES[name];
if (!harvests) throw new Error(`No harvests known for ${basename(input)}`);
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });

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

let ruralVital = new Map<number, Sums>();
setRuralVitalObserver((cellId, reason, people) => add(ruralVital, cellId, reason, people));
let ruralFood = new Map<number, RuralFoodEvent>();
setRuralFoodObserver(event => ruralFood.set(event.cellId, event));

/** This month's famine refugees by what became of them, headcounts. */
let refugees: Sums = {};
setFamineRefugeeObserver(({ event, people }) => (refugees[event] = (refugees[event] ?? 0) + people));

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

const COLUMNS = ["id", "people", "children", "adults", "elders", "temperature", "purse", "treasury", "foodBill", "fuelBill", "clothesBill", "blanketBill", "foodNeed", "foodEaten", "foodSecurity", "coldExposure", "waterSecurity", "clothesNeed", "clothesGot", "blanketNeed", "blanketGot", "market", "fuelStock", "heldBlankets", "heldClothes", "coldness", "bodyReserve", "craftForce", "craftUsed", "labourForce", "idle", "poorReserve"];
const CELL_COLUMNS = ["id", "market", "state", "people", "children", "elders", "capacity", "needed", "fromLarder", "fromMarket", "larder", "age", "childhood", "crowding", "birth", "moved", "hunger", "childhoodWeak", "alms", "landedReserve", "poorReserve"];
const MARKET_COLUMNS = ["id", "price", "basePrice", "granary", "ruralPurse", "ruralNeed", "ruralFromMarket", "ruralPaid", "urbanNeed", "urbanSupplied", "urbanBudgetGap", "urbanStockGap", "churchAlms", "townRelief", "ruralAlms", "ruralBudgetGap"];
/** With FMG_STRUCK_NORTH_OF (a latitude) only the States whose capital lies north of it have the bad harvests. */
const struck = (() => {
  const { pack, mapCoordinates, graphHeight } = getWorldContext();
  const line = Number(process.env.FMG_STRUCK_NORTH_OF ?? -90);
  const { latN = 0, latS = 0 } = mapCoordinates ?? {};
  return pack.states
    .filter(state => state?.i && !state.removed)
    .filter(state => latN - ((pack.burgs[state.capital]?.y ?? graphHeight) / graphHeight) * (latN - latS) >= line)
    .map(state => state.i);
})();
if (!struck.length) throw new Error("No State lies in the struck region");
const struckTowns = getWorldContext().pack.burgs.filter(burg => burg?.i && !burg.removed && struck.includes(burg.state ?? 0)).map(burg => burg.i);
writeFileSync(output, `${JSON.stringify({ map: basename(input), struck, struckTowns, columns: COLUMNS, cellColumns: CELL_COLUMNS, marketColumns: MARKET_COLUMNS, harvests, settings: getMarketSettings() })}\n`);

const cheapest = (market: ReturnType<typeof getMarkets>[number], names: ReadonlySet<string>) => {
  const prices = getGoods()
    .filter(good => names.has(good.name) && (market.goods[good.i]?.price ?? 0) > 0)
    .map(good => market.goods[good.i].price);
  return prices.length ? Math.min(...prices) : 0;
};
const BLANKETS = new Set(["Wool Blankets"]);

for (let month = 1; month <= Number(monthsArg); month++) {
  // Every map starts in January and the year's harvest weather settles in January: the pins of a year wait for it.
  const harvest = month % 12 === 0 ? harvests[month / 12 - 1] : undefined;
  if (harvest !== undefined)
    setDebugDisasterPins(
      getWorldContext()
        .pack.states.filter(state => struck.includes(state?.i) && !state.removed)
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
          work?.residual ?? 0,
          burg.poorBodyReserve ?? burg.bodyReserve ?? 1
        ].map(round)
      );
    }
  }
  const { cells, states } = world.pack;
  const rate = world.populationRate;
  const larders = getRuralHouseholdFoodStock();
  const cellRows: number[][] = [];
  for (const id of cells.i) {
    if (cells.h[id] < 20 || !(cells.pop[id] > 0 || ruralVital.has(id))) continue;
    const food = ruralFood.get(id);
    const lost = ruralVital.get(id);
    cellRows.push(
      [
        id, food?.marketId ?? 0, cells.state[id], cells.pop[id] * rate, cells.children[id] * rate, cells.elders[id] * rate,
        getCellSubsistenceCapacity(cells, id) * rate, food?.needed ?? 0, food?.fromHousehold ?? 0, food?.fromMarket ?? 0,
        larders[id] ?? 0, lost?.age ?? 0, lost?.childhood ?? 0, lost?.crowding ?? 0, lost?.birth ?? 0, lost?.moved ?? 0,
        lost?.hunger ?? 0, lost?.childhoodWeak ?? 0, food?.alms ?? 0, getRuralBodyReserve()[id] ?? 1, getRuralPoorBodyReserve()[id] ?? 1
      ].map(round)
    );
  }
  const marketRows = getMarkets().filter(Boolean).map(market => {
    const ledger = market.foodLedger;
    const eaten = ledger?.monthlyConsumption;
    const staple = getStapleFoodGood();
    return [
      market.i, staple ? (market.goods[staple.i]?.price ?? 0) : 0, ledger?.staplePriceTerms?.base ?? 0,
      ledger ? ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0) : 0,
      getRuralHouseholdWealth(market), eaten?.ruralNeed ?? 0, eaten?.ruralFromMarket ?? 0, eaten?.ruralPaid ?? 0,
      eaten?.urbanNeed ?? 0, eaten?.urbanSupplied ?? 0, eaten?.urbanBudgetGap ?? 0, eaten?.urbanStockGap ?? 0,
      eaten?.churchAlms ?? 0, eaten?.townRelief ?? 0, eaten?.ruralAlms ?? 0, eaten?.ruralBudgetGap ?? 0
    ].map(round);
  });
  const adults = (cohorts: { maleAdults: number; femaleAdults: number }[]) =>
    round(cohorts.reduce((sum, each) => sum + each.maleAdults + each.femaleAdults, 0) * rate);
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendarMonth: host.simulation.currentMonth,
      rows,
      cells: cellRows,
      markets: marketRows,
      states: states.filter(state => state?.i && !state.removed).map(state => ({
        id: state.i, stage: state.droughtStage ?? "calm",
        ...(state.emigration ? { year: state.emigration.year, fled: round(state.emigration.fled * rate), out: round(state.emigration.out * rate), in: round(state.emigration.in * rate) } : {})
      })),
      queue: adults(getMobileAdultCohorts()),
      refugees: {
        ...rounded(refugees),
        there: round(getFamineRefugees().reduce((sum, g) => sum + g.children + g.maleAdults + g.femaleAdults + g.elders, 0) * rate)
      },
      vital: Object.fromEntries([...vital].map(([id, row]) => [id, rounded(row)])),
      money: Object.fromEntries([...money].map(([id, row]) => [id, rounded(row)])),
      townless: rounded(townless),
      // What the year's weather left of the harvest, over the land cells: 1 in a normal year.
      harvest: round(meanHarvest())
    })}\n`
  );
  vital = new Map();
  ruralVital = new Map();
  ruralFood = new Map();
  money = new Map();
  townless = {};
  refugees = {};
  console.log(`month ${month}`);
}
process.exit(0);
