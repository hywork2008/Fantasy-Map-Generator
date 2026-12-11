/**
 * Economy's market, treasury and transport debug commands (docs/plan/simulation-debug-commands.md
 * §5.5, §5.6). Goods and money they create or destroy go through stockMoves.ts / granaryMoves.ts /
 * accounts.ts under the `debug` channel, money also to the `external` account, so the stock and
 * money checks see them as moves across the world's edge (§8).
 */

import { getSliceArray, setSliceArray } from "@/extensions/economy/context/economyApi";
import { getGoods, getMarketById, getWorldContext } from "@/extensions/economy/economyContext";
import { postExternal, setStateCash } from "@/extensions/economy/generators/accounts";
import { syncStapleFoodMarketStock } from "@/extensions/economy/generators/foodCoLoad";
import { getStapleFoodGood } from "@/extensions/economy/generators/foodProduction";
import type { Good } from "@/extensions/economy/generators/goods-generator";
import { granaryGoodId, granaryStock } from "@/extensions/economy/generators/goodsAnnualBalance";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { markRetailInventoryDirty } from "@/extensions/economy/generators/retailInventory";
import { adjustGranaryForDebug } from "@/extensions/economy/generators/stapleCropInventory";
import { postStock, replaceStockRow, setStock } from "@/extensions/economy/generators/stockMoves";
import { StrategicProcurement } from "@/extensions/economy/generators/strategicProcurement";
import {
  type ForeignProcurementMode,
  getMarketStateId
} from "@/extensions/economy/generators/strategicProcurementPolicy";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { DEBUG_LEDGER_CHANNEL, defineDebugCommand, registerDebugUnpinHandler } from "@/simulation/debug/debugState";

const ECONOMY = "economy";
const FOREIGN_MODES: readonly ForeignProcurementMode[] = ["domesticOnly", "alliesAndNeutral", "unrestricted"];
/** Economy slice field of the pinned market prices (§3.3). */
export const DEBUG_PRICE_PINS_FIELD = "debugPricePins";

/** Economy slice field of the pinned State treasuries (payment-verification-scenarios.md §11). */
export const DEBUG_TREASURY_PINS_FIELD = "debugTreasuryPins";

export interface DebugTreasuryPin {
  stateId: number;
  amount: number;
}

export interface DebugPricePin {
  marketId: number;
  goodId: number;
  price: number;
}

type Payload = Record<string, unknown>;

function payloadOf(value: unknown, command: string): Payload {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${command} needs an object payload`);
  return value as Payload;
}

function finite(input: Payload, key: string, min = Number.NEGATIVE_INFINITY): number {
  const value = input[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < min)
    throw new Error(`${key} must be a number${min > Number.NEGATIVE_INFINITY ? ` ${min} or more` : ""}`);
  return value;
}

function optionalBoolean(input: Payload, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`${key} must be true or false`);
  return value;
}

function checkedMode(input: Payload): "set" | "add" {
  const mode = input.mode ?? "set";
  if (mode !== "set" && mode !== "add") throw new Error("mode must be set or add");
  return mode;
}

function marketById(value: unknown): Market {
  const market = Number.isInteger(value) ? getMarketById(value as number) : undefined;
  if (!market) throw new Error(`No market ${String(value)}`);
  return market;
}

/** A Good by id or by name (case-insensitive), §5. */
function goodOf(value: unknown): Good {
  const goods = getGoods();
  const good =
    typeof value === "number"
      ? goods.find(candidate => candidate.i === value)
      : typeof value === "string"
        ? goods.find(candidate => candidate.name.toLowerCase() === value.toLowerCase())
        : undefined;
  if (!good) throw new Error(`No good ${String(value)}`);
  return good;
}

function liveState(value: unknown) {
  const state =
    Number.isInteger(value) && (value as number) > 0 ? getWorldContext().pack.states[value as number] : undefined;
  if (!state || state.removed) throw new Error(`No live state ${String(value)}`);
  return state;
}

const isStaple = (good: Good) => Boolean(good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"));

function rejectStaple(good: Good, command: string): void {
  if (isStaple(good))
    throw new Error(`${command} does not carry ${good.name}: staples live in the granary; use debug.markets.setStock`);
}

/** The market's row of a Good, opened (posted) at its base value when the market has none. */
function marketRow(market: Market, good: Good): { stock: number; price: number } {
  return (
    market.goods[good.i] ?? replaceStockRow(market.goods, good.i, { stock: 0, price: good.value }, DEBUG_LEDGER_CHANNEL)
  );
}

/**
 * `debug.markets.setStock`. A staple with a granary is written in the granary (its market rows
 * are copies that the next sync would put back), then the copies are synced; any other Good in
 * its market row.
 */
function setMarketStock(value: unknown) {
  const input = payloadOf(value, "debug.markets.setStock");
  const market = marketById(input.marketId);
  const good = goodOf(input.good);
  const units = finite(input, "units");
  const mode = checkedMode(input);
  if (mode === "set" && units < 0) throw new Error("units must be 0 or more with mode set");
  const ledger = market.foodLedger;
  if (ledger && isStaple(good)) {
    const bookedAs = granaryGoodId(ledger, good.i);
    if (bookedAs !== good.i)
      throw new Error(`Market ${market.i}'s granary keeps ${good.name} as good ${String(bookedAs)}; set that one`);
    const before = granaryStock(ledger)[good.i] ?? 0;
    const delta = mode === "set" ? units - before : units;
    const changed = adjustGranaryForDebug(ledger, good.i, delta, good.value);
    const staple = getStapleFoodGood();
    if (staple) syncStapleFoodMarketStock(market, staple.i, staple.value);
    return {
      changed: changed !== 0,
      result: { id: market.i, good: good.i, granary: granaryStock(ledger)[good.i] ?? 0, changed }
    };
  }
  const row = marketRow(market, good);
  const before = row.stock || 0;
  if (mode === "set") setStock(row, good.i, units, DEBUG_LEDGER_CHANNEL);
  else postStock(row, good.i, Math.max(-before, units), DEBUG_LEDGER_CHANNEL, 2);
  markRetailInventoryDirty(market.i);
  return { changed: row.stock !== before, result: { id: market.i, good: good.i, stock: row.stock } };
}

function getPricePins(): DebugPricePin[] {
  return getSliceArray<DebugPricePin>(DEBUG_PRICE_PINS_FIELD);
}

function setPricePins(pins: DebugPricePin[]): void {
  setSliceArray(DEBUG_PRICE_PINS_FIELD, pins);
}

/** Removes a market's pin of a Good; true when there was one. Drops the field when none is left. */
function dropPricePin(marketId: number, goodId: number): boolean {
  const pins = getPricePins();
  const kept = pins.filter(pin => pin.marketId !== marketId || pin.goodId !== goodId);
  if (kept.length === pins.length) return false;
  setPricePins(kept);
  return true;
}

function getTreasuryPins(): DebugTreasuryPin[] {
  return getSliceArray<DebugTreasuryPin>(DEBUG_TREASURY_PINS_FIELD);
}

/** Removes a State's treasury pin; true when there was one. */
function dropTreasuryPin(stateId: number): boolean {
  const pins = getTreasuryPins();
  const kept = pins.filter(pin => pin.stateId !== stateId);
  if (kept.length === pins.length) return false;
  setSliceArray(DEBUG_TREASURY_PINS_FIELD, kept);
  return true;
}

/** Writes `next` into a State's treasury; the change comes from (or goes to) outside the world. */
function writeStateTreasury(state: Parameters<typeof setStateCash>[0], next: number): number {
  const before = state.treasury || 0;
  if (next === before) return 0;
  setStateCash(state, next, DEBUG_LEDGER_CHANNEL);
  postExternal(-(next - before), DEBUG_LEDGER_CHANNEL);
  return next - before;
}

/**
 * Writes every pinned price back into its market row and every pinned treasury back into its
 * State. Runs after each monthly settlement and at the end of every day (simulation.ts), so a value
 * the day's trade moved is pinned again before the next day; inside one day the trade sees the
 * moved value (§3.3, simulation-debug-commands.md §16). A treasury written back is a move across
 * the world's edge under `debug`, as `debug.economy.setStateTreasury` is.
 */
export function applyEconomyDebugPins(): void {
  for (const pin of getTreasuryPins()) {
    const state = getWorldContext().pack.states?.[pin.stateId];
    if (state && !state.removed) writeStateTreasury(state, pin.amount);
  }
  const pins = getPricePins();
  if (!pins.length) return;
  for (const pin of pins) {
    const row = getMarketById(pin.marketId)?.goods[pin.goodId];
    if (row && row.price !== pin.price) {
      row.price = pin.price;
      markRetailInventoryDirty(pin.marketId);
    }
  }
}

/** `debug.markets.setPrice`. `pin: false` (default) writes once and drops an earlier pin. */
function setMarketPrice(value: unknown) {
  const input = payloadOf(value, "debug.markets.setPrice");
  const market = marketById(input.marketId);
  const good = goodOf(input.good);
  const price = finite(input, "price", 0);
  const pin = optionalBoolean(input, "pin") ?? false;
  const row = marketRow(market, good);
  const changed = row.price !== price;
  row.price = price;
  markRetailInventoryDirty(market.i);
  let pinChanged = dropPricePin(market.i, good.i);
  if (pin) {
    setPricePins([...getPricePins(), { marketId: market.i, goodId: good.i, price }]);
    pinChanged = true;
  }
  return { changed: changed || pinChanged, result: { id: market.i, good: good.i, price, pin } };
}

/**
 * `debug.economy.setStateTreasury`: the change comes from (or goes to) outside the world. `pin: true`
 * keeps the treasury at the written amount, written back daily and after each settlement
 * (`applyEconomyDebugPins()`); `pin: false` (default) writes once and drops an earlier pin.
 */
function setStateTreasury(value: unknown) {
  const input = payloadOf(value, "debug.economy.setStateTreasury");
  const state = liveState(input.stateId);
  const amount = finite(input, "amount");
  const mode = checkedMode(input);
  const pin = optionalBoolean(input, "pin") ?? false;
  const before = state.treasury || 0;
  const next = mode === "set" ? amount : before + amount;
  if (!(next >= 0)) throw new Error("A treasury cannot go below 0");
  const change = writeStateTreasury(state, next);
  let pinChanged = dropTreasuryPin(state.i);
  if (pin) {
    setSliceArray(DEBUG_TREASURY_PINS_FIELD, [...getTreasuryPins(), { stateId: state.i, amount: next }]);
    pinChanged = true;
  }
  return { changed: change !== 0 || pinChanged, result: { id: state.i, treasury: next, change, pin } };
}

function failed(command: string, outcome: { reason: string; sourceMarketId?: number; modes?: string[] }): never {
  const where = [
    outcome.sourceMarketId !== undefined ? `source market ${outcome.sourceMarketId}` : "",
    outcome.modes?.length ? `route ${outcome.modes.join("+")}` : ""
  ].filter(Boolean);
  throw new Error(`${command} failed: ${outcome.reason}${where.length ? ` (${where.join(", ")})` : ""}`);
}

/** `debug.procurement.order` (§5.6). A failure throws with its reason (noRoute, noTransport, ...). */
function procurementOrder(value: unknown) {
  const input = payloadOf(value, "debug.procurement.order");
  const state = liveState(input.stateId);
  const destination = marketById(input.destinationMarketId);
  const good = goodOf(input.good);
  rejectStaple(good, "debug.procurement.order");
  const units = finite(input, "units", 0);
  const outcome = StrategicProcurement.debugDispatch({
    stateId: state.i,
    destination,
    good,
    units,
    sourceMarketId: input.sourceMarketId === undefined ? undefined : marketById(input.sourceMarketId).i,
    pay: true,
    ignoreTreasury: optionalBoolean(input, "ignoreTreasury"),
    ignorePolicy: optionalBoolean(input, "ignorePolicy")
  });
  if ("reason" in outcome) failed("debug.procurement.order", outcome);
  return { changed: true, result: { id: outcome.orderId, ...outcome } };
}

/** `debug.procurement.setPolicy` */
function procurementPolicy(value: unknown) {
  const input = payloadOf(value, "debug.procurement.setPolicy");
  const state = liveState(input.stateId);
  if (!FOREIGN_MODES.includes(input.foreignProcurement as ForeignProcurementMode))
    throw new Error(`foreignProcurement must be ${FOREIGN_MODES.join(", ")}`);
  const changed = StrategicProcurement.setForeignProcurementForDebug(
    state.i,
    input.foreignProcurement as ForeignProcurementMode
  );
  return { changed, result: { id: state.i, foreignProcurement: input.foreignProcurement } };
}

/**
 * `debug.trade.dispatch`. `caravan` (default) sends a caravan with no money moving (an order of
 * purpose `debug` for the destination's State, foreign policy ignored); `instant` moves the
 * stock now. Either way `units` is cut to the source's stock (§5.6).
 */
function tradeDispatch(value: unknown) {
  const input = payloadOf(value, "debug.trade.dispatch");
  const from = marketById(input.fromMarketId);
  const to = marketById(input.toMarketId);
  if (from === to) throw new Error("fromMarketId and toMarketId are the same market");
  const good = goodOf(input.good);
  rejectStaple(good, "debug.trade.dispatch");
  const units = finite(input, "units", 0);
  const mode = input.mode ?? "caravan";
  if (mode !== "caravan" && mode !== "instant") throw new Error("mode must be caravan or instant");
  if (mode === "instant") {
    const source = from.goods[good.i];
    const moved = Math.min(units, source?.stock ?? 0);
    if (!source || !(moved > 0)) failed("debug.trade.dispatch", { reason: "noSupply" });
    postStock(source, good.i, -moved, "debug.dispatch", 2);
    postStock(marketRow(to, good), good.i, moved, "debug.dispatch", 2);
    markRetailInventoryDirty(from.i);
    markRetailInventoryDirty(to.i);
    return { changed: true, result: { id: to.i, units: moved, mode } };
  }
  const outcome = StrategicProcurement.debugDispatch({
    stateId: getMarketStateId(to, getWorldContext().pack.burgs),
    destination: to,
    good,
    units,
    sourceMarketId: from.i,
    pay: false,
    ignorePolicy: true
  });
  if ("reason" in outcome) failed("debug.trade.dispatch", outcome);
  return { changed: true, result: { id: outcome.caravanId, ...outcome, mode } };
}

const command = (name: string, execute: ExtensionCommandDefinition["execute"]) =>
  defineDebugCommand({ extensionId: ECONOMY, name, topics: ["extension.economy", "simulation.clock"], execute });

const MARKET_DEBUG_COMMANDS: readonly ExtensionCommandDefinition[] = [
  command("debug.markets.setStock", setMarketStock),
  command("debug.markets.setPrice", setMarketPrice),
  defineDebugCommand({
    extensionId: ECONOMY,
    name: "debug.economy.setStateTreasury",
    topics: ["extension.economy", "simulation.states", "simulation.clock"],
    execute: setStateTreasury
  }),
  command("debug.procurement.order", procurementOrder),
  command("debug.procurement.setPolicy", procurementPolicy),
  command("debug.trade.dispatch", tradeDispatch)
];

/** `debug.unpin` of a price: `id` is `{ marketId, good }`. */
function unpinPrice(id: unknown): boolean {
  if (!id || typeof id !== "object") return false;
  const { marketId, good } = id as { marketId?: unknown; good?: unknown };
  if (!Number.isInteger(marketId)) return false;
  return dropPricePin(marketId as number, goodOf(good).i);
}

/** `debug.unpin` of a treasury: `id` is the State's id. */
function unpinTreasury(id: unknown): boolean {
  return Number.isInteger(id) ? dropTreasuryPin(id as number) : false;
}

/** Registers the commands and the unpin handlers; returns the function that removes them. */
export function registerMarketDebugCommands(register: (command: ExtensionCommandDefinition) => () => void): () => void {
  const unregister = [
    ...MARKET_DEBUG_COMMANDS.map(definition => register(definition)),
    registerDebugUnpinHandler("debug.markets.setPrice", unpinPrice),
    registerDebugUnpinHandler("debug.economy.setStateTreasury", unpinTreasury)
  ];
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
