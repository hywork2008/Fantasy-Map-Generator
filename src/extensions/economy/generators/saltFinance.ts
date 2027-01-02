import {
  getMarketCellColumn,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash, postStateCash, setStateCash } from "./accounts";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getMarketPriceLevel, getMoneyPriceLevelForMarket } from "./currencySufficiency";
import type { Good } from "./goods-generator";
import { claimsBy, readClaim, sumClaims, writeKeyedClaim } from "./marketClaims";
import { MARKET_MARGIN } from "./marketPricing";
import type { Market, TradeRouteSegment } from "./marketTypes";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import type { Saltworks } from "./saltLogisticsTypes";
import { getSaltOwnerAccount } from "./saltOwnership";
import { collectSaltTax, saltSmugglingShare } from "./saltPolicy";
import { getTransportCost } from "./tradeOpportunityEstimator";
import { calculateRouteDurationDays, getRouteDistanceKm } from "./tradeRouteDuration";
import { TradeRoutePlanner } from "./tradeRoutePlanner";

/** Settle positive invoices in cents, never below the physical purchase's quoted value. */
export const saltInvoice = (value: number): number => (value > 0 ? Math.ceil(value * 100 - 1e-8) / 100 : 0);
const cents = (value: number): number => Math.round(value * 100) / 100;
export function saltMarketCash(market: Market, committed: ReadonlyMap<number, number>): number {
  const t = market.marketTreasury;
  return Math.max(
    0,
    (t?.balance ?? 0) -
      (readClaim(t, "ruralGrain") ?? 0) -
      (committed.get(market.i) ?? 0) -
      sumClaims(t, ["trade"]) -
      saltPayable(market)
  );
}
/**
 * Months of a market's Salt provision its saltworks sell it on credit: Simulation settings
 * `saltCreditMonths` (docs/plan/salt-supply-calibration.md §3.2, docs/plan/salt-credit-reserve.md). Cash-only,
 * the autumn grain purchase emptied the treasuries and stopped the works until summer; at three months the
 * summer orders could not lay in the reserve the salt pans' idle months need.
 */
export function saltCreditMonths(): number {
  return getMarketSettings().saltCreditMonths;
}
/** Months of their Salt need a market lets the herds take on account, repaid from the month's allowance. */
export const SALT_LIVESTOCK_CREDIT_MONTHS = 3;
export function saltPayable(market: Market): number {
  return sumClaims(market.marketTreasury, ["salt"]);
}
/**
 * Credit left for a month whose provision costs `monthlyProvisionCost` landed. A market split between
 * states owes one Salt debt; each state's buying counts only its `share` of it, or every state's room
 * shrank by the whole market's debt (docs/plan/salt-supply-calibration.md §3.13).
 */
export function saltCreditRoom(market: Market, monthlyProvisionCost: number, share = 1): number {
  return Math.max(0, monthlyProvisionCost * saltCreditMonths() - saltPayable(market) * share);
}
function creditMarket(market: Market, amount: number): void {
  market.marketTreasury ??= { balance: 0 };
  postMarketCash(market.marketTreasury, amount, "salt.finance", null);
}
export function saltOwnerCash(operation: Saltworks): number {
  return Math.max(0, getSaltOwnerAccount(operation)?.balance ?? 0);
}

/** Owner pays only actual input purchases; every debit has an existing wallet as counterparty. */
export function paySaltInputs(
  operation: Saltworks,
  market: Market,
  wages: number,
  fuel: number,
  workers: readonly { burgId: number; share: number }[]
): void {
  const account = getSaltOwnerAccount(operation);
  if (!account || account.balance + 1e-8 < wages + fuel) throw new Error("Unfunded Salt production inputs");
  account.change(-wages - fuel);
  creditMarket(market, fuel);
  let paid = 0;
  workers.forEach((worker, index) => {
    const amount =
      index === workers.length - 1 ? cents(wages - paid) : Math.min(cents(wages - paid), cents(wages * worker.share));
    creditHouseholdWealth(worker.burgId, amount, "salt.inputs");
    paid = cents(paid + amount);
  });
  operation.monthlyWagesPaid = cents((operation.monthlyWagesPaid ?? 0) + wages);
  operation.monthlyFuelPaid = cents((operation.monthlyFuelPaid ?? 0) + fuel);
}

export interface SaltRoute {
  segments: TradeRouteSegment[];
  /** Length of the legs, km. */
  km: number;
  durationDays: number;
}

let saltRouteCache: { pack: object; stamp: string; routes: Map<string, SaltRoute | null> } | null = null;

/** Drops the routes: the cache checks only the month and `pack`, which a world replace keeps. */
export function clearSaltRouteCache(): void {
  saltRouteCache = null;
}

/**
 * The way Salt travels between two markets' centres: the road, river and sea legs trade takes, or a
 * straight overland track where the route graph has none (docs/plan/freight-per-km.md F3). Sea legs
 * follow the month's wind, so the cache lasts a month of one world.
 */
export function getSaltRoute(from: Market, to: Market): SaltRoute | null {
  if (from.i === to.i) return null;
  const world = getWorldContext();
  const stamp = `${getSimulationYear()}:${getSimulationMonth()}:${world.distanceScale}`;
  if (saltRouteCache?.pack !== world.pack || saltRouteCache.stamp !== stamp)
    saltRouteCache = { pack: world.pack, stamp, routes: new Map() };
  const key = `${from.i}:${to.i}`;
  const cached = saltRouteCache.routes.get(key);
  if (cached !== undefined) return cached;
  const a = world.pack.burgs[from.centerBurgId];
  const b = world.pack.burgs[to.centerBurgId];
  let route: SaltRoute | null = null;
  if (a && b) {
    const hasRouteGraph = Object.keys(world.pack.cells?.routes ?? {}).length > 0;
    const path = hasRouteGraph && a.cell !== b.cell ? TradeRoutePlanner.findRoutePath(a.cell, b.cell) : null;
    const segments: TradeRouteSegment[] = path?.segments.length
      ? path.segments.map(segment => ({
          type: segment.type,
          points: segment.points.map((p): TradeRouteSegment["points"][number] =>
            typeof p[2] === "number" ? [p[0], p[1], p[2]] : [p[0], p[1]]
          ),
          pavedShare: segment.pavedShare
        }))
      : [
          {
            type: "land",
            points: [
              [a.x, a.y, a.cell],
              [b.x, b.y, b.cell]
            ]
          }
        ];
    const km = getRouteDistanceKm(segments, world.distanceScale);
    const durationDays = calculateRouteDurationDays(segments, world.distanceScale);
    if (km > 0 && Number.isFinite(durationDays)) route = { segments, km, durationDays };
  }
  saltRouteCache.routes.set(key, route);
  return route;
}

/** Freight a bag pays over the route's legs, at the rate of each way (docs/plan/freight-per-km.md §3). */
export function saltFreightPerBag(from: Market, to: Market, salt: Good): number {
  const route = getSaltRoute(from, to);
  return route ? getTransportCost(route.km, salt, route.segments) : 0;
}

/** Cash-funded wholesale only. Legacy market stock belongs to that market, not to the works. */
export function paySaltWholesale(
  operation: Saltworks,
  from: Market,
  to: Market,
  importerId: number,
  bags: number,
  unitPrice: number,
  freightPerBag: number,
  fresh: boolean,
  cash = Infinity
): { goods: number; freight: number } {
  const goods = saltInvoice(bags * unitPrice);
  const freight = saltInvoice(bags * freightPerBag);
  if (from.i === to.i && !fresh) return { goods: 0, freight: 0 };
  const account = fresh ? getSaltOwnerAccount(operation) : null;
  if (fresh && !account) throw new Error("Invalid Salt seller ownership");
  creditMarket(to, -goods - freight);
  const states = getWorldContext().pack.states;
  const exporter = states[operation.stateId];
  // The retail market finances the importing state's purchase atomically; no new fiscal credit.
  if (importerId !== operation.stateId) {
    const importer = states[importerId];
    setStateCash(importer, (importer.treasury ?? 0) + goods + freight, "salt.importFinance");
    postStateCash(importer, -(goods + freight), "salt.importFinance", null);
  }
  setStateCash(exporter, (exporter.treasury ?? 0) + goods + freight, "salt.exportFinance");
  if (!fresh) {
    postStateCash(exporter, -goods, "salt.exportFinance", null);
    creditMarket(from, goods);
    postStateCash(exporter, -freight, "salt.exportFinance", null);
  } else {
    postStateCash(exporter, -(goods + freight), "salt.exportFinance", null);
    // What the market cannot pay now is owed to the works; the owner advances the carrier's freight.
    const owed = cents(Math.max(0, goods + freight - Math.max(0, cash)));
    if (owed > 0) {
      creditMarket(to, owed);
      writeKeyedClaim(
        to.marketTreasury!,
        "salt",
        operation.i,
        cents((claimsBy(to.marketTreasury, "salt")?.[operation.i] ?? 0) + owed)
      );
    }
    account!.change(goods + freight - owed);
    account!.change(-freight);
    operation.monthlyWholesaleReceived = cents((operation.monthlyWholesaleReceived ?? 0) + goods);
  }
  // The explicit Salt carrier uses the same local-household recipient as ordinary freight.
  creditHouseholdWealth(from.centerBurgId, freight, "salt.wholesaleFreight");
  operation.monthlyFreightPaid = cents((operation.monthlyFreightPaid ?? 0) + freight);
  return { goods, freight };
}

/** Actual household purchase. A state's share never spends another state's urban wallet. */
export function buyHouseholdSalt(
  market: Market,
  stateId: number,
  requested: number,
  stock: number,
  price: number
): {
  bags: number;
  paid: number;
  tax: number;
  farm: number;
  smuggled: number;
  legal: number;
  affordabilityGap: number;
} {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  const column = getMarketCellColumn();
  let ruralPeople = 0;
  for (const id of world.pack.cells.i) {
    if (world.pack.cells.h[id] >= 20 && world.pack.cells.state[id] === stateId && column[id] === market.i)
      ruralPeople += world.pack.cells.pop[id] * rate;
  }
  const towns = world.pack.burgs.filter(b => b?.i && !b.removed && b.market === market.i && (b.state ?? 0) === stateId);
  const people = towns.reduce(
    (sum, b) => sum + (b.population ?? 0) * rate * Math.max(1, world.urbanization ?? 1),
    ruralPeople
  );
  if (!(people > 0) || !(price > 0))
    return { bags: 0, paid: 0, tax: 0, farm: 0, smuggled: 0, legal: 0, affordabilityGap: 0 };
  const limit = Math.min(requested, Math.max(0, stock));
  const state = world.pack.states[stateId];
  const taxRate = Math.max(0, state?.saltPolicy?.taxRate ?? 0);
  const bypass = saltSmugglingShare(stateId, market);
  let bags = 0,
    paid = 0,
    tax = 0,
    smuggled = 0,
    legal = 0,
    affordabilityGap = 0;
  const buy = (share: number, wallet: number, debit: (amount: number) => number) => {
    const desired = limit * share;
    let remainingCash = wallet,
      bought = 0;
    const channel = (quantityLimit: number, rate: number) => {
      const unitPrice = price * (1 + rate);
      const quantity = Math.min(quantityLimit, Math.floor(remainingCash * 100 + 1e-8) / 100 / unitPrice);
      const cost = saltInvoice(quantity * unitPrice);
      if (!(quantity > 0) || cost > remainingCash + 1e-8) return 0;
      const actual = debit(cost);
      const supplied = (quantity * actual) / cost;
      const levy = Math.floor(((actual * rate) / (1 + rate)) * 100 + 1e-8) / 100;
      tax = cents(tax + levy);
      paid = cents(paid + actual);
      remainingCash = cents(remainingCash - actual);
      bought += supplied;
      return supplied;
    };
    smuggled += channel(desired * bypass, 0);
    legal += channel(Math.max(0, desired - bought), taxRate);
    affordabilityGap += taxRate > 0 ? Math.max(0, Math.min(desired, wallet / price) - bought) : 0;
    bags += bought;
  };
  for (const burg of towns)
    buy(
      ((burg.population ?? 0) * rate * Math.max(1, world.urbanization ?? 1)) / people,
      getHouseholdWealth(burg.i),
      amount => debitHouseholdWealth(burg.i, amount, "salt.householdBuy")
    );
  if (ruralPeople > 0)
    buy(ruralPeople / people, getRuralHouseholdWealth(market), amount =>
      debitRuralHouseholdWealth(market, amount, "salt.householdBuy")
    );
  creditMarket(market, cents(paid - tax));
  const receipt = collectSaltTax(stateId, tax);
  return { bags, paid, tax: receipt.tax, farm: receipt.farm, smuggled, legal, affordabilityGap };
}

/** A market's Salt value at its price levels: the value the works' quotes and the retail price start from. */
export function getSaltValuePrice(market: Market, good: Good): number {
  return good.value * getMarketPriceLevel(market) * getMoneyPriceLevelForMarket(market);
}

/**
 * Folds a purchase of `bags` at `unitCost` (wholesale and freight paid per bag) into the market's landed cost,
 * weighted by the `heldBags` it already holds or has on the way. The last cargo's cost alone swung the reference
 * between the works' cost and a far haul's, 0.03 to 0.5 a bag month by month (labor-per-good.md §10.36).
 */
export function recordSaltLanding(market: Market, salt: Good, bags: number, unitCost: number, heldBags: number): void {
  if (!(bags > 0) || !(unitCost >= 0)) return;
  const held = Math.max(0, heldBags);
  // Stock without a landed cost was made here or stood here from the start, and counts at the salt's value. At the first
  // haul's cost, a few bags from afar put the price of half a year's stock at seven times its value, and the keepers
  // could not pay for their herds' salt beside full stores (docs/analytics/cattle-after-rain-20261227.md §8).
  const previous = market.saltLandedUnitCost ?? getSaltValuePrice(market, salt);
  market.saltLandedUnitCost = held > 0 ? (previous * held + unitCost * bags) / (held + bags) : unitCost;
}

/**
 * What households and herd keepers pay a market for a bag of Salt: its price, which never falls below the landed cost,
 * and the retail margin every other good carries (`MARKET_MARGIN`). At the price alone the market sold at cost and
 * held the winter reserve and the herds' credit for nothing (docs/plan/livestock-salt-shortage.md §8). Stock moved
 * between markets stays at the price. Not rounded to cents like `customerBuyPrice`: a bag costs a few cents.
 */
export function saltRetailPrice(price: number): number {
  return price * (1 + MARKET_MARGIN);
}

/** Months of need in stock at which salt sells at its reference: less is scarce, more is plenty. */
const SALT_PRICE_STOCK_MONTHS = 3;

/**
 * Inelastic physical demand drives prices; inability to pay is not erased from that demand. The price is at its
 * reference with three months of need in stock, above it when scarcer, and never below the landed cost of the stock
 * (`saltLandedUnitCost`). Priced against three months alone, the winter reserve read as a glut and the price fell
 * below the landed cost (labor-per-good.md §10.36); priced against the nine months of the reserve, inland markets that
 * never fill it sold at twice their landed cost and the farms could not buy their herds' salt
 * (docs/analytics/livestock-salt-reach-20261219.md).
 */
export function priceSalt(market: Market, good: Good, monthlyNeed: number): void {
  market.goods[good.i] ??= { stock: 0, price: good.value };
  const stock = market.goods[good.i];
  const landed = market.saltLandedUnitCost ?? 0;
  const reference = Math.max(getSaltValuePrice(market, good), landed);
  const pressure = Math.max(
    0.5,
    Math.min(4, (monthlyNeed * SALT_PRICE_STOCK_MONTHS) / Math.max(monthlyNeed, stock.stock, 0.0001))
  );
  stock.price = Math.max(
    reference * 0.5,
    landed,
    Math.min(reference * 4, (stock.price || reference) * 0.8 + reference * pressure * 0.2)
  );
}
