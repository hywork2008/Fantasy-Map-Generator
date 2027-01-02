/**
 * Slaughter of the food herd (docs/plan/fmg-economy-to-city-editor.md §8.1).
 *
 * Cattle, sheep, pigs and goats reach the market as live heads. This pass runs after
 * craft and before household demand, and turns whatever heads remain into their
 * carcass byproducts: rendered tallow by weight (tallowKgPerHead), a hide per
 * cow, and the sheep- and goatskins the leather goods take. One carcass gives both. Horses, camels and
 * other draft animals are not food-tagged and stay in the market. Chickens stay
 * too: their catalog product is eggs, not a hide or tallow.
 *
 * The carcasses' Meat (MEAT_KG_PER_HEAD) is sold fresh to the market's towns the same month
 * (sellMeat); what they do not buy is eaten by the farm families and never stands in stock.
 */

import { getMarketCellColumn, getOrCreateFaunaStockTable } from "@/extensions/economy/context/cellTables";
import { getSimulationYear } from "@/extensions/economy/context/economyApi";
import { isWinterSlaughterExperimentEnabled } from "@/extensions/economy/context/winterSlaughter";
import {
  getEconomicMonth,
  getGoods,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import { postMarketCash, setMarketCash } from "./accounts";
import { recordCountrysideFlow } from "./approachLedger";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getMarketClimate, getMarketPeople, recordFoodMarketIntake } from "./foodProcessingLedger";
import { FARMGATE_PRICE_SHARE } from "./foodProduction";
import { getFootwearAnnualLotsPerPerson, isRuralTallowCandlesHomeDip } from "./footwearDemand";
import { GOOD_MEASURES, WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getEffectiveCandleKgPerPerson, getLivestockBodyProfile } from "./livestockBodyPolicy";
import { getMarketLeanCarcassFactors } from "./livestockFeedState";
import { getMarketSaltCarcassFactors } from "./livestockSodium";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import { getMarketRuralPopulation } from "./marketPopulation";
import type { Market } from "./marketTypes";
import { rennetBarrelsFromCalfAbomasa } from "./rennet";
import { creditRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { setStock } from "./stockMoves";
import { getTownNeedsKept } from "./textileDemand";

/**
 * Heads that give one roll (a hide) of Leather when the catalogue's Leather has no recipe: a hide is
 * a byproduct of the carcass, not a craft (goods-physical-units.md §28). Only cattle are slaughtered
 * for one; an older catalogue's Leather recipe, if it has one, wins.
 */
const LEATHER_HEADS_PER_ROLL: Readonly<Record<string, number>> = { Cattle: 1 };

/** Animals whose skins the glovers, pursers and whittawyers use. */
const SOFT_SKIN_SPECIES: ReadonlySet<string> = new Set(["Sheep", "Goats"]);
/** Sheep- or goatskins with the leather of a cowhide, by area: 5-9 square feet against 45-55 today. */
export const SOFT_SKINS_PER_HIDE = 7;

/**
 * Leather rolls a month a market's glovers and pursers cut from sheep- and goatskin: `sheepGoatLeatherShare` of its
 * people's leather goods. Only this much is taken in: the rest of the skins had no use in the market's goods, and the
 * shoes of about 1300 were calf and cattle (docs/analytics/farm-leather-20270102.md).
 */
function getSoftSkinNeed(market: Market): number {
  const share = getMarketSettings().sheepGoatLeatherShare;
  const lots = share > 0 ? getFootwearAnnualLotsPerPerson("Leather Goods") : undefined;
  return lots ? (getMarketPeople(market) * lots * share) / 12 : 0;
}

/**
 * Food-herd species slaughtered into carcass meat (and rendered tallow for ruminants).
 * Pigs give 0 rendered tallow because their fat is lard and is counted in edible meat.
 */
const SLAUGHTER_FOOD_SPECIES: ReadonlySet<string> = new Set(["Cattle", "Sheep", "Goats", "Pig"]);

/**
 * Rendered tallow a slaughtered head gives from the unified era/tech body policy
 * (docs/plan/economy/livestock-era-and-tech-hybrid.md §7.1). Undefined for non-slaughter species.
 */
function tallowKgPerHead(animal: string, stateId: number, marketId: number): number | undefined {
  if (!SLAUGHTER_FOOD_SPECIES.has(animal)) return undefined;
  return getLivestockBodyProfile(animal, stateId, marketId).tallowKgPerHead;
}

/**
 * Tallow units a month each market's farms keep from their own slaughter before the rest goes to the
 * market: the scab salve of their sheep, the grease of the carts their horses and oxen draw
 * (docs/plan/tallow-supply-and-farm-uses.md §3), and — when `ruralTallowCandles` is `homeDip` — the
 * tallow rural households dip into candles at home (docs/plan/economy/goods-balance-and-byproduct-audit.md §5 Phase 2).
 */
function getFarmTallowNeed(): Map<number, number> {
  const need = new Map<number, number>();
  const { sheepSalveTallowKg, cartGreaseTallowKg, oxCartGreaseTallowKg } = getMarketSettings();
  const homeDipCandles = isRuralTallowCandlesHomeDip();
  const candleKgPerPerson = homeDipCandles ? getEffectiveCandleKgPerPerson() : 0;
  if (sheepSalveTallowKg > 0 || cartGreaseTallowKg > 0 || oxCartGreaseTallowKg > 0) {
    const table = getOrCreateFaunaStockTable();
    if (table) {
      const column = getMarketCellColumn();
      for (const [key, cohorts] of Object.entries(table)) {
        const split = key.indexOf(":");
        const species = key.slice(split + 1);
        const kgPerHead =
          species === "Sheep"
            ? sheepSalveTallowKg
            : species === "Horses"
              ? cartGreaseTallowKg
              : species === "Cattle"
                ? oxCartGreaseTallowKg
                : 0;
        if (!(kgPerHead > 0) || !cohorts) continue;
        // Salve every sheep and lamb; only grown horses and oxen draw carts and plows.
        const heads =
          species === "Sheep"
            ? (cohorts.young ?? 0) + (cohorts.breeding ?? 0) + (cohorts.old ?? 0)
            : (cohorts.breeding ?? 0) + (cohorts.old ?? 0);
        const marketId = column[Number(key.slice(0, split))];
        if (!marketId || !(heads > 0)) continue;
        need.set(marketId, (need.get(marketId) ?? 0) + (heads * kgPerHead) / 12 / GOOD_MEASURES.Tallow.kg);
      }
    }
  }
  if (candleKgPerPerson > 0) {
    const world = getWorldContext();
    if (world?.pack?.cells?.i) {
      for (const market of getMarkets()) {
        const ruralPeople = getMarketRuralPopulation(world, market.i);
        if (!(ruralPeople > 0)) continue;
        need.set(
          market.i,
          (need.get(market.i) ?? 0) + (ruralPeople * candleKgPerPerson) / 12 / GOOD_MEASURES.Tallow.kg
        );
      }
    }
  }
  return need;
}

/**
 * Cattle hides (Leather rolls) a month each market's farms keep from their own slaughter for
 * agricultural draft harnesses (ox yokes, collars, traces) and cobbling repair
 * (docs/plan/economy/goods-balance-and-byproduct-audit.md §3.2, §5 Phase 2).
 */
function getFarmLeatherNeed(): Map<number, number> {
  const need = new Map<number, number>();
  const hidesPerHeadYear = getMarketSettings().farmHarnessLeatherPerHead;
  if (!(hidesPerHeadYear > 0)) return need;
  const table = getOrCreateFaunaStockTable();
  if (!table) return need;
  const column = getMarketCellColumn();
  for (const [key, cohorts] of Object.entries(table)) {
    const split = key.indexOf(":");
    const species = key.slice(split + 1);
    if ((species !== "Cattle" && species !== "Horses") || !cohorts) continue;
    const heads = (cohorts.breeding ?? 0) + (cohorts.old ?? 0);
    const marketId = column[Number(key.slice(0, split))];
    if (!marketId || !(heads > 0)) continue;
    need.set(marketId, (need.get(marketId) ?? 0) + (heads * hidesPerHeadYear) / 12);
  }
  return need;
}

export interface SlaughterResult {
  heads: number;
  tallow: number;
  /** Tallow units the farms kept for sheep salve, cart grease, and home-dipped candles (not credited to markets). */
  tallowKept: number;
  leather: number;
  /** Leather rolls the farms kept for agricultural draft harnesses and repair (not credited to markets). */
  leatherKept: number;
  rennet: number;
  /** Wains of Meat the carcasses gave, and the part the towns bought. */
  meat: number;
  meatSold: number;
  /** Wains of Meat each town bought, for its butchers' work (urban-craft-staffing.md §6.4). */
  meatBoughtByBurg: Map<number, number>;
  /** Hides (Leather rolls) each market took in, for its tanners' work. */
  leatherByMarket: Map<number, number>;
}

/** Meat a townsperson buys in a year (provisional; docs/plan/livestock-meat-sales.md §2.1). */
export const getUrbanMeatKgPerPersonYear = (): number => getPerPersonNeeds().urbanMeat.amount;
/**
 * Share of a town household purse, after this month's staple bill, the month's meat may take
 * (provisional), after what its households keep back for food, fuel and cloth.
 */
export const MEAT_HOUSEHOLD_CASH_SHARE = 0.1;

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
  postMarketCash(treasury, -paid, "slaughter.farmgate");
  observeMarketGoodMoney({ marketId: market.i, goodId: good.i, channel: "slaughter.farmgate", amount: -paid, units });
  creditRuralHouseholdWealth(market, paid, "slaughter.farmgate");
}

function recordFarmRetention(market: Market, good: Good, units: number): void {
  if (!(units > 0) || !isGoodEnabled(good)) return;
  // Record matched source/sink flows so farm-retained byproducts appear in the goods balance
  // ledger without altering market stock or creating an accounting gap.
  recordGoodFlow({
    direction: "source",
    category: "farmRetention",
    goodId: good.i,
    units,
    marketId: market.i,
    burgId: market.centerBurgId
  });
  recordGoodFlow({
    direction: "sink",
    category: "farmRetention",
    goodId: good.i,
    units,
    marketId: market.i,
    burgId: market.centerBurgId
  });
}

function credit(market: Market, good: Good, units: number): void {
  if (!(units > 0) || !isGoodEnabled(good)) return;
  const row = market.goods[good.i] ?? { stock: 0, price: good.value };
  market.goods[good.i] = row;
  // A calf yields only 1/240 barrel. Preserve small byproduct quantities in stock and counters.
  const quantity = (value: number) => (good.name === "Rennet" ? value : rn(value, 2));
  setStock(row, good.i, quantity(row.stock + units), "slaughter.credit");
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
    leatherKept: 0,
    rennet: 0,
    meat: 0,
    meatSold: 0,
    meatBoughtByBurg: new Map(),
    leatherByMarket: new Map()
  };
  // Keep unowned market animals alive; the experiment may process only its own rural herds.
  if (isWinterSlaughterExperimentEnabled()) return result;
  if (!animals.length || (!tallow && !leather)) return result;

  const townsByMarket = meat ? getTownsByMarket() : undefined;
  // Lean stock give lighter carcasses: less meat and tallow, the same hides (docs/plan/livestock-lean-condition.md).
  const leanFactors = getMarketLeanCarcassFactors();
  // Salt-starved stock lose weight too (docs/plan/livestock-salt-shortage.md §5.4 の3).
  const saltFactors = getMarketSaltCarcassFactors();
  const farmTallowNeed = tallow ? getFarmTallowNeed() : new Map<number, number>();
  const farmLeatherNeed = leather ? getFarmLeatherNeed() : new Map<number, number>();
  const burgs = getWorldContext().pack.burgs ?? [];
  const usesSoftSkins = goods.some(good => good.name === "Leather Goods" && isGoodEnabled(good));
  for (const market of getMarkets()) {
    let meatKg = 0;
    let softSkins = 0;
    let marketTallow = 0;
    let marketLeather = 0;
    const lean = leanFactors.get(market.i) ?? 1;
    const saltByAnimal = saltFactors.get(market.i);
    const stateId = burgs[market.centerBurgId]?.state ?? 0;
    for (const animal of animals) {
      const carcass = lean * (saltByAnimal?.get(animal.name) ?? 1);
      const tallowKg = tallow ? tallowKgPerHead(animal.name, stateId, market.i) : undefined;
      const leatherHeads = leather
        ? (singleIngredientHeads(leather, animal.i) ?? LEATHER_HEADS_PER_ROLL[animal.name])
        : undefined;
      const softSkin = SOFT_SKIN_SPECIES.has(animal.name);
      if (tallowKg === undefined && leatherHeads === undefined && !softSkin) continue;
      const row = market.goods[animal.i];
      const heads = row?.stock ?? 0;
      if (!(heads > 0.001)) continue;
      if (softSkin) softSkins += heads;
      setStock(row!, animal.i, 0, "slaughter.heads");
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
      marketLeather += leatherUnits;
      if (rennet) credit(market, rennet, rennetUnits);
      result.heads = rn(result.heads + heads, 2);
      result.tallow = rn(result.tallow + tallowUnits, 2);
      result.leather = rn(result.leather + leatherUnits, 2);
      result.rennet += rennetUnits;
      meatKg += heads * getLivestockBodyProfile(animal.name, stateId, market.i).edibleMeatKg * carcass;
    }
    if (leather && usesSoftSkins && softSkins > 0) {
      const soft = rn(Math.min(softSkins / SOFT_SKINS_PER_HIDE, getSoftSkinNeed(market)), 2);
      if (soft > 0) {
        credit(market, leather, soft);
        result.leather = rn(result.leather + soft, 2);
        result.leatherByMarket.set(market.i, soft);
      }
    }
    if (leather && marketLeather > 0) {
      const kept = rn(Math.min(marketLeather, farmLeatherNeed.get(market.i) ?? 0), 2);
      const credited = rn(marketLeather - kept, 2);
      result.leatherKept = rn(result.leatherKept + kept, 2);
      recordFarmRetention(market, leather, kept);
      credit(market, leather, credited);
      // Farm-retained hides still need tanning, so count all slaughtered hides for tanner work.
      result.leatherByMarket.set(market.i, (result.leatherByMarket.get(market.i) ?? 0) + marketLeather);
    }
    if (tallow && marketTallow > 0) {
      const kept = rn(Math.min(marketTallow, farmTallowNeed.get(market.i) ?? 0), 2);
      result.tallowKept = rn(result.tallowKept + kept, 2);
      recordFarmRetention(market, tallow, kept);
      credit(market, tallow, rn(marketTallow - kept, 2));
    }
    if (meat && meatKg > 0) {
      market.meatKilogramsThisCycle = (market.meatKilogramsThisCycle ?? 0) + meatKg;
      const units = meatKg / WAIN_KG;
      result.meat += units;
      result.meatSold += sellMeat(market, meat, units, townsByMarket?.get(market.i) ?? [], result.meatBoughtByBurg);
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
 * what the carcasses gave, up to its people's need and a part of the cash left after the coming food,
 * fuel and cloth (getTownNeedsKept). The farm families who sent the herds are paid FARMGATE_PRICE_SHARE of what sold; the rest is the
 * market's margin. Meat the towns did not buy is eaten by those families and never stands in stock
 * (docs/plan/livestock-meat-sales.md §3). Returns the wains sold.
 */
function sellMeat(
  market: Market,
  meat: Good,
  units: number,
  towns: readonly Burg[],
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
  const people = towns.map(burg => (burg.population ?? 0) * rate * urbanization);
  const wanted = people.map(count => (count * getUrbanMeatKgPerPersonYear()) / 12 / WAIN_KG);
  const totalWanted = wanted.reduce((sum, value) => sum + value, 0);
  const offered = totalWanted > 0 ? Math.min(1, units / totalWanted) : 0;
  let sold = 0;
  let revenue = 0;
  towns.forEach((burg, index) => {
    const free = getHouseholdWealth(burg.i) - getTownNeedsKept(burg, market);
    const budget = Math.max(0, free) * MEAT_HOUSEHOLD_CASH_SHARE;
    const buy = Math.min(wanted[index] * offered, budget / price);
    const paid = buy > 0 ? debitHouseholdWealth(burg.i, rn(buy * price, 2), "slaughter.meat") : 0;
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
    creditRuralHouseholdWealth(market, farmers, "slaughter.meat");
    const treasury = market.marketTreasury ?? { balance: 0 };
    setMarketCash(treasury, rn(treasury.balance + revenue - farmers, 2), "slaughter.sale");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: meat.i,
      channel: "slaughter.sale",
      amount: revenue - farmers,
      units: sold
    });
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
  const month = getEconomicMonth();
  let lost = 0;
  for (const market of getMarkets()) {
    const stock = market?.goods?.[leather.i]?.stock ?? 0;
    if (!(stock > 0) || !isHideSummerMonth(month, getMarketClimate(market)?.latitude)) continue;
    const units = rn(stock * rate, 2);
    if (!(units > 0)) continue;
    setStock(market.goods[leather.i], leather.i, rn(stock - units, 2), "slaughter.hideSpoilage");
    recordGoodFlow({ direction: "sink", category: "spoilage", goodId: leather.i, units, marketId: market.i });
    lost += units;
  }
  return rn(lost, 2);
}
