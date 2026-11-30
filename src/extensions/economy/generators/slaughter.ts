/**
 * Slaughter of the food herd (docs/plan/fmg-economy-to-city-editor.md §8.1).
 *
 * Cattle, sheep, pigs and goats reach the market as live heads. This pass runs after
 * craft and before household demand, and turns whatever heads remain into their
 * carcass byproducts: rendered tallow by weight (tallowKgPerHead) and a hide per
 * cow. One carcass gives both. Horses, camels and
 * other draft animals are not food-tagged and stay in the market. Chickens stay
 * too: their catalog product is eggs, not a hide or tallow.
 *
 * The carcasses' Meat (MEAT_KG_PER_HEAD) is sold fresh to the market's towns the same month
 * (sellMeat); what they do not buy is eaten by the farm families and never stands in stock.
 */

import { getGrainRation } from "../../../generators/grainRation";
import { getMarketSettings } from "../../../simulation/marketSettings";
import type { Burg } from "../../hostTypes";
import { rn } from "../../hostUtils";
import { getMarketCellColumn, getOrCreateFaunaStockTable } from "../context/cellTables";
import { getSimulationYear } from "../context/economyApi";
import { isWinterSlaughterExperimentEnabled } from "../context/winterSlaughter";
import {
  getGoods,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getSimulationMonth,
  getWorldContext
} from "../economyContext";
import { recordCountrysideFlow } from "./approachLedger";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getTownNeedLots } from "./foodConstants";
import { getMarketClimate, recordFoodMarketIntake } from "./foodProcessingLedger";
import { FARMGATE_PRICE_SHARE } from "./foodProduction";
import { GOOD_MEASURES, WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { HERD_MEAT_OFFTAKE } from "./herdDiet";
import { creditRuralHouseholdWealth } from "./householdWealth";
import { getMarketLeanCarcassFactors } from "./livestockFeedState";
import type { Market } from "./marketTypes";
import { rennetBarrelsFromCalfAbomasa } from "./rennet";
import { EXPERIMENTAL_CARCASS_PROFILES } from "./winterSlaughterPolicy";

/**
 * Heads that give one roll (a hide) of Leather when the catalogue's Leather has no recipe: a hide is
 * a byproduct of the carcass, not a craft (goods-physical-units.md §28). Only cattle are slaughtered
 * for one; an older catalogue's Leather recipe, if it has one, wins.
 */
const LEATHER_HEADS_PER_ROLL: Readonly<Record<string, number>> = { Cattle: 1 };

/**
 * Live weight of a slaughtered head, kg: the carcass over a dressing share of 0.55 for cattle and 0.5
 * for small stock. A pig gives no tallow: its fat is lard and is sold with the meat (MEAT_KG_PER_HEAD
 * counts it).
 */
const LIVE_KG_PER_HEAD: Readonly<Record<string, number>> = {
  Cattle: EXPERIMENTAL_CARCASS_PROFILES.Cattle.carcassKgPerHead / 0.55,
  Sheep: EXPERIMENTAL_CARCASS_PROFILES.Sheep.carcassKgPerHead / 0.5,
  Goats: EXPERIMENTAL_CARCASS_PROFILES.Sheep.carcassKgPerHead / 0.5,
  Pig: 0
};

/**
 * Rendered tallow a slaughtered head gives: the live weight times `tallowLiveWeightShare`, the loose
 * internal fat less the share eaten and the rendering loss (docs/plan/tallow-supply-and-farm-uses.md §3).
 * Undefined for an animal that gives none.
 */
function tallowKgPerHead(animal: string): number | undefined {
  const live = LIVE_KG_PER_HEAD[animal];
  return live === undefined ? undefined : live * Math.max(0, getMarketSettings().tallowLiveWeightShare);
}

/**
 * Tallow units a month each market's farms keep from their own slaughter before the rest goes to the
 * market: the scab salve of their sheep and the grease of the carts their horses draw
 * (docs/plan/tallow-supply-and-farm-uses.md §3). The farms rendered and used it themselves.
 */
function getFarmTallowNeed(): Map<number, number> {
  const need = new Map<number, number>();
  const { sheepSalveTallowKg, cartGreaseTallowKg } = getMarketSettings();
  if (!(sheepSalveTallowKg > 0) && !(cartGreaseTallowKg > 0)) return need;
  const table = getOrCreateFaunaStockTable();
  if (!table) return need;
  const column = getMarketCellColumn();
  for (const [key, cohorts] of Object.entries(table)) {
    const split = key.indexOf(":");
    const species = key.slice(split + 1);
    const kgPerHead = species === "Sheep" ? sheepSalveTallowKg : species === "Horses" ? cartGreaseTallowKg : 0;
    if (!(kgPerHead > 0) || !cohorts) continue;
    // Salve every sheep and lamb; only grown horses draw a cart.
    const heads =
      species === "Sheep"
        ? (cohorts.young ?? 0) + (cohorts.breeding ?? 0) + (cohorts.old ?? 0)
        : (cohorts.breeding ?? 0) + (cohorts.old ?? 0);
    const marketId = column[Number(key.slice(0, split))];
    if (!marketId || !(heads > 0)) continue;
    need.set(marketId, (need.get(marketId) ?? 0) + (heads * kgPerHead) / 12 / GOOD_MEASURES.Tallow.kg);
  }
  return need;
}

export interface SlaughterResult {
  heads: number;
  tallow: number;
  /** Tallow units the farms kept for their sheep salve and cart grease (not credited to the markets). */
  tallowKept: number;
  leather: number;
  rennet: number;
  /** Wains of Meat the carcasses gave, and the part the towns bought. */
  meat: number;
  meatSold: number;
  /** Wains of Meat each town bought, for its butchers' work (urban-craft-staffing.md §6.4). */
  meatBoughtByBurg: Map<number, number>;
  /** Hides (Leather rolls) each market took in, for its tanners' work. */
  leatherByMarket: Map<number, number>;
}

/** Edible lean and fat a slaughtered head gives (herdDiet.ts; the pig after winterSlaughterPolicy.ts). */
const MEAT_KG_PER_HEAD: Readonly<Record<string, number>> = {
  Cattle: HERD_MEAT_OFFTAKE.Cattle.edibleKg,
  Sheep: HERD_MEAT_OFFTAKE.Sheep.edibleKg,
  Goats: HERD_MEAT_OFFTAKE.Goats.edibleKg,
  Pig: EXPERIMENTAL_CARCASS_PROFILES.Pig.leanKgPerHead + EXPERIMENTAL_CARCASS_PROFILES.Pig.edibleFatKgPerHead
};
/** Meat a townsperson buys in a year (provisional; docs/plan/livestock-meat-sales.md §2.1). */
export const URBAN_MEAT_KG_PER_PERSON_YEAR = 25;
/**
 * Share of a town household purse, after this month's staple bill, the month's meat may take
 * (provisional). When the staple is not yet paid, its bill is held back from the purse first.
 */
export const MEAT_HOUSEHOLD_CASH_SHARE = 0.1;

/**
 * Calendar months whose staple bill households have paid ahead of their production settlement.
 * The food calendar settles consumption first and queues production after it (simulation.ts), so
 * those settlements must not hold the bill back a second time. Session state, like the queue.
 */
let prepaidStapleMonths = 0;

/** The food calendar paid a month's staple bill; its production settlement is still queued. */
export function recordStapleBillPaid(): void {
  prepaidStapleMonths++;
}

/** Drops prepaid months whose settlement will not run slaughter (Fast-Forward, reset). */
export function clearPrepaidStapleBills(): void {
  prepaidStapleMonths = 0;
}

/** Heads of `animal` one unit of `output` consumes, when the recipe is that animal alone. */
export function singleIngredientHeads(output: Good, animalId: number): number | undefined {
  for (const recipe of output.recipes ?? []) {
    const keys = Object.keys(recipe);
    if (keys.length !== 1 || Number(keys[0]) !== animalId) continue;
    const heads = recipe[animalId];
    if (typeof heads === "number" && heads > 0) return heads;
  }
  return undefined;
}

/**
 * The market pays the farm families who sent the herd FARMGATE_PRICE_SHARE of the by-product's
 * market price, out of its cash, as graziers and butchers sold hides and tallow to the tanners and
 * chandlers (docs/plan/byproduct-farmgate.md). A market without a farm purse pays nothing.
 */
function payFarmgate(market: Market, good: Good, units: number): void {
  if (!(units > 0) || !market.foodLedger || getMarketSettings().byproductFarmgate !== "pay") return;
  const treasury = market.marketTreasury;
  const price = market.goods[good.i]?.price ?? 0;
  if (!treasury || !(price > 0)) return;
  const paid = rn(Math.min(Math.max(0, treasury.balance), units * price * FARMGATE_PRICE_SHARE), 2);
  if (!(paid > 0)) return;
  treasury.balance = rn(treasury.balance - paid, 2);
  creditRuralHouseholdWealth(market, paid);
}

function credit(market: Market, good: Good, units: number): void {
  if (!(units > 0) || !isGoodEnabled(good)) return;
  const row = market.goods[good.i] ?? { stock: 0, price: good.value };
  market.goods[good.i] = row;
  // A calf yields only 1/240 barrel. Preserve small byproduct quantities in stock and counters.
  const quantity = (value: number) => (good.name === "Rennet" ? value : rn(value, 2));
  row.stock = quantity(row.stock + units);
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: good.i,
    units,
    marketId: market.i,
    burgId: market.centerBurgId
  });
  recordFoodMarketIntake(market, good.name, units);
  const sales = getOrCreateCumulativeGoodsSales();
  if (sales) sales[good.i] = quantity((sales[good.i] ?? 0) + units);
  const produced = getOrCreateMarketGoodProductionTotals();
  if (produced) {
    const key = `${market.i}:${good.i}`;
    produced[key] = quantity((produced[key] ?? 0) + units);
  }
  payFarmgate(market, good, units);
}

/**
 * Converts remaining food-herd stock into joint carcass byproducts.
 * The optional map identifies the unweaned calves among each market's Cattle stock.
 * Its caller must supply verified cohort provenance; unknown ages produce no rennet.
 * The current aggregate herd pipeline does not yet provide this provenance.
 * Returns the heads taken and the units credited.
 */
export function settleSlaughter(eligibleCalfHeadsByMarket?: ReadonlyMap<number, number>): SlaughterResult {
  const goods = getGoods();
  const tallow = goods.find(good => good.name === "Tallow");
  const leather = goods.find(good => good.name === "Leather");
  const rennet = goods.find(good => good.name === "Rennet" && isGoodEnabled(good));
  const animals = goods.filter(
    good => good.tags?.includes("liveAnimal") && good.tags.includes("food") && isGoodEnabled(good)
  );
  const meat = goods.find(good => good.name === "Meat" && isGoodEnabled(good));
  const result: SlaughterResult = {
    heads: 0,
    tallow: 0,
    tallowKept: 0,
    leather: 0,
    rennet: 0,
    meat: 0,
    meatSold: 0,
    meatBoughtByBurg: new Map(),
    leatherByMarket: new Map()
  };
  // Keep unowned market animals alive; the experiment may process only its own rural herds.
  if (isWinterSlaughterExperimentEnabled()) return result;
  if (!animals.length || (!tallow && !leather)) return result;

  const stapleBillPaid = prepaidStapleMonths > 0;
  if (stapleBillPaid) prepaidStapleMonths--;
  const townsByMarket = meat ? getTownsByMarket() : undefined;
  // Lean stock give lighter carcasses: less meat and tallow, the same hides (docs/plan/livestock-lean-condition.md).
  const leanFactors = getMarketLeanCarcassFactors();
  const farmTallowNeed = tallow ? getFarmTallowNeed() : new Map<number, number>();
  for (const market of getMarkets()) {
    let meatKg = 0;
    let marketTallow = 0;
    const carcass = leanFactors.get(market.i) ?? 1;
    for (const animal of animals) {
      const tallowKg = tallow ? tallowKgPerHead(animal.name) : undefined;
      const leatherHeads = leather
        ? (singleIngredientHeads(leather, animal.i) ?? LEATHER_HEADS_PER_ROLL[animal.name])
        : undefined;
      if (tallowKg === undefined && leatherHeads === undefined) continue;
      const row = market.goods[animal.i];
      const heads = row?.stock ?? 0;
      if (!(heads > 0.001)) continue;
      row!.stock = 0;
      recordGoodFlow({
        direction: "sink",
        category: "recipeInput",
        goodId: animal.i,
        units: heads,
        marketId: market.i,
        burgId: market.centerBurgId,
        relatedGoodId: tallowKg !== undefined ? tallow?.i : leather?.i
      });
      const tallowUnits = tallow && tallowKg ? rn((heads * tallowKg * carcass) / GOOD_MEASURES.Tallow.kg, 2) : 0;
      const leatherUnits = leather && leatherHeads ? rn(heads / leatherHeads, 2) : 0;
      const eligibleCalves = eligibleCalfHeadsByMarket?.get(market.i) ?? 0;
      const rennetUnits =
        rennet && animal.name === "Cattle" && Number.isFinite(eligibleCalves)
          ? rennetBarrelsFromCalfAbomasa(Math.min(heads, eligibleCalves))
          : 0;
      marketTallow += tallowUnits;
      if (leather) credit(market, leather, leatherUnits);
      if (rennet) credit(market, rennet, rennetUnits);
      result.heads = rn(result.heads + heads, 2);
      result.tallow = rn(result.tallow + tallowUnits, 2);
      result.leather = rn(result.leather + leatherUnits, 2);
      if (leatherUnits > 0)
        result.leatherByMarket.set(market.i, (result.leatherByMarket.get(market.i) ?? 0) + leatherUnits);
      result.rennet += rennetUnits;
      meatKg += heads * (MEAT_KG_PER_HEAD[animal.name] ?? 0) * carcass;
    }
    if (tallow && marketTallow > 0) {
      const kept = rn(Math.min(marketTallow, farmTallowNeed.get(market.i) ?? 0), 2);
      result.tallowKept = rn(result.tallowKept + kept, 2);
      credit(market, tallow, rn(marketTallow - kept, 2));
    }
    if (meat && meatKg > 0) {
      market.meatKilogramsThisCycle = (market.meatKilogramsThisCycle ?? 0) + meatKg;
      const units = meatKg / WAIN_KG;
      result.meat += units;
      result.meatSold += sellMeat(
        market,
        meat,
        units,
        townsByMarket?.get(market.i) ?? [],
        stapleBillPaid,
        result.meatBoughtByBurg
      );
    }
  }
  return result;
}

function getTownsByMarket(): Map<number, Burg[]> {
  const towns = new Map<number, Burg[]>();
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market || !((burg.population ?? 0) > 0)) continue;
    towns.set(burg.market, [...(towns.get(burg.market) ?? []), burg]);
  }
  return towns;
}

/**
 * The market's towns buy this month's fresh Meat from their household purses, each its share of
 * what the carcasses gave, up to its people's need and the cash left after the staple bill (held
 * back unless `stapleBillPaid` says the purse has already paid it this month). The
 * farm families who sent the herds are paid FARMGATE_PRICE_SHARE of what sold; the rest is the
 * market's margin. Meat the towns did not buy is eaten by those families and never stands in stock
 * (docs/plan/livestock-meat-sales.md §3). Returns the wains sold.
 */
function sellMeat(
  market: Market,
  meat: Good,
  units: number,
  towns: readonly Burg[],
  stapleBillPaid: boolean,
  boughtByBurg: Map<number, number>
): number {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  const urbanization = Math.max(1, world.urbanization ?? 1);
  // Priced at its value in this market's money, not from an empty shelf (marketPricing.ts hasSettledPrice).
  const price = Math.max(0.0001, rn(meat.value * getMarketPriceLevel(market), 2));
  const row = market.goods[meat.i] ?? { stock: 0, price };
  row.price = price;
  market.goods[meat.i] = row;
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: meat.i,
    units,
    marketId: market.i,
    burgId: market.centerBurgId
  });
  const staple = getGoods().find(good => good.tags.includes("stapleFood"));
  const staplePrice = staple && !stapleBillPaid ? (market.goods[staple.i]?.price ?? staple.value) : 0;
  const people = towns.map(burg => (burg.population ?? 0) * rate * urbanization);
  const wanted = people.map(count => (count * URBAN_MEAT_KG_PER_PERSON_YEAR) / 12 / WAIN_KG);
  const totalWanted = wanted.reduce((sum, value) => sum + value, 0);
  const offered = totalWanted > 0 ? Math.min(1, units / totalWanted) : 0;
  let sold = 0;
  let revenue = 0;
  const townNeedLots = getTownNeedLots(getGrainRation());
  towns.forEach((burg, index) => {
    const stapleBill = (people[index] * townNeedLots * staplePrice) / 12;
    const budget = Math.max(0, getHouseholdWealth(burg.i) - stapleBill) * MEAT_HOUSEHOLD_CASH_SHARE;
    const buy = Math.min(wanted[index] * offered, budget / price);
    const paid = buy > 0 ? debitHouseholdWealth(burg.i, rn(buy * price, 2)) : 0;
    if (!(paid > 0)) return;
    const bought = paid / price;
    sold += bought;
    if (burg.i) boughtByBurg.set(burg.i, (boughtByBurg.get(burg.i) ?? 0) + bought);
    recordCountrysideFlow(market.i, burg.i ?? 0, meat.i, bought, "inbound");
    revenue += paid;
    recordGoodFlow({
      direction: "sink",
      category: "householdFood",
      goodId: meat.i,
      units: bought,
      marketId: market.i,
      burgId: burg.i
    });
  });
  const eatenAtHome = units - sold;
  if (eatenAtHome > 0)
    recordGoodFlow({
      direction: "sink",
      category: "householdFood",
      goodId: meat.i,
      units: eatenAtHome,
      marketId: market.i
    });
  if (revenue > 0) {
    // A market without a farm purse yet keeps the whole price, as for heating Wood (heating.ts).
    const farmers = market.foodLedger ? rn(revenue * FARMGATE_PRICE_SHARE, 2) : 0;
    creditRuralHouseholdWealth(market, farmers);
    const treasury = market.marketTreasury ?? { balance: 0, ruralGrainPayable: 0 };
    treasury.balance = rn(treasury.balance + revenue - farmers, 2);
    market.marketTreasury = treasury;
  }
  recordMeatSales(market, units * WAIN_KG, sold * WAIN_KG);
  const sales = getOrCreateCumulativeGoodsSales();
  if (sales) sales[meat.i] = rn((sales[meat.i] ?? 0) + sold, 4);
  return sold;
}

/** Keeps the year's meat produced and sold; a new year closes the last one's sold share. */
function recordMeatSales(market: Market, producedKg: number, soldKg: number): void {
  const year = getSimulationYear();
  const sales = market.meatSales;
  if (!sales || sales.year !== year) {
    const lastSoldShare =
      sales && sales.producedKg > 0 ? rn(Math.min(1, sales.soldKg / sales.producedKg), 4) : sales?.lastSoldShare;
    market.meatSales = { year, producedKg: 0, soldKg: 0, lastSoldShare };
  }
  const ledger = market.meatSales!;
  ledger.producedKg = rn(ledger.producedKg + producedKg, 2);
  ledger.soldKg = rn(ledger.soldKg + soldKg, 2);
}

/** Summer months, June to August north of the equator and December to February south of it. */
function isHideSummerMonth(month: number, latitude: number | undefined): boolean {
  return (latitude ?? 0) < 0 ? month === 12 || month <= 2 : month >= 6 && month <= 8;
}

/**
 * Hides spoil in the summer, when the tanners work the fields: a share of each market's untanned
 * stock each summer month goes to manure and glue (docs/plan/leather-uses.md §4.3). Returns the
 * rolls lost.
 */
export function spoilSummerHides(): number {
  const rate = getMarketSettings().summerHideLoss;
  const leather = getGoods().find(good => good.name === "Leather");
  if (!(rate > 0) || !leather) return 0;
  const month = getSimulationMonth();
  let lost = 0;
  for (const market of getMarkets()) {
    const stock = market?.goods?.[leather.i]?.stock ?? 0;
    if (!(stock > 0) || !isHideSummerMonth(month, getMarketClimate(market)?.latitude)) continue;
    const units = rn(stock * rate, 2);
    if (!(units > 0)) continue;
    market.goods[leather.i].stock = rn(stock - units, 2);
    recordGoodFlow({ direction: "sink", category: "spoilage", goodId: leather.i, units, marketId: market.i });
    lost += units;
  }
  return rn(lost, 2);
}
