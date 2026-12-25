/**
 * A market's claims: what it owes (docs/plan/economy/advance-time-economy-pipeline.md §4.4) and the livestock salt
 * its farms owe it.
 *
 * - The farms, for grain bought on credit (`ruralGrain`; `titheGrain` is the parishes' part of it,
 *   `landTaxGrain` the lords'), for hay
 *   (`ruralHay`) and for wool, honey and fibres (`ruralGoods`).
 * - The towns, for consigned goods that have sold (`craft`, by town then good, as [units, worth]).
 * - The saltworks, for salt bought on credit (`salt`, by saltworks id).
 * - Other markets' merchant houses, for cargo bought on credit (`trade`, by creditor market id); `grainTrade` is the
 *   part of it owed for merchant grain.
 * - `ruralSaltReceivable`: the livestock salt the farms took on account (they owe the market).
 * - `ruralGoodsReceivable`: the household drink and food the farms took on account (they owe the market).
 * - `townGoods`: the household drink and food the town households took on account, by town (they owe the market).
 *
 * Only this module touches where a claim is stored, so the storage can change without the callers. A call site keeps
 * its own arithmetic (a refactor must not change a number): it reads a claim, computes, and writes it back. The
 * repayments, which need the creditors' accounts, are in payables.ts.
 */

import { rn } from "@/extensions/hostUtils";
import type { Market, MarketClaims, MarketTreasury } from "./marketTypes";

/** A claim held as one amount. */
export type ScalarClaim =
  | "ruralGrain"
  | "titheGrain"
  | "landTaxGrain"
  | "ruralHay"
  | "ruralGoods"
  | "ruralSaltReceivable"
  | "ruralGoodsReceivable";

/** A claim held as an amount per creditor. */
export type KeyedClaim = "salt" | "trade" | "grainTrade" | "townGoods";

/** [units, worth] of one good a town consigned and the market sold. */
export type CraftClaimRow = [number, number];

export type CraftClaims = NonNullable<MarketClaims["craft"]>;

export const openClaims = (treasury: MarketTreasury): MarketClaims => {
  treasury.claims ??= {};
  return treasury.claims;
};

/** The claim (undefined when the market never held one; the farms' grain credit reads as 0). */
export function readClaim(treasury: MarketTreasury | undefined, kind: ScalarClaim): number | undefined {
  if (!treasury) return undefined;
  const value = treasury.claims?.[kind];
  return kind === "ruralGrain" ? (value ?? 0) : value;
}

export function writeClaim(treasury: MarketTreasury, kind: ScalarClaim, value: number): void {
  openClaims(treasury)[kind] = value;
}

/** The claims per creditor (undefined when there are none). Write them with writeKeyedClaim / dropKeyedClaim. */
export function claimsBy(
  treasury: MarketTreasury | undefined,
  kind: KeyedClaim
): Readonly<Record<string, number>> | undefined {
  return treasury?.claims?.[kind];
}

/** Sets what is owed to one creditor, creating the record when there is none. */
export function writeKeyedClaim(treasury: MarketTreasury, kind: KeyedClaim, key: string | number, value: number): void {
  const claims = openClaims(treasury);
  claims[kind] ??= {};
  claims[kind][key] = value;
}

/** Removes one creditor's claim (the record stays, empty or not; pruneKeyedClaims removes it). */
export function dropKeyedClaim(treasury: MarketTreasury | undefined, kind: KeyedClaim, key: string | number): void {
  if (treasury?.claims?.[kind]) delete treasury.claims[kind][key];
}

/** Removes the record when no creditor is left in it. */
export function pruneKeyedClaims(treasury: MarketTreasury, kind: KeyedClaim): void {
  const record = treasury.claims?.[kind];
  if (record && !Object.keys(record).length) delete treasury.claims![kind];
}

/** Closes every claim of a market that is gone (its creditors were paid or written off by the caller). */
export function clearClaims(treasury: MarketTreasury): void {
  delete treasury.claims;
}

/** The towns' consignment claims (undefined when there are none). */
export function craftClaims(treasury: MarketTreasury | undefined): Readonly<CraftClaims> | undefined {
  return treasury?.claims?.craft;
}

/** Opens the towns' consignment claims, empty when there are none. */
export function ensureCraftClaims(treasury: MarketTreasury): void {
  openClaims(treasury).craft ??= {};
}

/** A town is owed `units` more of a sold consignment, worth `worth`. */
export function addCraftClaim(
  treasury: MarketTreasury,
  burgId: number,
  goodId: number,
  units: number,
  worth: number
): void {
  const claims = openClaims(treasury);
  claims.craft ??= {};
  const byGood = claims.craft[burgId] ?? {};
  claims.craft[burgId] = byGood;
  const owed = byGood[goodId] ?? [0, 0];
  byGood[goodId] = [owed[0] + units, rn(owed[1] + worth, 2)];
}

/** The absorbing market owes the towns what the dissolved one owed them. */
export function mergeCraftClaims(from: MarketTreasury, target: MarketTreasury): void {
  const source = craftClaims(from);
  if (!source) return;
  const claims = openClaims(target);
  claims.craft ??= {};
  const table = claims.craft;
  for (const [outer, rows] of Object.entries(source)) {
    const into = table[+outer] ?? {};
    table[+outer] = into;
    for (const [inner, row] of Object.entries(rows)) {
      const held = into[+inner] ?? [0, 0];
      into[+inner] = [held[0] + row[0], rn(held[1] + row[1], 2)];
    }
  }
}

/** Owed per kind, each creditor counted at no less than 0. */
function owed(treasury: MarketTreasury | undefined, kind: ScalarClaim | KeyedClaim | "craft"): number[] {
  if (!treasury) return [];
  if (kind === "craft") {
    const out: number[] = [];
    for (const byGood of Object.values(craftClaims(treasury) ?? {}))
      for (const [, worth] of Object.values(byGood)) out.push(Math.max(0, worth));
    return out;
  }
  if (kind === "salt" || kind === "trade" || kind === "grainTrade")
    return Object.values(claimsBy(treasury, kind as KeyedClaim) ?? {}).map(value => Math.max(0, value));
  return [Math.max(0, readClaim(treasury, kind as ScalarClaim) ?? 0)];
}

/** What the market owes for `kinds`, added in the order given (each creditor at no less than 0). */
export function sumClaims(
  treasury: MarketTreasury | undefined,
  kinds: readonly (ScalarClaim | KeyedClaim | "craft")[]
): number {
  let total = 0;
  for (const kind of kinds) for (const value of owed(treasury, kind)) total += value;
  return total;
}

/** The farms' grain credit and the parishes' and lords' parts of it, after a farmgate purchase not fully paid in cash. */
export function accrueFarmgateCredit(
  treasury: MarketTreasury,
  unpaid: number,
  titheOwed: number,
  cap: number,
  landTaxOwed = 0
): void {
  writeClaim(treasury, "ruralGrain", rn(readClaim(treasury, "ruralGrain")! + unpaid, 2));
  if (titheOwed > 0) writeClaim(treasury, "titheGrain", rn((readClaim(treasury, "titheGrain") ?? 0) + titheOwed, 2));
  if (landTaxOwed > 0)
    writeClaim(treasury, "landTaxGrain", rn((readClaim(treasury, "landTaxGrain") ?? 0) + landTaxOwed, 2));
  // Grain on credit that has not sold within about a year (given to penniless farm families, milled, spoiled) is no
  // longer owed: the debt is a claim, not money, and without this cap it grew without bound
  // (docs/plan/initial-wealth-calibration.md §5.2). The written-off credit falls on parish, lords and families by
  // their shares of it.
  const grain = readClaim(treasury, "ruralGrain")!;
  if (grain > cap) {
    const tithe = readClaim(treasury, "titheGrain");
    if (tithe) writeClaim(treasury, "titheGrain", rn((tithe * cap) / grain, 2));
    const landTax = readClaim(treasury, "landTaxGrain");
    if (landTax) writeClaim(treasury, "landTaxGrain", rn((landTax * cap) / grain, 2));
    writeClaim(treasury, "ruralGrain", cap);
  }
}

/** A town's households take household goods worth `amount` on account: they owe the market it (§10.33). */
export function addTownGoodsReceivable(market: Market, burgId: number, amount: number): void {
  if (!(amount > 0)) return;
  market.marketTreasury ??= { balance: 0 };
  const due = claimsBy(market.marketTreasury, "townGoods")?.[burgId] ?? 0;
  writeKeyedClaim(market.marketTreasury, "townGoods", burgId, rn(due + amount, 2));
}

/** The farm families take household goods worth `amount` on account: they owe the market it (§10.32). */
export function addRuralGoodsReceivable(market: Market, amount: number): void {
  if (!(amount > 0)) return;
  market.marketTreasury ??= { balance: 0 };
  writeClaim(
    market.marketTreasury,
    "ruralGoodsReceivable",
    rn((readClaim(market.marketTreasury, "ruralGoodsReceivable") ?? 0) + amount, 2)
  );
}

/** Moves the farms' claims on a dissolved market to the one absorbing it (the other claims move with the treasury). */
export function mergeClaims(from: MarketTreasury, target: MarketTreasury): void {
  writeClaim(target, "ruralGrain", rn(readClaim(target, "ruralGrain")! + readClaim(from, "ruralGrain")!, 2));
  for (const kind of ["titheGrain", "landTaxGrain", "ruralHay", "ruralGoods"] as const) {
    const value = readClaim(from, kind);
    if (value) writeClaim(target, kind, rn((readClaim(target, kind) ?? 0) + value, 2));
  }
}
