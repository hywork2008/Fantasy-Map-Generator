/**
 * What the owners of art and jewels sell when money runs short (docs/plan/art-collections.md §4): a state at war before
 * it borrows, and a person who can no longer live on their purse. The market of their town buys, from part of its cash,
 * and puts the pieces on sale again; the workshops, which stop at months of the use, make fewer.
 *
 * Jewels and plate were near to money (Edward III pledged his great crown in 1339), hangings less so. A painted panel
 * was hard to turn into coin in Europe before pictures had a market of their own, Antwerp's from 1460; the Ashikaga
 * shoguns paid their bills in scrolls and trays (`picturesResaleFrom`). Only that order is in the sources: the shares
 * are provisional settings.
 */
import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { getMarkets, getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getRulerId } from "@/extensions/nobility/nobilityContext";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postCharacterCash, postMarketCash, postStateCash } from "./accounts";
import { characterCollectionKey, peekArtCollections, stateCollectionKey, takeFromCollection } from "./artCollections";
import { computeLivingCost } from "./characterLivingCosts";
import { Goods } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import type { Market } from "./marketTypes";
import { getWorksOf, marketOwnerKey, moveWork, type NamedArtwork } from "./namedArtworks";
import { postStock } from "./stockMoves";

/** Share of its cash a market lays out on one sale of a collection. */
const BUYER_CASH_SHARE = 0.25;

/** Part of a good's market price its owner gets when they must sell. */
export function getResaleShare(goodName: string): number {
  const settings = getMarketSettings();
  if (goodName === "Jewelry") return settings.jewelryResaleShare;
  if (goodName === "Tapestries") return settings.tapestryResaleShare;
  const { picturesResaleFrom = 0 } = ECONOMY_REGION_DATA[getEconomyRegionProfile()];
  return getSimulationYear() >= picturesResaleFrom ? settings.pictureResaleShare : settings.earlyPictureResaleShare;
}

/** The year from which a dead master's works are taken to sell for more (docs/plan/art-collections.md §5). */
const DEAD_PAINTER_PREMIUM_FROM = 1460;

/** What a named work fetches against a nameless piece: more once its painter is dead, from 1460. */
export function getWorkResaleFactor(work: Pick<NamedArtwork, "painterDiedYear">): number {
  const dead = work.painterDiedYear !== undefined && getSimulationYear() >= DEAD_PAINTER_PREMIUM_FROM;
  return dead ? getMarketSettings().deadPainterResaleFactor : 1;
}

/** Pieces of one good an owner can sell at one price: a named work, or what they have of nameless ones. */
interface SaleLot {
  key: string;
  good: Good;
  units: number;
  share: number;
  work?: NamedArtwork;
}

function saleLots(key: string): SaleLot[] {
  return Object.entries(peekArtCollections()[key]?.pieces ?? {}).flatMap(([id, held]) => {
    const good = Goods.get(Number(id));
    if (!good) return [];
    const share = getResaleShare(good.name);
    const works = getWorksOf(key, good.i);
    return [
      ...works.map(work => ({ key, good, units: 1, share: share * getWorkResaleFactor(work), work })),
      { key, good, units: Math.max(0, held.units - works.length), share }
    ];
  });
}

const marketOfTown = (burgId: number | undefined): Market | undefined => {
  const burg = burgId ? getWorldContext().pack.burgs?.[burgId] : undefined;
  return burg?.i && !burg.removed ? getMarkets().find(market => market.i === burg.market) : undefined;
};

/**
 * Sells pieces of the collections under `keys` to a market until `want` is raised, the goods nearest to money first.
 * Returns the money the market paid, which the caller gives to the seller.
 */
function sellCollections(keys: readonly string[], market: Market | undefined, want: number, burgId?: number): number {
  const treasury = market?.marketTreasury;
  if (!market || !treasury || !(want > 0.01)) return 0;
  const limit = Math.min(want, Math.max(0, treasury.balance) * BUYER_CASH_SHARE);
  const lots = keys.flatMap(saleLots).sort((a, b) => b.share - a.share || a.good.i - b.good.i);
  let raised = 0;
  for (const { key, units, good, share, work } of lots) {
    const row = market.goods[good.i];
    const price = (row?.price ?? 0) * share;
    if (!row || !(price > 0)) continue;
    // Rounded down, so that the last piece does not raise more than the limit.
    const offered = Math.floor(Math.min(units, (limit - raised) / price) * 1e4) / 1e4;
    // A named work is sold whole.
    if (work && offered < 1) continue;
    const paid = rn(offered * price, 2);
    if (!(paid > 0)) continue;
    const sold = takeFromCollection(key, good.i, offered);
    if (work) moveWork(work, marketOwnerKey(market.i), getSimulationYear());
    postStock(row, good.i, sold, "collection.sale", 4);
    postMarketCash(treasury, -paid, "collection.sale");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "collection.sale",
      amount: -paid,
      units: sold
    });
    recordGoodFlow({
      direction: "source",
      category: "collectionSale",
      goodId: good.i,
      units: sold,
      marketId: market.i,
      burgId
    });
    raised = rn(raised + paid, 2);
  }
  return raised;
}

/**
 * A state short of money at war sells its collection, and in a monarchy or an anarchy its ruler's, for up to `want` at
 * its capital's market. Returns what its treasury took in.
 */
export function sellStateCollection(state: State, want: number): number {
  const keys = [stateCollectionKey(state.i)];
  if ((state.form === "Monarchy" || state.form === "Anarchy") && hasCharactersContext()) {
    const rulerId = getRulerId(state);
    if (rulerId !== undefined) keys.push(characterCollectionKey(rulerId));
  }
  const raised = sellCollections(keys, marketOfTown(state.capital), want, state.capital);
  if (raised > 0) postStateCash(state, raised, "collection.sale");
  return raised;
}

function sellForLiving(person: Character, months: number): void {
  const want = computeLivingCost(person) * months - Math.max(0, person.wealth || 0);
  const raised = sellCollections(
    [characterCollectionKey(person.i)],
    marketOfTown(person.location),
    want,
    person.location
  );
  if (raised > 0) postCharacterCash(person, raised, "collection.sale");
}

/** Owners whose purse is under `collectionSaleMonths` of their living sell pieces to fill it that far. */
export function settleCharacterCollectionSales(): void {
  const months = getMarketSettings().collectionSaleMonths;
  if (!(months > 0) || !hasCharactersContext()) return;
  const collections = peekArtCollections();
  for (const person of getSimulationCharacters())
    if (!person.dead && collections[characterCollectionKey(person.i)]) sellForLiving(person, months);
}
