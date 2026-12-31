/**
 * The works of named painters (docs/plan/art-collections.md §5): who painted each, when, and through whose hands it
 * went. A work is one whole piece of its owner's collection (artCollections.ts), or of a market's stock once it is
 * sold; pieces of nameless workshops have no record.
 */
import { getEconomySlice, peekEconomySlice } from "@/extensions/economy/context/economyApi";

/** What a work shows; labels are in the characters' texts (`characters.artSubjects`). */
export const ART_SUBJECTS = [
  "patronPortrait",
  "deity",
  "holyFigure",
  "battle",
  "hunt",
  "landscape",
  "feast",
  "ancestor"
] as const;
export type ArtSubject = (typeof ART_SUBJECTS)[number];

export interface NamedArtwork {
  id: number;
  goodId: number;
  subject: ArtSubject;
  painterId: number;
  painterName: string;
  year: number;
  /** The year its painter was first seen dead. */
  painterDiedYear?: number;
  /** Owners in turn, the present one last: a collection's key or `market:<i>`; an empty key when it was scattered. */
  owners: { key: string; year: number }[];
}

const SLICE_KEY = "namedArtworks";

export function peekNamedArtworks(): readonly NamedArtwork[] {
  const works = peekEconomySlice()?.[SLICE_KEY];
  return Array.isArray(works) ? (works as NamedArtwork[]) : [];
}

export const marketOwnerKey = (marketId: number): string => `market:${marketId}`;
const ownerOf = (work: NamedArtwork): string => work.owners[work.owners.length - 1].key;

/** The works an owner has, the oldest first. */
export const getWorksOf = (ownerKey: string, goodId?: number): NamedArtwork[] =>
  peekNamedArtworks().filter(work => ownerOf(work) === ownerKey && (goodId === undefined || work.goodId === goodId));

export function addNamedArtwork(
  work: Pick<NamedArtwork, "goodId" | "painterId" | "painterName" | "year">,
  ownerKey: string
): void {
  const slice = getEconomySlice();
  if (!slice) return;
  if (!Array.isArray(slice[SLICE_KEY])) slice[SLICE_KEY] = [];
  const works = slice[SLICE_KEY] as NamedArtwork[];
  const id = (works.at(-1)?.id ?? 0) + 1;
  // Without a draw of the world's random numbers, so that a painting changes nothing else.
  const subject = ART_SUBJECTS[(id * 7 + work.painterId * 13) % ART_SUBJECTS.length];
  works.push({ ...work, id, subject, owners: [{ key: ownerKey, year: work.year }] });
}

export function moveWork(work: NamedArtwork, key: string, year: number): void {
  work.owners.push({ key, year });
}

/** Hands all of an owner's works on with their collection. */
export function moveWorks(from: string, to: string, year: number): void {
  for (const work of getWorksOf(from)) moveWork(work, to, year);
}
