/**
 * The Tools the markets hold at world birth (docs/plan/iron-distribution.md §5 J-1.11): as the start grain and money
 * (foodProduction.ts seedFoodLedgerBootstrap) let the first months run before the harvest and the trade, a market opens
 * with `startToolsStockMonths` of what its town and farms ask a month (settleIronwareBuyers), while its smiths come up
 * to the wear. Asked already carries the state's iron tools share (option D1), so a people without iron gets little.
 *
 * Only a state able to keep its craftsmen tooled gets it: the start Tools of its markets may be worth at most
 * `startToolsTreasuryShare` of its start treasury, and a state that cannot pay the whole gets the share it can. Lands
 * without a state have no treasury and get none. Nothing is paid: the stock comes from before the map, as the start
 * grain does. Runs from settleStartProvisioning, once, on an unadvanced world.
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { laborPeople } from "./craftScale";
import { getEconomyStartProfile } from "./economyStartMode";
import { getCultivatedHectaresByMarket } from "./farmToolsDemand";
import { getFarmToolsMonthlyOrder } from "./farmToolsOrder";
import { isGoodEnabled } from "./goods-generator";
import { getTownIronwareMonthlyLots } from "./ironwareTradeDemand";
import { setStock } from "./stockMoves";

export interface StartToolsPlan {
  /** Sets each market would get with every state able to pay, by market id. */
  asked: Map<number, number>;
  /** Share each state can pay, 0..1, by state id. */
  stateScale: Map<number, number>;
  /** Sets each market gets, by market id. */
  seeded: Map<number, number>;
}

/** Each state's start treasury: the treasury when set, else what the start profile gives it (taxes-generator.ts). */
function startTreasury(state: { treasury?: number; urban?: number; rural?: number }): number {
  if (state.treasury !== undefined) return Math.max(0, state.treasury);
  const profile = getEconomyStartProfile(getWorldContext().options);
  return Math.max(0, ((state.urban || 0) + (state.rural || 0)) * profile.stateTreasuryPerPopulation);
}

/** The start Tools of every market, without seeding them. */
export function planStartToolsStock(): StartToolsPlan | null {
  const tools = getGoods().find(good => good.name === "Tools");
  const plan: StartToolsPlan = { asked: new Map(), stateScale: new Map(), seeded: new Map() };
  if (!tools || !isGoodEnabled(tools)) return null;
  const settings = getMarketSettings();
  const months = Math.max(0, settings.startToolsStockMonths);
  if (!(months > 0)) return plan;
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const burgs = world.pack.burgs ?? [];
  const states = world.pack.states ?? [];
  const hectares = getCultivatedHectaresByMarket();

  // A market's towns' people by state, so a market across a border is shared by its states.
  const peopleByMarket = new Map<number, Map<number, number>>();
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    const byState = peopleByMarket.get(burg.market) ?? new Map<number, number>();
    byState.set(burg.state ?? 0, (byState.get(burg.state ?? 0) ?? 0) + Math.max(0, burg.population ?? 0));
    peopleByMarket.set(burg.market, byState);
  }

  const costByState = new Map<number, number>();
  for (const market of getMarkets()) {
    if (!market) continue;
    const byState = peopleByMarket.get(market.i);
    const people = byState ? [...byState.values()].reduce((sum, value) => sum + value, 0) : 0;
    const town = getTownIronwareMonthlyLots("Tools", market, laborPeople(people, rate)).town;
    const farm = getFarmToolsMonthlyOrder(market, hectares.get(market.i) ?? 0).requested;
    const asked = (town + farm) * months;
    if (!(asked > 0) || !byState || !(people > 0)) continue;
    plan.asked.set(market.i, asked);
    for (const [stateId, statePeople] of byState)
      costByState.set(stateId, (costByState.get(stateId) ?? 0) + (asked * tools.value * statePeople) / people);
  }

  const share = Math.max(0, settings.startToolsTreasuryShare);
  for (const [stateId, cost] of costByState) {
    const state = states[stateId];
    const scale =
      stateId && state?.i && !state.removed && cost > 0 ? Math.min(1, (startTreasury(state) * share) / cost) : 0;
    plan.stateScale.set(stateId, scale);
  }
  for (const [marketId, asked] of plan.asked) {
    const byState = peopleByMarket.get(marketId);
    if (!byState) continue;
    const people = [...byState.values()].reduce((sum, value) => sum + value, 0);
    let scale = 0;
    for (const [stateId, statePeople] of byState) scale += ((plan.stateScale.get(stateId) ?? 0) * statePeople) / people;
    if (scale > 0) plan.seeded.set(marketId, asked * scale);
  }
  return plan;
}

/** Seeds the start Tools; never takes stock away. Returns the plan. */
export function seedStartToolsStock(): StartToolsPlan | null {
  const plan = planStartToolsStock();
  const tools = getGoods().find(good => good.name === "Tools");
  if (!plan || !tools) return plan;
  for (const market of getMarkets()) {
    const units = market ? (plan.seeded.get(market.i) ?? 0) : 0;
    if (!(units > 0)) continue;
    market.goods[tools.i] ??= { stock: 0, price: tools.value };
    const row = market.goods[tools.i];
    setStock(row, tools.i, rn(Math.max(row.stock, units), 4), "start.provisioning");
  }
  return plan;
}
