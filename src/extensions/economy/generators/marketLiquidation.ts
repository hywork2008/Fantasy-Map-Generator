/**
 * A market removed in the editor with no market left to take it over (Markets.removeMarket: the last market, or one
 * whose land no other market reaches) is wound up, not dropped (docs/plan/economy/orphaned-asset-attribution.md §3.1
 * "最後の 1 市場を消す時の手順", §4 item 3; settlement-remaining-tasks.md T24):
 * 1. its open transport build orders are cancelled (materials back to its shelves, unpaid wages back to its cash),
 *    and the cash set aside for cargo comes back to its cash;
 * 2. its creditors are paid from its cash, pro rata when it cannot pay all: the farms (grain, hay, rural goods; the
 *    parish its part of the grain), the towns for consigned goods sold, the saltworks' owners, other markets' houses.
 *    What it cannot pay, and the livestock salt its farms owed it, is written off;
 * 3. its merchant house gives all of its capital back as a monthly return does: investors, merchants, its own share
 *    to its cash;
 * 4. its cash goes to the lord of its centre town (getTownLordAccount; a free town's own treasury), or, when that
 *    lord is gone, where the town's money goes back to by its state's form (removedTownAccount);
 * 5. its farm households' purse and its parish's purse go to the households of the towns in its land by population,
 *    else to the custody account of the state holding most of its land, else outside the world;
 * 6. its goods, granary and containers leave the world (`market.removed`): there is no market to hold them.
 * After the land is redrawn, a town left with no market keeps no household ledger (syncBurgMarketLedgers): its
 * households' purse goes to its state's custody account, and what its workshops owed the market is written off
 * (releaseMarketlessTowns).
 */
import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { getBurgMarketLedgers } from "@/extensions/economy/context/trade";
import {
  getMarketCellColumn,
  getMarkets,
  getSaltworks,
  getTransportAssetOrders,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import {
  postBurgCash,
  postCharacterCash,
  postExternal,
  postLordPurseCash,
  postMarketCash,
  postRuralHouseholdCash,
  postTradeCapital,
  postTradeEscrow,
  postUrbanHouseholdCash
} from "./accounts";
import { getBurgMarketLedger } from "./burgMarketLedgers";
import { parishPurseKey, payLandlords } from "./lordsDues";
import { claimsBy, clearClaims, craftClaims, readClaim } from "./marketClaims";
import { reportMarketHoldingsGone } from "./marketDissolution";
import type { Market, MarketTreasury } from "./marketTypes";
import { liquidateTradeCapital } from "./merchantTradeCapital";
import { payRemovedTown, removedTownAccount, type WriteOffs } from "./orphanedAssets";
import { creditStateCustody } from "./personalCash";
import { getLordPurses, getTownLordAccount } from "./rightsOwnership";
import { getSaltOwnerAccount } from "./saltOwnership";
import { TransportAssetOrders } from "./transportAssetOrders";

const CHANNEL = "market.removed";

const positive = (value: number | undefined): number => (value !== undefined && value > 0 ? value : 0);

/** Pays a living merchant; false when there is none (the house keeps the share). */
function creditMerchant(characterId: number, amount: number): boolean {
  const merchant = hasCharactersContext()
    ? getSimulationCharacters().find(c => c.i === characterId && !c.dead)
    : undefined;
  if (!merchant) return false;
  postCharacterCash(merchant, amount, CHANNEL);
  return true;
}

type Creditor = { owed: number; pay: (amount: number) => void };

/** Step 2: the market's creditors, as payees of what it owes them. A creditor that is gone is left out (written off). */
function listCreditors(market: Market, treasury: MarketTreasury): Creditor[] {
  const creditors: Creditor[] = [];
  const farms = market.foodLedger;
  const toFarms = (amount: number) => {
    if (farms) postRuralHouseholdCash(farms, amount, CHANNEL, null);
  };
  const grain = positive(readClaim(treasury, "ruralGrain"));
  const tithe = Math.min(grain, positive(readClaim(treasury, "titheGrain")));
  const landTax = Math.min(grain - tithe, positive(readClaim(treasury, "landTaxGrain")));
  if (farms) {
    creditors.push({ owed: grain - tithe - landTax, pay: toFarms });
    creditors.push({ owed: positive(readClaim(treasury, "ruralHay")), pay: toFarms });
    creditors.push({ owed: positive(readClaim(treasury, "ruralGoods")), pay: toFarms });
  }
  creditors.push({
    owed: tithe,
    pay: amount => postLordPurseCash(getLordPurses(), parishPurseKey(market.i), amount, CHANNEL, null)
  });
  creditors.push({ owed: landTax, pay: amount => payLandlords(market, amount, CHANNEL) });

  const burgs = getWorldContext().pack.burgs as Burg[];
  for (const [burgId, byGood] of Object.entries(craftClaims(treasury) ?? {})) {
    const burg = burgs[+burgId];
    if (!burg?.i) continue;
    const owed = Object.values(byGood).reduce((sum, row) => sum + positive(row[1]), 0);
    creditors.push({
      owed,
      pay: amount => (burg.removed ? payRemovedTown(burg, amount, CHANNEL) : postBurgCash(burg, amount, CHANNEL, null))
    });
  }

  const works = getSaltworks();
  for (const [id, owed] of Object.entries(claimsBy(treasury, "salt") ?? {})) {
    const operation = works.find(w => w.i === Number(id));
    const account = operation ? getSaltOwnerAccount(operation) : null;
    if (account) creditors.push({ owed: positive(owed), pay: amount => account.change(amount) });
  }

  const grainTrade = claimsBy(treasury, "grainTrade") ?? {};
  for (const [id, owed] of Object.entries(claimsBy(treasury, "trade") ?? {})) {
    const creditor = getMarkets().find(m => m.i === Number(id) && m !== market)?.marketTreasury;
    if (!creditor || !(owed > 0)) continue;
    // The merchant grain part goes to the creditor's cash, the rest to its house (as trade.payables).
    const grainShare = Math.min(1, positive(grainTrade[id]) / owed);
    creditors.push({
      owed,
      pay: amount => {
        postTradeCapital(creditor, amount * (1 - grainShare), CHANNEL, null);
        postMarketCash(creditor, amount * grainShare, CHANNEL, null);
      }
    });
  }
  return creditors.filter(creditor => creditor.owed > 0);
}

/** Steps 1-2. Returns what was written off. */
function payCreditors(market: Market, treasury: MarketTreasury): number {
  for (const order of getTransportAssetOrders()) if (order.marketId === market.i) TransportAssetOrders.cancel(order.id);
  const escrow = treasury.tradeEscrow ?? 0;
  if (escrow) {
    postTradeEscrow(treasury, -escrow, CHANNEL, null);
    postMarketCash(treasury, escrow, CHANNEL, null);
  }

  // Everything it owes, whether its creditor is still there to be paid or not.
  const owedInAll =
    positive(readClaim(treasury, "ruralGrain")) +
    positive(readClaim(treasury, "ruralHay")) +
    positive(readClaim(treasury, "ruralGoods")) +
    Object.values(craftClaims(treasury) ?? {}).reduce(
      (sum, byGood) => sum + Object.values(byGood).reduce((total, row) => total + positive(row[1]), 0),
      0
    ) +
    Object.values(claimsBy(treasury, "salt") ?? {}).reduce((sum, owed) => sum + positive(owed), 0) +
    Object.values(claimsBy(treasury, "trade") ?? {}).reduce((sum, owed) => sum + positive(owed), 0);
  const creditors = listCreditors(market, treasury);
  const due = creditors.reduce((sum, creditor) => sum + creditor.owed, 0);
  const scale = due > 0 ? Math.min(1, Math.max(0, treasury.balance) / due) : 0;
  let paid = 0;
  for (const creditor of creditors) {
    const amount = creditor.owed * scale;
    if (!(amount > 0)) continue;
    creditor.pay(amount);
    paid += amount;
  }
  if (paid) postMarketCash(treasury, -paid, CHANNEL, null);
  const writtenOff = owedInAll - paid + positive(readClaim(treasury, "ruralSaltReceivable"));
  clearClaims(treasury);
  return writtenOff;
}

/** Step 5: the households of the towns in the market's land by population, else custody, else outside. */
function payTownsOfLand(market: Market, amount: number): void {
  if (!(amount > 0)) {
    if (amount) postExternal(amount, CHANNEL);
    return;
  }
  const column = getMarketCellColumn();
  const { pack } = getWorldContext();
  const towns = (pack.burgs as Burg[]).flatMap(burg => {
    const ledger = burg.i && !burg.removed && column[burg.cell] === market.i ? getBurgMarketLedger(burg.i) : undefined;
    return ledger ? [{ ledger, weight: Math.max(0, burg.population ?? 0) }] : [];
  });
  if (towns.length) {
    const total = towns.reduce((sum, town) => sum + town.weight, 0);
    let left = amount;
    towns.forEach((town, index) => {
      const part =
        index === towns.length - 1
          ? left
          : (amount * (total > 0 ? town.weight : 1)) / (total > 0 ? total : towns.length);
      left -= part;
      postUrbanHouseholdCash(town.ledger, part, CHANNEL, null);
    });
    return;
  }
  // The state that holds most of the market's land keeps it in custody.
  const land = new Map<number, number>();
  column.forEach((owner, cellId) => {
    const stateId = pack.cells.state?.[cellId] ?? 0;
    if (owner === market.i && stateId) land.set(stateId, (land.get(stateId) ?? 0) + 1);
  });
  const [stateId] = [...land].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [0];
  if (stateId) toCustody(stateId, amount);
  else postExternal(amount, CHANNEL);
}

/** Winds up `market` (see the module comment). Call it while the market is still listed. */
export function liquidateMarket(market: Market, writeOffs: WriteOffs): void {
  const treasury = market.marketTreasury;
  if (treasury) {
    writeOffs.marketClaims += payCreditors(market, treasury);
    liquidateTradeCapital(market, creditMerchant);
    const cash = treasury.balance;
    if (cash) {
      postMarketCash(treasury, -cash, CHANNEL, null);
      // The lord holding its market right; when that owner is gone (a State merged away, a person dead), whoever
      // the town's money goes back to by its state's form.
      const lord = cash > 0 ? getTownLordAccount(market.centerBurgId) : null;
      const center = getWorldContext().pack.burgs[market.centerBurgId] as Burg | undefined;
      const heir = !lord && cash > 0 && center?.i ? removedTownAccount(center) : undefined;
      if (lord) lord.change(cash, CHANNEL);
      else if (heir) heir(cash, CHANNEL);
      else postExternal(cash, CHANNEL);
    }
  }

  const purses = getLordPurses();
  const parishKey = parishPurseKey(market.i);
  const parish = purses[parishKey] ?? 0;
  if (parish) postLordPurseCash(purses, parishKey, -parish, CHANNEL, null);
  delete purses[parishKey];
  const farms = market.foodLedger;
  const rural = farms?.ruralHouseholdWealth ?? 0;
  if (farms && rural) postRuralHouseholdCash(farms, -rural, CHANNEL, null);
  payTownsOfLand(market, rural + parish);

  reportMarketHoldingsGone(market, CHANNEL);
}

/** Moves `amount` into a state's custody account; the part below a cent leaves the world. */
function toCustody(stateId: number, amount: number): void {
  const held = amount > 0 ? creditStateCustody(stateId, amount, CHANNEL) : 0;
  if (amount - held) postExternal(amount - held, CHANNEL);
}

/**
 * After a wound-up market's land is redrawn, before syncBurgMarketLedgers: the households of each town left with no
 * listed market go to its state's custody account, and its workshops' debt to the market is written off.
 */
export function releaseMarketlessTowns(writeOffs: WriteOffs): void {
  const listed = new Set(getMarkets().map(market => market.i));
  const burgs = getWorldContext().pack.burgs as Burg[];
  for (const ledger of getBurgMarketLedgers()) {
    const burg = burgs[ledger.burgId];
    if (!burg?.i || burg.removed || (burg.market && listed.has(burg.market))) continue;
    const purse = ledger.householdWealth ?? 0;
    if (purse) {
      postUrbanHouseholdCash(ledger, -purse, CHANNEL, null);
      toCustody(burg.state ?? 0, purse);
    }
    if (ledger.craftCredit && ledger.craftCredit.owed > 0) {
      writeOffs.craftCredit += ledger.craftCredit.owed;
      ledger.craftCredit.owed = 0;
    }
  }
}
