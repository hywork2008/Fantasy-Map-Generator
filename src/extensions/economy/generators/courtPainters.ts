/**
 * Court painters (docs/plan/art-collections.md §5): at most one a state, a person on the roster of its court
 * (characters/roster/build.ts reads `courtPainterStates`), where the ruler loves pictures or paints well. The state
 * pays them by the month, as Naples pensioned Giotto in 1332, and each time the pay reaches the price of a picture they
 * bring the crown one, as Siena paid Duccio by the day for the Maesta (docs/plan/artworks-patronage.md §2). It joins the
 * state's collection, whose money paid for it: rulers live on a thin purse of their own and sold every one of
 * their painter's works within three years. A painter whose later patron does not care for pictures keeps the place but is neither paid nor painting.
 */
import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import { getGoods, getMarkets, getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getRulerId } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postCharacterCash, postStateCash } from "./accounts";
import { collectPurchase, stateCollectionKey } from "./artCollections";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { addNamedArtwork, peekNamedArtworks } from "./namedArtworks";

/** The role a court painter holds, matched with the roster's (characters/roster/build.ts). */
export const COURT_PAINTER_ROLE = "courtPainter";

/** From this artistry a ruler keeps a painter without a declared taste for art (model value). */
const PATRON_MIN_ARTISTRY = 75;

/** Pay each court painter has had towards the next picture, by state id. */
interface CourtPainterRecord {
  states: number[];
  paidByState: Record<number, number>;
}

function getRecord(): CourtPainterRecord | undefined {
  const slice = getEconomySlice();
  if (!slice) return undefined;
  slice.courtPainters ??= { states: [], paidByState: {} } satisfies CourtPainterRecord;
  return slice.courtPainters as CourtPainterRecord;
}

const lovesPictures = (ruler: Character): boolean =>
  (ruler.skills?.artistry ?? 0) >= PATRON_MIN_ARTISTRY ||
  Boolean(ruler.backstory?.tastes?.some(taste => taste.id === "art" && taste.polarity === "like"));

const isPainterOf = (person: Character, stateId: number): boolean =>
  !person.dead &&
  Boolean(
    person.roles?.some(
      role => role.kind === COURT_PAINTER_ROLE && role.entityId === stateId && role.endYear === undefined
    )
  );

function priceOf(good: Good, state: State): number {
  const burg = getWorldContext().pack.burgs?.[state.capital];
  return getMarkets().find(market => market.i === burg?.market)?.goods[good.i]?.price || good.value;
}

/** Pays a painter their month and, once paid the price of a picture, brings the crown one. */
function payPainter(record: CourtPainterRecord, state: State, painter: Character, good: Good): void {
  const pay = rn(Math.min(getMarketSettings().courtPainterPay / 12, Math.max(0, state.treasury ?? 0)), 2);
  if (!(pay > 0)) return;
  postStateCash(state, -pay, "art.painterPay");
  postCharacterCash(painter, pay, "art.painterPay");
  const paid = rn((record.paidByState[state.i] ?? 0) + pay, 2);
  const price = priceOf(good, state);
  if (paid < price) {
    record.paidByState[state.i] = paid;
    return;
  }
  record.paidByState[state.i] = rn(paid - price, 2);
  const owner = { key: stateCollectionKey(state.i), stateId: state.i };
  collectPurchase(owner, good, 1, rn(price, 2));
  addNamedArtwork(
    { goodId: good.i, painterId: painter.i, painterName: painter.name, year: getSimulationYear() },
    owner.key
  );
}

/** Marks the works whose painter has died: from 1460 a dead master's sell for more (collectionSales.ts). */
function markDeadPainters(people: ReadonlyMap<number, Character>): void {
  for (const work of peekNamedArtworks()) {
    if (work.painterDiedYear !== undefined) continue;
    const painter = people.get(work.painterId);
    if (!painter || painter.dead) work.painterDiedYear = painter?.deathYear ?? getSimulationYear();
  }
}

/** A month of the court painters: who keeps one, their pay, and their pictures. */
export function settleCourtPainters(): void {
  if (!hasCharactersContext()) return;
  const people = getSimulationCharacters();
  const byId = new Map(people.map(person => [person.i, person]));
  markDeadPainters(byId);
  const pictures = getGoods().find(good => good.name === "Artworks");
  const record = getRecord();
  if (!record) return;
  record.states = [];
  if (!(getMarketSettings().courtPainterPay > 0) || !pictures || !isGoodEnabled(pictures)) return;
  for (const state of getWorldContext().pack.states as State[]) {
    if (!state?.i || state.removed) continue;
    const rulerId = getRulerId(state);
    const ruler = rulerId === undefined ? undefined : byId.get(rulerId);
    if (!ruler || ruler.dead || !lovesPictures(ruler)) continue;
    record.states.push(state.i);
    const painter = people.find(person => isPainterOf(person, state.i));
    if (painter) payPainter(record, state, painter, pictures);
  }
}
