/**
 * Famine relief by form of rule (docs/plan/famine-relief-and-discontent.md §4.2, §4.3, Phase P1).
 *
 * In a famine year (stage active or severe) a State means to make good a share of its people's food
 * shortfall: the share follows its form of rule, the historical period and its ruler's compassion.
 * The form also splits the relief into three means, and every coin of it lands somewhere:
 * - remission: the State forgoes that much poll tax over the coming year (no money moves);
 * - alms: money from the payer to the State's town and farm households, by population;
 * - grain: the payer buys staple grain from markets that can spare it and has it carried to the
 *   State's markets, the seller's market treasury taking the price and the carriage, as the grain
 *   merchants' trade does (grainArbitrage.ts).
 * A Union's towns pay, every other form the State treasury, each up to its form's share of the treasury.
 * Grain that cannot be bought leaves its money with the payer. Only carried grain eases the
 * shortfall itself; alms and remission work through the households' purses.
 */

import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getRulerId } from "@/extensions/nobility/nobilityContext";
import { getGrainRation } from "@/generators/grainRation";
import { getFamineReliefBaseCover } from "@/simulation/famineReliefSettings";
import { getMarketSettings } from "@/simulation/marketSettings";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { postBurgCash, postMarketCash, postStateCash } from "./accounts";
import { getMoneyPriceLevelForMarket } from "./currencySufficiency";
import { drawFoodForExport, foodDeliveredShare, receiveFoodImport, syncStapleFoodMarketStock } from "./foodCoLoad";
import { getRuralNeedLots, getTownNeedLots } from "./foodConstants";
import { getExportCropGoodId } from "./foodImportNetwork";
import { getStapleFoodGood } from "./foodProduction";
import { granaryGoodId, recordAnnualGranaryFlow } from "./goodsAnnualBalance";
import { sellableGrain } from "./grainArbitrage";
import { payStateHouseholds } from "./householdWealth";
import { Markets } from "./markets-generator";
import type { Market } from "./marketTypes";

export interface FormReliefNorm {
  /** Relief size against a high-medieval monarchy-sized reference (§4.2). */
  size: number;
  /** Shares of the relief by means; they sum to 1. */
  remission: number;
  alms: number;
  grain: number;
  /** Who pays the alms and the grain: the State treasury, or the stricken State's town treasuries. */
  payer: "state" | "towns";
  /** The most of the payer's treasury (each town's, for "towns") the year's alms and grain may take (§4.3). */
  treasuryShare: number;
}

/** §4.2, with the literature check of §3.4 (Theocracy 0.8) and the treasury caps of §4.3. Provisional values. */
export const FORM_RELIEF_NORMS: Readonly<Record<string, FormReliefNorm>> = {
  Monarchy: { size: 0.5, remission: 0.6, alms: 0.2, grain: 0.2, payer: "state", treasuryShare: 0.25 },
  Republic: { size: 1.5, remission: 0, alms: 0.2, grain: 0.8, payer: "state", treasuryShare: 0.6 },
  Theocracy: { size: 0.8, remission: 0.2, alms: 0.8, grain: 0, payer: "state", treasuryShare: 0.4 },
  Union: { size: 0.7, remission: 0.2, alms: 0.2, grain: 0.6, payer: "towns", treasuryShare: 0.5 },
  Anarchy: { size: 0, remission: 0, alms: 0, grain: 0, payer: "state", treasuryShare: 0 }
};

/** §4.2 period factor, high medieval = 1, as revised by §3.4. Provisional values. */
export const PERIOD_RELIEF_MULTIPLIER: Readonly<Record<HistoricalPeriod, number>> = {
  classicalAntiquity: 1,
  lateAntiquity: 1,
  earlyMedieval: 0.6,
  highMedieval: 1,
  lateMedieval: 1.2,
  ageOfExploration: 1.2,
  maritimeEra: 1.4,
  preIndustrialEra: 1.6,
  steamEra: 2,
  industrialChemistryEra: 2,
  petroleumEra: 2,
  rocketryEra: 2
};

/** No ruler means to make good more than this share of a shortfall. */
export const MAX_RELIEF_COVER = 0.8;
/** Grain loads below this are not worth a shipment. */
const MIN_RELIEF_SHIPMENT = 0.5;
/** Taxes.collectTaxes() collects the poll tax once a month. */
const POLL_TAX_COLLECTIONS_PER_YEAR = 12;

/**
 * The poll tax the State will ask over the coming year, at this month's rate: the most it can forgo.
 * Leaves out the academy's administration bonus and the new-land exemption, both of which lower it.
 */
export function getYearlyPollTaxDemand(state: State): number {
  const people = Math.max(0, state.urban ?? 0) + Math.max(0, state.rural ?? 0);
  const ratePerHead = Math.max(0, state.pollTax ?? 0) * (state.domainPollTaxMultiplier ?? 1);
  return ratePerHead * people * POLL_TAX_COLLECTIONS_PER_YEAR;
}

export function getFormReliefNorm(form: string | undefined): FormReliefNorm {
  return FORM_RELIEF_NORMS[form ?? ""] ?? FORM_RELIEF_NORMS.Monarchy;
}

function getPeriodReliefMultiplier(): number {
  const period = getWorldContext().options?.historicalPeriod as HistoricalPeriod | undefined;
  return PERIOD_RELIEF_MULTIPLIER[period ?? "highMedieval"] ?? 1;
}

/** The share of a shortfall a State's people expect its rulers to make good: form and period only (§4.4). */
export function getReliefExpectation(state: Pick<State, "form">): number {
  return Math.min(
    MAX_RELIEF_COVER,
    getFamineReliefBaseCover() * getFormReliefNorm(state.form).size * getPeriodReliefMultiplier()
  );
}

/** The living ruler's compassion (0..100); 50 without characters or a ruler. */
export function getRulerCompassion(state: State): number {
  if (!hasCharactersContext()) return 50;
  let rulerId: number | undefined;
  try {
    rulerId = getRulerId(state);
  } catch {
    return 50;
  }
  const ruler = getSimulationCharacters().find(character => character.i === rulerId && !character.dead);
  const compassion = ruler?.personality?.compassion;
  return typeof compassion === "number" && Number.isFinite(compassion) ? compassion : 50;
}

/** The share of the shortfall this State's ruler means to make good this year (§4.2). */
export function getReliefCover(state: State): number {
  return Math.min(MAX_RELIEF_COVER, getReliefExpectation(state) * (0.5 + getRulerCompassion(state) / 100));
}

export interface ReliefNeed {
  /** Grain (lots) the State's people go short of this year. */
  units: number;
  /** The same at the staple's normal price (no King's-law rise). */
  value: number;
  unitPrice: number;
}

function capitalMarket(state: State): Market | undefined {
  const { burgs } = getWorldContext().pack;
  const capital = state.capital ? burgs[state.capital] : undefined;
  const marketId = capital?.market;
  return marketId ? getMarkets().find(market => market.i === marketId) : undefined;
}

/** The State's people's grain shortfall in lots, and its value at the normal staple price (§4.2). */
export function getReliefNeed(state: State, shortfall: number): ReliefNeed {
  return getPeopleReliefNeed(state, state.rural ?? 0, state.urban ?? 0, shortfall);
}

/** The same for part of a State's people (`rural` and `urban` in population points), priced as the State's. */
export function getPeopleReliefNeed(state: State, rural: number, urban: number, shortfall: number): ReliefNeed {
  const world = getWorldContext();
  const ration = getGrainRation();
  const populationRate = world.populationRate ?? 1000;
  const urbanization = world.urbanization ?? 1;
  const people =
    Math.max(0, rural) * getRuralNeedLots(ration) + Math.max(0, urban) * urbanization * getTownNeedLots(ration);
  const units = Math.max(0, people * populationRate * Math.max(0, shortfall));
  const staple = getStapleFoodGood();
  const market = capitalMarket(state);
  const unitPrice = (staple?.value ?? 1) * (market ? getMoneyPriceLevelForMarket(market) : 1);
  return { units, value: units * unitPrice, unitPrice };
}

/** One payer of relief: the State treasury, or a Union's towns (each up to its cap). */
interface ReliefPayer {
  available(): number;
  /** Takes `amount` (at most `available()`) and returns what was taken. */
  pay(amount: number, channel: string): number;
  /** For a Union's towns: what each town (by burg id) paid so far. */
  paidByTown?: Map<number, number>;
}

/**
 * The State treasury, giving at most `share` of what it holds when the relief is settled, less
 * `alreadyPaid` (alms and grain it paid earlier the same year).
 */
function statePayer(state: State, share: number, alreadyPaid: number): ReliefPayer {
  let room = Math.max(0, (state.treasury ?? 0) * share - alreadyPaid);
  const available = () => Math.min(room, Math.max(0, state.treasury ?? 0));
  return {
    available,
    pay(amount, channel) {
      const paid = rn(Math.min(Math.max(0, amount), available()), 2);
      if (paid > 0) {
        postStateCash(state, -paid, channel);
        room -= paid;
      }
      return paid;
    }
  };
}

/** A Union's towns, each giving at most `share` of its treasury when the relief is settled. */
function townsPayer(state: State, share: number): ReliefPayer {
  const towns = (getWorldContext().pack.burgs as Burg[]).filter(
    burg => burg?.i && !burg.removed && burg.state === state.i && (burg.treasury ?? 0) > 0
  );
  const room = new Map(towns.map(burg => [burg.i as number, (burg.treasury ?? 0) * share]));
  const available = () => [...room.values()].reduce((sum, value) => sum + Math.max(0, value), 0);
  const paidByTown = new Map<number, number>();
  return {
    available,
    paidByTown,
    pay(amount, channel) {
      const total = available();
      if (!(total > 0) || !(amount > 0)) return 0;
      const share = Math.min(1, amount / total);
      let paid = 0;
      for (const burg of towns) {
        const left = room.get(burg.i as number) ?? 0;
        const take = rn(Math.min(left * share, Math.max(0, burg.treasury ?? 0)), 2);
        if (!(take > 0)) continue;
        postBurgCash(burg, -take, channel);
        room.set(burg.i as number, left - take);
        paidByTown.set(burg.i as number, rn((paidByTown.get(burg.i as number) ?? 0) + take, 2));
        paid += take;
      }
      return rn(paid, 2);
    }
  };
}

/** The State's markets and its people in each (rural cell points plus town points). */
function stateMarketWeights(state: State): Map<number, number> {
  const { pack } = getWorldContext();
  const weights = new Map<number, number>();
  const markets = new Map(getMarkets().map(market => [market.i, market]));
  const cellMarket = pack.cells?.i ? getMarketCellColumn() : undefined;
  if (cellMarket) {
    for (const cellId of pack.cells.i) {
      if (pack.cells.state?.[cellId] !== state.i || pack.cells.h[cellId] < 20) continue;
      const marketId = cellMarket[cellId];
      if (marketId && markets.get(marketId)?.foodLedger)
        weights.set(marketId, (weights.get(marketId) ?? 0) + Math.max(0, pack.cells.pop[cellId] ?? 0));
    }
  }
  for (const burg of pack.burgs as Burg[]) {
    if (!burg?.i || burg.removed || burg.state !== state.i || !burg.market) continue;
    if (!markets.get(burg.market)?.foodLedger) continue;
    weights.set(burg.market, (weights.get(burg.market) ?? 0) + Math.max(0, burg.population ?? 0));
  }
  return weights;
}

function marketStateId(market: Market): number {
  return getWorldContext().pack.burgs[market.centerBurgId]?.state ?? 0;
}

function atWar(a: number, b: number): boolean {
  const states = getWorldContext().pack.states;
  return states?.[a]?.diplomacy?.[b] === "Enemy" || states?.[b]?.diplomacy?.[a] === "Enemy";
}

function isStricken(stateId: number): boolean {
  const stage = getWorldContext().pack.states?.[stateId]?.droughtStage;
  return stage === "active" || stage === "severe";
}

/**
 * Buys up to `budget` of staple grain for the State's markets (§4.3): sellers at home that are not
 * in famine first, then abroad, each by its landed cost; not from an enemy, nor across a border
 * from a market whose own State is in famine while `grainDearthEmbargo` is on. Returns the money
 * paid and the grain delivered (after the way's losses).
 */
function buyReliefGrain(state: State, payer: ReliefPayer, budget: number): { paid: number; delivered: number } {
  const staple = getStapleFoodGood();
  if (!staple || !(budget > 0)) return { paid: 0, delivered: 0 };
  const weights = stateMarketWeights(state);
  const totalWeight = [...weights.values()].reduce((sum, value) => sum + value, 0);
  if (!(totalWeight > 0)) return { paid: 0, delivered: 0 };
  const markets = getMarkets().filter(market => market?.i && market.foodLedger && !market.dissolving);
  const byId = new Map(markets.map(market => [market.i, market]));
  const goods = new Map(getGoods().map(good => [good.i, good]));
  const embargo = getMarketSettings().grainDearthEmbargo === "on";
  const priceOf = (market: Market) => market.goods[staple.i]?.price ?? staple.value;
  let paid = 0;
  let delivered = 0;

  const recipients = [...weights.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [importerId, weight] of recipients) {
    const importer = byId.get(importerId);
    if (!importer) continue;
    let left = Math.min(budget * (weight / totalWeight), Math.max(0, payer.available()));
    if (!(left > 0)) continue;
    type Offer = { exporter: Market; cargoId: number; landed: number; share: number; home: boolean };
    const offers: Offer[] = [];
    for (const exporter of markets) {
      if (exporter.i === importer.i || weights.has(exporter.i)) continue;
      const sellerState = marketStateId(exporter);
      if (sellerState && sellerState !== state.i && atWar(sellerState, state.i)) continue;
      if (isStricken(sellerState) && (sellerState === state.i || embargo)) continue;
      const cropId = getExportCropGoodId(exporter);
      const cargo = cropId === null ? undefined : goods.get(cropId);
      if (!cargo || sellableGrain(exporter.foodLedger!) < MIN_RELIEF_SHIPMENT) continue;
      const quote = Markets.getGrainTradeQuote(exporter, importer, cargo, staple, priceOf(exporter), priceOf(importer));
      if (!quote) continue;
      const share = foodDeliveredShare(quote.durationDays);
      if (!(share > 0)) continue;
      offers.push({
        exporter,
        cargoId: cargo.i,
        landed: priceOf(exporter) + quote.costPerUnit,
        share,
        home: sellerState === state.i
      });
    }
    offers.sort(
      (a, b) =>
        Number(b.home) - Number(a.home) || a.landed / a.share - b.landed / b.share || a.exporter.i - b.exporter.i
    );
    for (const offer of offers) {
      if (!(left > 0) || !(offer.landed > 0)) break;
      const from = offer.exporter.foodLedger!;
      const to = importer.foodLedger!;
      const wanted = Math.min(sellableGrain(from), left / offer.landed);
      if (wanted < MIN_RELIEF_SHIPMENT) continue;
      const loaded = drawFoodForExport(from, offer.cargoId, wanted).units;
      if (!(loaded > 0)) continue;
      const cost = payer.pay(rn(loaded * offer.landed, 2), "relief.grainPurchase");
      if (offer.exporter.marketTreasury && cost > 0)
        postMarketCash(offer.exporter.marketTreasury, cost, "relief.grainPurchase");
      const arrived = loaded * offer.share;
      receiveFoodImport(to, offer.cargoId, arrived, arrived > 0 ? rn(cost / arrived, 2) : 0);
      recordAnnualGranaryFlow(offer.exporter, granaryGoodId(from, offer.cargoId), "sink", "exportDeparture", loaded);
      const booked = granaryGoodId(to, offer.cargoId);
      recordAnnualGranaryFlow(importer, booked, "source", "importArrival", loaded);
      recordAnnualGranaryFlow(importer, booked, "sink", "spoilage", loaded - arrived);
      from.tradedGrainNet = rn((from.tradedGrainNet ?? 0) - loaded, 2);
      to.tradedGrainNet = rn((to.tradedGrainNet ?? 0) + arrived, 2);
      syncStapleFoodMarketStock(offer.exporter, staple.i, staple.value);
      syncStapleFoodMarketStock(importer, staple.i, staple.value);
      paid += cost;
      delivered += arrived;
      left -= cost;
    }
  }
  return { paid: rn(paid, 2), delivered: rn(delivered, 2) };
}

export interface FamineReliefOutcome {
  remission: number;
  alms: number;
  grain: number;
  grainDelivered: number;
  /** Relief granted against the need's value (0..1): the State's coverage `r` (§4.4). */
  coverage: number;
  /** Shortfall left after the carried grain (0..1). */
  foodStress: number;
  /** A Union's alms and grain by the town (burg id) that paid them; absent for other forms. */
  paidByTown?: ReadonlyMap<number, number>;
}

/**
 * The year's relief for one State in famine (§4.2, §4.3). `alreadyGranted` is relief this State
 * granted earlier the same year (a debug force after the year's settlement), so only the rest of
 * this year's want is granted now. Outside a famine stage it clears the year's remission.
 */
export function settleFamineRelief(
  state: State,
  stage: "calm" | "watch" | "active" | "severe" | "recovering",
  shortfall: number,
  alreadyGranted = 0
): FamineReliefOutcome {
  const stricken = stage === "active" || stage === "severe";
  const need = getReliefNeed(state, shortfall);
  const none: FamineReliefOutcome = {
    remission: 0,
    alms: 0,
    grain: 0,
    grainDelivered: 0,
    coverage: 0,
    foodStress: rn(shortfall, 3)
  };
  if (!stricken || !(need.value > 0)) {
    if (!alreadyGranted) recordRelief(state, none, 0);
    return none;
  }
  const norm = getFormReliefNorm(state.form);
  const budget = Math.max(0, need.value * getReliefCover(state) - alreadyGranted);
  const paidThisYear =
    alreadyGranted > 0 ? (state.lastReliefByMeans?.alms ?? 0) + (state.lastReliefByMeans?.grain ?? 0) : 0;
  const payer =
    norm.payer === "towns"
      ? townsPayer(state, norm.treasuryShare)
      : statePayer(state, norm.treasuryShare, paidThisYear);

  // A State cannot forgo more poll tax than it asks; the rest of the remission share is not granted.
  const remittedThisYear = alreadyGranted > 0 ? (state.lastReliefByMeans?.remission ?? 0) : 0;
  const remissionRoom = Math.max(0, getYearlyPollTaxDemand(state) - remittedThisYear);
  const remission = rn(Math.min(budget * norm.remission, remissionRoom), 2);
  const cashWanted = budget * (norm.alms + norm.grain);
  const scale = cashWanted > 0 ? Math.min(1, payer.available() / cashWanted) : 0;
  const grainBudget = budget * norm.grain * scale;
  const almsBudget = budget * norm.alms * scale;

  const bought = buyReliefGrain(state, payer, grainBudget);
  let alms = 0;
  const almsAffordable = Math.min(almsBudget, payer.available());
  if (almsAffordable > 0) {
    const placed = payStateHouseholds(state.i, rn(almsAffordable, 2), "relief.alms", 1);
    // Paid only for what reached households: a State with no towns places none (payStateHouseholds).
    alms = placed > 0 ? payer.pay(placed, "relief.alms") : 0;
  }
  const granted = alreadyGranted + remission + alms + bought.paid;
  const covered = need.units > 0 ? Math.min(1, bought.delivered / need.units) : 0;
  const outcome: FamineReliefOutcome = {
    remission,
    alms: rn(alms, 2),
    grain: bought.paid,
    grainDelivered: bought.delivered,
    coverage: rn(Math.min(1, granted / need.value), 3),
    foodStress: rn(shortfall * (1 - covered), 3),
    paidByTown: payer.paidByTown
  };
  recordRelief(state, outcome, remission, alreadyGranted > 0);
  return outcome;
}

function recordRelief(state: State, outcome: FamineReliefOutcome, remission: number, topUp = false): void {
  const before = topUp ? state.lastReliefByMeans : undefined;
  const year = getSimulationYear();
  state.lastReliefByMeans = {
    year,
    remission: rn((before?.remission ?? 0) + outcome.remission, 2),
    alms: rn((before?.alms ?? 0) + outcome.alms, 2),
    grain: rn((before?.grain ?? 0) + outcome.grain, 2),
    grainDelivered: rn((before?.grainDelivered ?? 0) + outcome.grainDelivered, 2)
  };
  state.reliefCoverage = outcome.coverage;
  state.reliefRemissionCredit = rn((topUp ? (state.reliefRemissionCredit ?? 0) : 0) + remission, 2);
  state.lastDisasterRelief = rn(state.lastReliefByMeans.alms + state.lastReliefByMeans.grain, 2);
}

/** The relief this State granted this year so far (remission credit, alms and grain). */
export function getReliefGrantedThisYear(state: State): number {
  const relief = state.lastReliefByMeans;
  if (!relief || relief.year !== getSimulationYear()) return 0;
  return relief.remission + relief.alms + relief.grain;
}

/**
 * Poll tax the State forgoes this collection out of its year's remission (§4.3): takes up to
 * `demand` from the credit and returns it. The caller collects `demand` minus this.
 */
export function takeReliefRemission(state: State, demand: number): number {
  const credit = Math.max(0, state.reliefRemissionCredit ?? 0);
  if (!(credit > 0) || !(demand > 0)) return 0;
  const taken = rn(Math.min(credit, demand), 2);
  state.reliefRemissionCredit = rn(credit - taken, 2);
  return taken;
}
