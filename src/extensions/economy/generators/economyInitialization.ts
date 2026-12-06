/**
 * The economy's initialization (`初期化`, docs/plan/economy/regeneration-balance.md §4.3, §14): the economy is made
 * again from its start, as a new map makes it, in a world whose map, towns, States and people stay.
 *
 * 1. clearEconomyForInitialization() empties every money account through accounts.ts, so each kind's change is
 *    posted, and posts all the money it removed (the accounts and the money held outside them) as going to the
 *    `external` account. The markets' stock and granaries are posted as gone. The States' money and debt fields
 *    and the Characters' belongings go too. Then the economy's slice is emptied, all but the Goods catalogue: the
 *    markets, cargo, claims, orders, contracts, buildings, herds, knowledge and caches with it.
 * 2. The caller runs the economy's generation steps, as at a new map (simulation.ts).
 * 3. closeEconomyInitialization() posts all the money that now exists as coming from `external`, and the stock the
 *    generation steps made without posting it as arrived.
 *
 * With a money ledger attached around the three, each account kind's change equals what was posted for it, and the
 * kinds' changes with the money held outside the accounts sum to minus what `external` received.
 */

import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { readRoster } from "@/extensions/characters/roster/runtime";
import { getEconomySlice, getWorldContext } from "@/extensions/economy/context/economyApi";
import { getGuildKnowledgeStocks } from "@/extensions/economy/context/knowledge";
import { getBurgMarketLedgers, getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { EXTENSION_ENTITY_SLICE_DEFINITIONS, EXTENSION_SLICE_DEFINITIONS } from "@/runtime/extensionStateSlices";
import { simEvents } from "@/simulation/events";
import {
  dropTradeEscrow,
  postExternal,
  setBurgCash,
  setCharacterCash,
  setDepartmentCash,
  setGuildCash,
  setLordPurseCash,
  setMarketCash,
  setRuralHouseholdCash,
  setStateCash,
  setStatePurseCash,
  setTradeCapital,
  setUrbanHouseholdCash
} from "./accounts";
import { granaryStock } from "./goodsAnnualBalance";
import { granaryGoodIds } from "./goodsBalanceLedger";
import { reportGranary } from "./granaryMoves";
import { readMoneyBalances } from "./moneyBalances";
import { releaseAllPersonalCash } from "./personalCash";
import { readOffAccountMoney } from "./regenerationBalance";
import { getLordPurses } from "./rightsOwnership";
import {
  addStockLedger,
  isStockLedgerAttached,
  reportStockArrived,
  reportStockGone,
  type StockStore
} from "./stockMoves";

/** The ledgers' channel for what the initialization removed. */
export const ECONOMY_INITIALIZATION_RESET = "economy.initialize.reset";
/** The ledgers' channel for what the initialization made: the money from `external`, the stock not posted. */
export const ECONOMY_INITIALIZATION_SEED = "economy.initialize.seed";

/** Told to the other extensions before the economy's slice is emptied: they let go of what names its markets. */
export const ECONOMY_REINITIALIZING_EVENT = "fmg:economy-reinitializing";

/** Slice fields the initialization keeps: the Goods catalogue is the user's table of rules, not the economy's state. */
const KEPT_SLICE_FIELDS = ["goods"] as const;

/**
 * A State's money and debt (types/models.ts). A new map's States have none of them; the economy's generation and
 * first fiscal cycle set them. Political standing (legitimacy, unrest, coup risk) is the State's history and stays.
 */
const STATE_MONEY_FIELDS = [
  "treasury",
  "householdPurse",
  "departmentBalances",
  "publicDebt",
  "creditPoolBalance",
  "primaryMoneylenderId",
  "primaryMoneylenderName",
  "debtInterestRate",
  "debtRateNegotiation",
  "debtMissedInterestCycles",
  "debtInDefault",
  "foreignDebt",
  "foreignLoans",
  "foreignDebtInDefault",
  "lastForeignDebtIssued",
  "lastForeignDebtInterest",
  "lastForeignDebtRepaid",
  "lastBondMarketIssue"
] as const;

const finite = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** All the money: the accounts and the money held outside them. */
function readAllMoney(): number {
  let total = 0;
  for (const value of Object.values(readMoneyBalances())) total += finite(value);
  for (const value of Object.values(readOffAccountMoney())) total += finite(value);
  return total;
}

/** Each Good's stock by store, as the settlement report counts it (goodsBalanceLedger.ts currentStocks). */
function readStoreStocks(): Map<string, { goodId: number; store: StockStore; units: number }> {
  const out = new Map<string, { goodId: number; store: StockStore; units: number }>();
  const add = (goodId: number, store: StockStore, units: number) => {
    if (!units) return;
    const key = `${store}:${goodId}`;
    const row = out.get(key) ?? { goodId, store, units: 0 };
    row.units += units;
    out.set(key, row);
  };
  const granaryGoods = granaryGoodIds();
  const goods = getGoods();
  for (const market of getMarkets()) {
    if (!market?.goods) continue;
    const ledger = market.foodLedger;
    for (const good of goods) {
      if (ledger && granaryGoods.has(good.i)) continue;
      add(good.i, "market", finite(market.goods[good.i]?.stock));
    }
    if (!ledger) continue;
    for (const [goodId, units] of Object.entries(granaryStock(ledger))) add(Number(goodId), "granary", finite(units));
  }
  return out;
}

function clearStates(): void {
  for (const state of getWorldContext().pack.states ?? []) {
    if (!state?.i) continue;
    if (state.treasury) setStateCash(state, 0, ECONOMY_INITIALIZATION_RESET);
    if (state.householdPurse) setStatePurseCash(state, 0, ECONOMY_INITIALIZATION_RESET);
    const departments = state.departmentBalances as Record<string, number> | undefined;
    for (const key of Object.keys(departments ?? {}))
      if (departments![key]) setDepartmentCash(departments!, key, 0, ECONOMY_INITIALIZATION_RESET);
    const fields = state as unknown as Record<string, unknown>;
    for (const field of STATE_MONEY_FIELDS) delete fields[field];
  }
}

function clearBurgs(): void {
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (!burg?.i) continue;
    if (burg.treasury) setBurgCash(burg, 0, ECONOMY_INITIALIZATION_RESET);
    delete burg.treasury;
  }
}

function clearCharacters(): void {
  releaseAllPersonalCash(ECONOMY_INITIALIZATION_RESET);
  if (!hasCharactersContext()) return;
  for (const character of getSimulationCharacters()) {
    if (character.wealth) setCharacterCash(character, 0, ECONOMY_INITIALIZATION_RESET);
    if (character.inventory) character.inventory = {};
  }
  // A person left out of the world keeps their belongings on their seat (regenerationBalance.ts readGoods).
  for (const slot of readRoster()?.slots ?? []) if (slot.retainedAssets?.inventory) slot.retainedAssets.inventory = {};
}

/** The accounts the economy's slice holds, set to 0 through the ledger before the slice is emptied. */
function clearSliceAccounts(): void {
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (treasury) {
      if (treasury.balance) setMarketCash(treasury, 0, ECONOMY_INITIALIZATION_RESET);
      if (treasury.tradeWorkingCapital) setTradeCapital(treasury, 0, ECONOMY_INITIALIZATION_RESET);
      dropTradeEscrow(treasury, ECONOMY_INITIALIZATION_RESET);
    }
    if (market.foodLedger?.ruralHouseholdWealth)
      setRuralHouseholdCash(market.foodLedger, 0, ECONOMY_INITIALIZATION_RESET);
  }
  for (const ledger of getBurgMarketLedgers())
    if (ledger.householdWealth) setUrbanHouseholdCash(ledger, 0, ECONOMY_INITIALIZATION_RESET);
  for (const guild of getGuildKnowledgeStocks())
    if (guild.treasury) setGuildCash(guild, 0, ECONOMY_INITIALIZATION_RESET);
  const purses = getLordPurses();
  for (const key of Object.keys(purses))
    if (purses[key]) setLordPurseCash(purses, key, 0, ECONOMY_INITIALIZATION_RESET);
}

/** The markets' stock and granaries leave with the slice: posted as gone. */
function reportStockGoneWithSlice(): void {
  if (!isStockLedgerAttached()) return;
  const granaryGoods = granaryGoodIds();
  for (const market of getMarkets()) {
    if (!market?.goods) continue;
    const ledger = market.foodLedger;
    for (const [goodId, row] of Object.entries(market.goods)) {
      const id = Number(goodId);
      if (ledger && granaryGoods.has(id)) continue;
      reportStockGone(id, finite(row?.stock), ECONOMY_INITIALIZATION_RESET);
    }
    reportGranary(ledger, ECONOMY_INITIALIZATION_RESET, "gone");
  }
}

/**
 * Empties the economy's slice in place, all but the Goods catalogue, and puts back the defaults a new map's slice
 * starts with. The object stays: the pack's legacy fields (`pack.caravans`, …) and the towns' `production` read it
 * through accessors bound to it (runtime/extensionStateSlices.ts bindExtensionStateSlices), and a read of a missing
 * array field returns a detached empty array that a push would lose.
 */
function emptySlice(): void {
  const slice = getEconomySlice();
  if (!slice) return;
  const entityFields = EXTENSION_ENTITY_SLICE_DEFINITIONS.filter(definition => definition.extensionId === "economy");
  const kept = new Set<string>([...KEPT_SLICE_FIELDS, ...entityFields.map(definition => definition.sliceField)]);
  for (const key of Object.keys(slice)) if (!kept.has(key)) delete slice[key];
  for (const definition of EXTENSION_SLICE_DEFINITIONS)
    if (definition.extensionId === "economy" && !(definition.legacyField in slice))
      slice[definition.legacyField] = definition.defaultValue();
  // Each town's accessor holds this record: clear its values, not the record.
  for (const definition of entityFields) {
    const values = slice[definition.sliceField];
    if (!values || typeof values !== "object") continue;
    for (const key of Object.keys(values)) (values as Record<string, unknown>)[key] = definition.defaultValue();
  }
}

/** What clearEconomyForInitialization() hands to closeEconomyInitialization(). */
export interface EconomyInitialization {
  /** The stock posted while the generation steps ran, by `${store}:${goodId}`; null when no stock ledger listens. */
  readonly postedStock: Map<string, number> | null;
  readonly stopStockWatch: () => void;
}

/** Step 1: empties the economy and its slice. Returns what step 3 needs. */
export function clearEconomyForInitialization(): EconomyInitialization {
  const removed = readAllMoney();
  clearStates();
  clearBurgs();
  clearCharacters();
  clearSliceAccounts();
  reportStockGoneWithSlice();
  // The money held outside the accounts (orders' wages, contracts' escrow, expeditions' stake) goes with the slice.
  postExternal(removed, ECONOMY_INITIALIZATION_RESET);
  simEvents.dispatchEvent(new CustomEvent(ECONOMY_REINITIALIZING_EVENT));
  emptySlice();

  if (!isStockLedgerAttached()) return { postedStock: null, stopStockWatch: () => undefined };
  const postedStock = new Map<string, number>();
  const stopStockWatch = addStockLedger({
    post(goodId, _channel, delta, store) {
      const key = `${store}:${goodId}`;
      postedStock.set(key, (postedStock.get(key) ?? 0) + delta);
    }
  });
  return { postedStock, stopStockWatch };
}

/** Step 3: posts the money made as coming from `external`, and the stock made without a posted write. */
export function closeEconomyInitialization({ postedStock, stopStockWatch }: EconomyInitialization): void {
  stopStockWatch();
  postExternal(-readAllMoney(), ECONOMY_INITIALIZATION_SEED);
  if (!postedStock) return;
  const current = readStoreStocks();
  for (const key of new Set([...current.keys(), ...postedStock.keys()])) {
    const [store, goodId] = key.split(":") as [StockStore, string];
    const unposted = (current.get(key)?.units ?? 0) - (postedStock.get(key) ?? 0);
    if (Math.abs(unposted) > 1e-9) reportStockArrived(Number(goodId), unposted, ECONOMY_INITIALIZATION_SEED, store);
  }
}
