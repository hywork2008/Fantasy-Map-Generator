/**
 * What the great keep of the art and jewels they buy (docs/plan/art-collections.md §3): each owner's pieces by good,
 * with what was paid for them. A purchase leaves the market as before, so prices, orders and the workshops do not see
 * the collections; they matter when an owner dies, a state falls, or money runs short (collectionSales.ts).
 *
 * Owners are the keys of the lords' purses (`holding:<id>`, `province:<id>`), `character:<i>` and `state:<i>`. A
 * parish keeps none: its images stay in its churches. Not in `Character.inventory`, which would hold the dead on the
 * roster for ever (canRemoveCharacterFinance).
 */
import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { getEconomySlice, peekEconomySlice } from "@/extensions/economy/context/economyApi";
import { getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import { WORKS_OF_ART } from "./clothUse";
import { getWorksOf, marketOwnerKey, moveWork, moveWorks } from "./namedArtworks";

/** Units of a good an owner keeps and the money they cost, sales taken off in proportion. */
export interface CollectedGood {
  units: number;
  paid: number;
}

export interface ArtCollection {
  /** The state of the owner, which takes the collection when no heir does. */
  stateId: number;
  pieces: Record<number, CollectedGood>;
}

export type ArtCollections = Record<string, ArtCollection>;

const SLICE_KEY = "artCollections";

/** The goods kept by name: the works of art, and the jewels and plate pledged and sold before all else (§2). */
const COLLECTED_GOODS: ReadonlySet<string> = new Set([...WORKS_OF_ART, "Jewelry"]);

export const isCollectedGood = (name: string): boolean => COLLECTED_GOODS.has(name);

export const characterCollectionKey = (characterId: number): string => `character:${characterId}`;
export const stateCollectionKey = (stateId: number): string => `state:${stateId}`;

const isCollections = (value: unknown): value is ArtCollections =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The collections kept so far, without creating the record. */
export function peekArtCollections(): Readonly<ArtCollections> {
  const existing = peekEconomySlice()?.[SLICE_KEY];
  return isCollections(existing) ? existing : {};
}

function getArtCollections(): ArtCollections {
  const slice = getEconomySlice();
  if (!slice) return {};
  if (!isCollections(slice[SLICE_KEY])) slice[SLICE_KEY] = {};
  return slice[SLICE_KEY] as ArtCollections;
}

/**
 * Adds a purchase to its owner's collection; goods nobody keeps are passed over. Bought from a market that has the
 * works of named painters on sale, a whole piece not yet named is the oldest of them.
 */
export function collectPurchase(
  owner: { key: string; stateId: number },
  good: { i: number; name: string },
  units: number,
  paid: number,
  marketId?: number
): void {
  if (!(units > 0) || !isCollectedGood(good.name)) return;
  const collections = getArtCollections();
  collections[owner.key] ??= { stateId: owner.stateId, pieces: {} };
  const collection = collections[owner.key];
  if (owner.stateId) collection.stateId = owner.stateId;
  addGood(collection, good.i, { units, paid });
  if (marketId === undefined) return;
  const [work] = getWorksOf(marketOwnerKey(marketId), good.i);
  if (work && collection.pieces[good.i].units - getWorksOf(owner.key, good.i).length >= 1)
    moveWork(work, owner.key, getSimulationYear());
}

function addGood(collection: ArtCollection, goodId: number, added: CollectedGood): void {
  const held = collection.pieces[goodId];
  collection.pieces[goodId] = {
    units: rn((held?.units ?? 0) + added.units, 4),
    paid: rn((held?.paid ?? 0) + added.paid, 2)
  };
}

/** Takes `units` of a good out of a collection, with its part of what was paid; an empty collection is dropped. */
export function takeFromCollection(key: string, goodId: number, units: number): number {
  const collections = getArtCollections();
  const held = collections[key]?.pieces[goodId];
  if (!held || !(units > 0)) return 0;
  const taken = Math.min(units, held.units);
  const left = rn(held.units - taken, 4);
  if (left > 0) collections[key].pieces[goodId] = { units: left, paid: rn((held.paid * left) / held.units, 2) };
  else delete collections[key].pieces[goodId];
  if (!Object.keys(collections[key].pieces).length) delete collections[key];
  return taken;
}

/** Hands a whole collection to another owner. */
export function transferCollection(from: string, to: { key: string; stateId: number }): void {
  const collections = getArtCollections();
  const collection = collections[from];
  if (!collection || from === to.key) return;
  delete collections[from];
  moveWorks(from, to.key, getSimulationYear());
  collections[to.key] ??= { stateId: to.stateId, pieces: {} };
  for (const [goodId, held] of Object.entries(collection.pieces)) addGood(collections[to.key], Number(goodId), held);
}

/** A state merged into another: its collection and its owners' allegiance pass to the ruling state. */
export function mergeStateCollections(fromStateId: number, intoStateId: number): void {
  for (const collection of Object.values(getArtCollections()))
    if (collection.stateId === fromStateId) collection.stateId = intoStateId;
  transferCollection(stateCollectionKey(fromStateId), {
    key: stateCollectionKey(intoStateId),
    stateId: intoStateId
  });
}

const isLiveState = (stateId: number): boolean => {
  const state = getWorldContext().pack.states?.[stateId];
  return Boolean(state?.i && !state.removed);
};

/** The eldest living child, who inherits as the personal estates do (personalCash.ts). */
function findHeir(owner: Character, characters: readonly Character[]): Character | undefined {
  const childIds = new Set(owner.family?.childIds ?? []);
  return characters
    .filter(person => !person.dead && childIds.has(person.i))
    .sort((a, b) => b.age - a.age || a.i - b.i)[0];
}

/** Whether the owner behind a key is still there to keep it. */
function isLiveOwner(key: string, charactersById: ReadonlyMap<number, Character>): boolean {
  const [kind, idText] = key.split(":");
  const id = Number(idText);
  if (kind === "state") return isLiveState(id);
  if (kind === "character") {
    const person = charactersById.get(id);
    return Boolean(person && !person.dead);
  }
  if (kind === "province") {
    const province = getWorldContext().pack.provinces?.[id];
    return Boolean(province?.i && !province.removed);
  }
  return getHoldingsLedger().some(holding => holding.id === id && holding.retiredYear === undefined);
}

/**
 * A month's successions: the dead leave their collections to their eldest living child, else to their state; a
 * holding, province or state that is gone leaves its own to its state. With no live state the pieces are scattered.
 */
export function settleCollectionHeirs(): void {
  const held = peekArtCollections();
  const keys = Object.keys(held);
  if (!keys.length) return;
  const characters = hasCharactersContext() ? getSimulationCharacters() : [];
  const byId = new Map(characters.map(person => [person.i, person]));
  for (const key of keys) {
    if (isLiveOwner(key, byId)) continue;
    const { stateId } = held[key];
    const dead = key.startsWith("character:") ? byId.get(Number(key.split(":")[1])) : undefined;
    const heir = dead && findHeir(dead, characters);
    if (heir) transferCollection(key, { key: characterCollectionKey(heir.i), stateId: heir.state || stateId });
    else if (isLiveState(stateId)) transferCollection(key, { key: stateCollectionKey(stateId), stateId });
    else {
      delete getArtCollections()[key];
      moveWorks(key, "", getSimulationYear());
    }
  }
}
