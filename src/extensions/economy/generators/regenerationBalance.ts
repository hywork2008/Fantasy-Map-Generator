/**
 * What a regeneration must keep (docs/plan/economy/regeneration-balance.md §4.1): read before and after it, a
 * re-partition (`組み替え`) leaves the money, the claims and the goods where they were in total, and every record
 * that names an owner names one that exists.
 *
 * 1. Money: the accounts (moneyBalances.ts) plus the money held outside them — the wages set aside by transport
 *    build orders, the escort and cull contracts' escrow, and the stake of trade expeditions still at sea.
 * 2. Claims: what is owed, by kind, and the capital locked and put up in escrow, read from the books and from the
 *    cargo; the creditor of each claim exists.
 * 3. Goods: by Good, the markets' stock (staples from the granaries), warehouse lots, cargo on the road, salt on the
 *    way, the materials of transport orders, the smelters' held ingots, the farms' own flax and wool, the
 *    returnable containers, and the characters' belongings. The towns' shelves copy the markets' stock and are not
 *    added; their copies are checked against the markets' stock instead.
 * 4. Owners: the markets, towns, States, characters and saltworks the records name exist.
 *
 * Read-only: nothing here writes the world.
 */

import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { readRoster } from "@/extensions/characters/roster/runtime";
import { getRuralHouseholdFoodStock } from "@/extensions/economy/context/agriculture";
import { getWorldContext } from "@/extensions/economy/context/economyApi";
import { getMintLedgers, getOverseasExpeditions } from "@/extensions/economy/context/fiscal";
import {
  getMineOperations,
  getSaltShipments,
  getSaltworks,
  getSmelterOperations
} from "@/extensions/economy/context/industry";
import {
  getCullActiveContracts,
  getEscortActiveContracts,
  getPatronageDeposits
} from "@/extensions/economy/context/knowledge";
import { getSlaughterLedger } from "@/extensions/economy/context/slaughter";
import {
  getBurgMarketLedgers,
  getCaravans,
  getExportStagingLots,
  getMarkets,
  getMerchantTransportLedgers,
  getMerchantVesselOwnerships,
  getTransportAssetOrders
} from "@/extensions/economy/context/trade";
import { getGoods } from "@/extensions/economy/economyContext";
import { currentStocks } from "./goodsBalanceLedger";
import { getLivestockLotLedger } from "./livestockLots";
import { claimsBy, craftClaims, readClaim } from "./marketClaims";
import type { MarketTreasury } from "./marketTypes";
import { type MoneyBalances, readMoneyBalances } from "./moneyBalances";
import { isRetailInventoryDirty, validateRetailInventory } from "./retailInventory";

/** Money held outside the accounts. */
export interface OffAccountMoney {
  /** Wages transport build orders set aside at funding and have not paid yet (`TransportAssetOrder.reservedWages`). */
  transportOrderWages: number;
  /** Treasury put up for named escorts and hunters (`EscortActiveContract.escrow`, `CullActiveContract.escrow`). */
  escortEscrow: number;
  cullEscrow: number;
  /** The stake of trade expeditions still outbound (`OverseasExpedition.buyCost`, `purpose === "trade"`). */
  tradeExpeditionStake: number;
}

export const CLAIM_KINDS = [
  // A market's claims (payables.ts). `titheGrain` and `landTaxGrain` are parts of `ruralGrain` and `grainTrade` part of `trade`.
  "ruralGrain",
  "titheGrain",
  "landTaxGrain",
  "ruralHay",
  "ruralGoods",
  "craft",
  "salt",
  "trade",
  "grainTrade",
  "ruralSaltReceivable",
  // Grain units in a granary owned by another market's merchants (`FoodLedger.consignedGrain`).
  "consignedGrain",
  // What the towns' workshops owe their market (`BurgMarketLedger.craftCredit.owed`).
  "craftCredit",
  // Town goods held on consignment, worth at the consignment price, and the farms' hay sold for them.
  "craftConsigned",
  "ruralHayConsignedLots",
  // Characters' principal in the merchant houses (`TradeCapitalAccount.characterPrincipal`).
  "characterPrincipal"
] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

/** The same amount read from the market's books and from the cargo it was locked or put up for. */
export interface BooksAndCargo {
  books: number;
  cargo: number;
  /** Markets and cargo rows added, each rounded to the hundredth on its own. */
  rows: number;
}

export interface RegenerationBalance {
  accounts: MoneyBalances;
  offAccount: OffAccountMoney;
  /** The accounts and the money outside them. */
  money: number;
  claims: Record<ClaimKind, number>;
  tradeCapitalLocked: BooksAndCargo;
  tradeEscrow: BooksAndCargo;
  /**
   * Units by holding: `good:<id>` for Goods, `container:<kind>` for returnable containers, `home:flax` and
   * `home:wool` for the farm families' own fibre, `rural:grain` for their own grain reserve, `parishGrain:<crop id>` for the parishes' tithe grain in the barns.
   */
  goods: Record<string, number>;
  /** The towns' shelf copies are being laid out again (the check of the copies waits for it). */
  retailMirrorPending: boolean;
  /** Market and Good whose shelf copies do not add up to the market's stock, when not pending. */
  retailMirrorIssues: { marketId: number; goodId: number; expected: number; actual: number }[];
  /** Each record that names an owner that does not exist, as `<record>: <owner>`. */
  missingOwners: string[];
}

export interface RegenerationBalanceOptions {
  /** Market ids Shipbuilding holds merchant hull orders for (`ShipbuildingRuntimeState.merchantHullOrders`). */
  merchantHullOrderMarketIds?: readonly number[];
}

const finite = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const sum = (values: Iterable<number>): number => {
  let total = 0;
  for (const value of values) total += finite(value);
  return total;
};

export function readOffAccountMoney(): OffAccountMoney {
  return {
    transportOrderWages: sum(getTransportAssetOrders().map(order => order.reservedWages ?? 0)),
    escortEscrow: sum(getEscortActiveContracts().map(contract => contract.escrow)),
    cullEscrow: sum(getCullActiveContracts().map(contract => contract.escrow)),
    tradeExpeditionStake: sum(
      getOverseasExpeditions()
        .filter(expedition => expedition.purpose === "trade" && expedition.state === "outbound")
        .map(expedition => expedition.buyCost)
    )
  };
}

const KEYED = new Set<ClaimKind>(["salt", "trade", "grainTrade"]);

function treasuryClaim(treasury: MarketTreasury | undefined, kind: ClaimKind): number {
  if (!treasury) return 0;
  if (kind === "craft") {
    let total = 0;
    for (const byGood of Object.values(craftClaims(treasury) ?? {}))
      for (const [, worth] of Object.values(byGood)) total += finite(worth);
    return total;
  }
  if (KEYED.has(kind)) return sum(Object.values(claimsBy(treasury, kind as "salt" | "trade" | "grainTrade") ?? {}));
  if (kind === "craftConsigned") {
    let total = 0;
    for (const byBurg of Object.values(treasury.craftConsigned ?? {}))
      for (const [, worth] of Object.values(byBurg)) total += finite(worth);
    return total;
  }
  if (kind === "ruralHayConsignedLots") return finite(treasury.ruralHayConsignedLots);
  if (kind === "characterPrincipal") return sum(Object.values(treasury.tradeCapitalAccount?.characterPrincipal ?? {}));
  return finite(readClaim(treasury, kind as Parameters<typeof readClaim>[1]));
}

function readClaims(): Record<ClaimKind, number> {
  const claims = Object.fromEntries(CLAIM_KINDS.map(kind => [kind, 0])) as Record<ClaimKind, number>;
  for (const market of getMarkets()) {
    for (const kind of CLAIM_KINDS) claims[kind] += treasuryClaim(market.marketTreasury, kind);
    claims.consignedGrain += sum(Object.values(market.foodLedger?.consignedGrain ?? {}));
  }
  claims.craftCredit = sum(getBurgMarketLedgers().map(ledger => ledger.craftCredit?.owed ?? 0));
  return claims;
}

/** Caravans still holding their cargo. */
const liveCaravans = () => getCaravans().filter(caravan => caravan.state !== "arrived" && caravan.state !== "lost");

function readBooksAndCargo(): { locked: BooksAndCargo; escrow: BooksAndCargo } {
  const locked = { books: 0, cargo: 0, rows: 0 };
  const escrow = { books: 0, cargo: 0, rows: 0 };
  let rows = getMarkets().length;
  for (const market of getMarkets()) {
    locked.books += finite(market.marketTreasury?.tradeCapitalLocked);
    escrow.books += finite(market.marketTreasury?.tradeEscrow);
  }
  for (const caravan of liveCaravans())
    for (const item of caravan.payload) {
      rows++;
      locked.cargo += finite(item.lockedCapital);
      escrow.cargo += finite(item.escrowAmount);
    }
  for (const lot of getExportStagingLots()) {
    rows++;
    locked.cargo += finite(lot.lockedCapital);
    escrow.cargo += finite(lot.escrowAmount);
  }
  locked.rows = escrow.rows = rows;
  return { locked, escrow };
}

function readGoods(): Record<string, number> {
  const goods: Record<string, number> = {};
  const add = (key: string, units: unknown) => {
    const value = finite(units);
    if (value) goods[key] = (goods[key] ?? 0) + value;
  };
  const addInventory = (inventory: Record<number, number> | undefined) => {
    for (const [goodId, units] of Object.entries(inventory ?? {})) add(`good:${goodId}`, units);
  };

  for (const [goodId, units] of currentStocks()) add(`good:${goodId}`, units);
  for (const lot of getExportStagingLots()) add(`good:${lot.goodId}`, lot.units);
  for (const caravan of liveCaravans()) {
    // Spoiled in port while waiting for a ship: taken off the cargo when it sails or is sold.
    const spoiled = caravan.loading?.portSpoiledUnits ?? {};
    for (const item of caravan.payload) add(`good:${item.goodId}`, item.units);
    for (const [goodId, units] of Object.entries(spoiled)) add(`good:${goodId}`, -finite(units));
  }
  const salt = getGoods().find(good => good.name === "Salt");
  if (salt)
    for (const shipment of getSaltShipments())
      if (shipment.status === "inTransit") add(`good:${salt.i}`, shipment.bags);
  for (const order of getTransportAssetOrders()) addInventory(order.reservedMaterials);
  for (const smelter of getSmelterOperations()) addInventory(smelter.heldIngots);
  // The farm families' own grain reserve, lots by cell (not market stock).
  add("rural:grain", sum(getRuralHouseholdFoodStock()));

  for (const market of getMarkets()) {
    add("home:flax", market.gardenFlaxStock);
    add("home:wool", market.homeWoolStock);
    add("home:cheese", market.homeCheeseStock);
    for (const [cropId, units] of Object.entries(market.foodLedger?.parishGrainStore ?? {}))
      add(`parishGrain:${cropId}`, units);
    add("landTaxGrain", market.foodLedger?.landTaxStore);
    const containers = market.returnableContainerLedger;
    if (!containers) continue;
    add("container:wineCask", containers.wineCasksInService);
    add("container:beerCask", containers.beerCasksInService);
    for (const [drink, row] of Object.entries(containers.orchardCasks ?? {}))
      add(`container:${drink}Cask`, row?.inService);
    const circulation = containers.circulation;
    if (!circulation) continue;
    for (const [kind, units] of Object.entries(circulation.empties)) add(`container:${kind}`, units);
    for (const byKind of [...Object.values(circulation.filled), ...Object.values(circulation.shipped)])
      for (const [kind, units] of Object.entries(byKind ?? {})) add(`container:${kind}`, units);
  }

  const characterIds = new Set<number>();
  if (hasCharactersContext())
    for (const character of getSimulationCharacters()) {
      characterIds.add(character.i);
      addInventory(character.inventory);
    }
  // A person left out of the world keeps their belongings on their seat until they come back.
  for (const slot of readRoster()?.slots ?? [])
    if (slot.retainedAssets && (slot.characterId === undefined || !characterIds.has(slot.characterId)))
      addInventory(slot.retainedAssets.inventory);
  return goods;
}

function readMissingOwners(options: RegenerationBalanceOptions): string[] {
  const { pack } = getWorldContext();
  const markets = new Set(getMarkets().map(market => market.i));
  const burgs = new Set((pack.burgs ?? []).filter(burg => burg?.i && !burg.removed).map(burg => burg.i as number));
  const states = new Set((pack.states ?? []).filter(state => state?.i && !state.removed).map(state => state.i));
  const saltworks = new Set(getSaltworks().map(works => works.i));
  const characters = hasCharactersContext() ? new Set(getSimulationCharacters().map(character => character.i)) : null;
  const out: string[] = [];
  const need = (set: Set<number>, kind: string, id: unknown, record: string) => {
    if (!set.has(Number(id))) out.push(`${record}: ${kind} ${id}`);
  };
  const market = (id: unknown, record: string) => need(markets, "market", id, record);
  const burg = (id: unknown, record: string) => need(burgs, "burg", id, record);
  const state = (id: unknown, record: string) => need(states, "state", id, record);
  const character = (id: unknown, record: string) => {
    if (characters && id !== null && id !== undefined) need(characters, "character", id, record);
  };
  // `market:<id>`, `fleet:<market id>:<asset>` and `character:<id>` in livestock and carcass records.
  const holder = (ref: string | null | undefined, record: string) => {
    const [kind, id] = (ref ?? "").split(":");
    if (kind === "market" || kind === "fleet") market(id, record);
    else if (kind === "character") character(id, record);
  };

  for (const caravan of liveCaravans()) {
    const record = `caravan ${caravan.i}`;
    if (caravan.sellerType === "market") market(caravan.seller, `${record} seller`);
    if (caravan.buyerType === "market") market(caravan.buyer, `${record} buyer`);
    if (caravan.transportDispatcherMarketId !== undefined)
      market(caravan.transportDispatcherMarketId, `${record} dispatcher`);
  }
  for (const lot of getExportStagingLots()) {
    market(lot.marketId, `export lot ${lot.id}`);
    market(lot.destinationMarketId, `export lot ${lot.id} destination`);
  }
  for (const shipment of getSaltShipments()) {
    if (shipment.status !== "inTransit") continue;
    market(shipment.fromMarketId, `salt shipment ${shipment.i} from`);
    market(shipment.toMarketId, `salt shipment ${shipment.i} to`);
    need(saltworks, "saltworks", shipment.saltworksId, `salt shipment ${shipment.i}`);
  }
  for (const works of getSaltworks()) {
    market(works.marketId, `saltworks ${works.i}`);
    if (works.owner?.kind === "state") state(works.owner.id, `saltworks ${works.i} owner`);
    if (works.owner?.kind === "burg") burg(works.owner.id, `saltworks ${works.i} owner`);
  }
  for (const ledger of getMerchantTransportLedgers()) market(ledger.marketId, "transport ledger");
  for (const order of getTransportAssetOrders()) market(order.marketId, `transport order ${order.id}`);
  for (const owner of getMerchantVesselOwnerships())
    if (owner.ownerKind === "market") market(owner.ownerId, `hull ${owner.shipHullId} owner`);
  for (const id of options.merchantHullOrderMarketIds ?? []) market(id, "merchant hull order");
  for (const mine of getMineOperations()) {
    market(mine.marketId, `mine ${mine.i}`);
    burg(mine.burgId, `mine ${mine.i}`);
  }
  for (const smelter of getSmelterOperations()) {
    market(smelter.marketId, `smelter ${smelter.i}`);
    burg(smelter.burgId, `smelter ${smelter.i}`);
  }
  for (const mint of getMintLedgers())
    if (mint.mintMarketId !== null && mint.mintMarketId !== undefined)
      market(mint.mintMarketId, `mint of state ${mint.stateId}`);
  for (const expedition of getOverseasExpeditions())
    if (expedition.state === "outbound") market(expedition.portMarketId, `expedition ${expedition.id}`);
  for (const deposit of getPatronageDeposits()) {
    character(deposit.characterId, `patronage deposit ${deposit.i}`);
    burg(deposit.burgId, `patronage deposit ${deposit.i}`);
    state(deposit.stateId, `patronage deposit ${deposit.i}`);
  }
  for (const contract of getEscortActiveContracts()) {
    burg(contract.burgId, `escort contract ${contract.i}`);
    character(contract.characterId, `escort contract ${contract.i}`);
  }
  for (const contract of getCullActiveContracts()) {
    burg(contract.burgId, `cull contract ${contract.i}`);
    character(contract.characterId, `cull contract ${contract.i}`);
  }
  for (const ledger of getBurgMarketLedgers()) {
    burg(ledger.burgId, "town ledger");
    market(ledger.marketId, `town ledger of burg ${ledger.burgId}`);
  }

  for (const each of getMarkets()) {
    const record = `market ${each.i}`;
    const treasury = each.marketTreasury;
    for (const id of Object.keys(claimsBy(treasury, "trade") ?? {})) market(id, `${record} trade claim`);
    for (const id of Object.keys(claimsBy(treasury, "grainTrade") ?? {})) market(id, `${record} grain trade claim`);
    for (const id of Object.keys(claimsBy(treasury, "salt") ?? {}))
      need(saltworks, "saltworks", id, `${record} salt claim`);
    for (const id of Object.keys(craftClaims(treasury) ?? {})) burg(id, `${record} craft claim`);
    for (const byBurg of Object.values(treasury?.craftConsigned ?? {}))
      for (const id of Object.keys(byBurg)) burg(id, `${record} consigned craft goods`);
    for (const id of Object.keys(treasury?.tradeCapitalAccount?.characterPrincipal ?? {}))
      character(id, `${record} house principal`);
    for (const id of Object.keys(each.foodLedger?.consignedGrain ?? {})) market(id, `${record} consigned grain`);
  }

  for (const lot of Object.values(getLivestockLotLedger()?.lots ?? {})) {
    const record = `livestock lot ${lot.id}`;
    market(lot.marketId, record);
    holder(lot.locationId, `${record} location`);
    holder(lot.ownerId, `${record} owner`);
  }
  for (const [id, portion] of Object.entries(getSlaughterLedger()?.portions ?? {})) {
    holder(portion.locationId, `carcass portion ${id} location`);
    holder(portion.ownerId, `carcass portion ${id} owner`);
  }
  return out;
}

/** Reads the four quantities of §4.1 from the running world. */
export function readRegenerationBalance(options: RegenerationBalanceOptions = {}): RegenerationBalance {
  const accounts = readMoneyBalances();
  const offAccount = readOffAccountMoney();
  const { locked, escrow } = readBooksAndCargo();
  const retailMirrorPending = isRetailInventoryDirty();
  return {
    accounts,
    offAccount,
    money: sum(Object.values(accounts)) + sum(Object.values(offAccount)),
    claims: readClaims(),
    tradeCapitalLocked: locked,
    tradeEscrow: escrow,
    goods: readGoods(),
    retailMirrorPending,
    retailMirrorIssues: retailMirrorPending ? [] : validateRetailInventory(),
    missingOwners: readMissingOwners(options)
  };
}

export type RegenerationInvariant = "money" | "claims" | "goods" | "owners";

export interface RegenerationBreach {
  invariant: RegenerationInvariant;
  key: string;
  before: number;
  after: number;
}

export interface RegenerationCompareOptions {
  /**
   * Claims a re-partition cancelled because debtor and creditor became one market, by kind: the total may fall by
   * exactly this much.
   */
  cancelledClaims?: Partial<Record<ClaimKind, number>>;
}

/**
 * Float error over many rounded accounts: a hundredth of a unit, or a millionth of the amount when larger. Every
 * real leak seen in the §3.1 measurement is far above it.
 */
const tolerance = (a: number, b: number) => Math.max(0.01, 1e-6 * Math.max(Math.abs(a), Math.abs(b)));
const differs = (a: number, b: number) => Math.abs(a - b) > tolerance(a, b);

/**
 * What a re-partition broke between `before` and `after`: the money total, each claim kind (less what was
 * cancelled), the books against the cargo after it, each holding of goods, the towns' shelf copies, and the owners
 * missing after it that were not missing before. Empty when it kept §4.1.
 */
export function compareRegenerationBalance(
  before: RegenerationBalance,
  after: RegenerationBalance,
  options: RegenerationCompareOptions = {}
): RegenerationBreach[] {
  const out: RegenerationBreach[] = [];
  if (differs(before.money, after.money))
    out.push({ invariant: "money", key: "total", before: before.money, after: after.money });

  for (const kind of CLAIM_KINDS) {
    const expected = before.claims[kind] - finite(options.cancelledClaims?.[kind]);
    if (differs(expected, after.claims[kind]))
      out.push({ invariant: "claims", key: kind, before: expected, after: after.claims[kind] });
  }
  // The books against the cargo, up to each row's rounding: `before` is the cargo's side, `after` the books'.
  for (const [key, pair] of [
    ["tradeCapitalLocked", after.tradeCapitalLocked],
    ["tradeEscrow", after.tradeEscrow]
  ] as const)
    if (Math.abs(pair.cargo - pair.books) > Math.max(0.01, 0.005 * pair.rows))
      out.push({ invariant: "claims", key, before: pair.cargo, after: pair.books });

  for (const key of new Set([...Object.keys(before.goods), ...Object.keys(after.goods)])) {
    const was = before.goods[key] ?? 0;
    const is = after.goods[key] ?? 0;
    if (differs(was, is)) out.push({ invariant: "goods", key, before: was, after: is });
  }
  for (const issue of after.retailMirrorIssues)
    out.push({
      invariant: "goods",
      key: `shelfCopy:${issue.marketId}:${issue.goodId}`,
      before: issue.expected,
      after: issue.actual
    });

  const missingBefore = new Set(before.missingOwners);
  for (const owner of after.missingOwners)
    if (!missingBefore.has(owner)) out.push({ invariant: "owners", key: owner, before: 0, after: 1 });
  return out;
}
