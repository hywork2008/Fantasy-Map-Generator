import { getApi, getCharacters } from "@/extensions/characters/charactersContext";
import { type EconomyGoodSnapshot, readGoodsById } from "./economyReadings";

// Economy's art collections and named works, read structurally instead of importing Economy (see economyReadings.ts).
export interface ArtPieceRow {
  goodId: number;
  good?: EconomyGoodSnapshot;
  units: number;
  paid: number;
}

export interface NamedArtworkRow {
  id: number;
  subject: string;
  painterName: string;
  year: number;
  owners: readonly { key: string; year: number }[];
}

interface ArtRecord extends NamedArtworkRow {
  painterId: number;
}

function economySlice(): Record<string, unknown> {
  const economy = getApi().simulationContext?.extensions?.economy;
  return economy && typeof economy === "object" ? (economy as Record<string, unknown>) : {};
}

const characterKey = (characterId: number): string => `character:${characterId}`;

/** The art and jewels a person keeps, by good. */
export function getArtPieceRows(characterId: number, pack: unknown): ArtPieceRow[] {
  const collections = economySlice().artCollections as
    | Record<string, { pieces?: Record<string, { units: number; paid: number }> }>
    | undefined;
  const goods = readGoodsById(pack);
  return Object.entries(collections?.[characterKey(characterId)]?.pieces ?? {}).map(([id, piece]) => ({
    goodId: Number(id),
    good: goods.get(Number(id)),
    units: piece.units,
    paid: piece.paid
  }));
}

function getArtRecords(): ArtRecord[] {
  const works = economySlice().namedArtworks;
  return Array.isArray(works) ? (works as ArtRecord[]) : [];
}

export const getWorksOwnedBy = (characterId: number): NamedArtworkRow[] =>
  getArtRecords().filter(work => work.owners.at(-1)?.key === characterKey(characterId));

export const getWorksPaintedBy = (characterId: number): NamedArtworkRow[] =>
  getArtRecords().filter(work => work.painterId === characterId);

type OwnerLabel = { key: string; name: string };

/** The text key and name of an owner of a work: a person, a crown, a market, a lord, or no one known. */
export function describeArtOwner(ownerKey: string, pack: unknown): OwnerLabel {
  const [kind, idText] = ownerKey.split(":");
  const id = Number(idText);
  const world = pack as { states?: { name?: string }[]; burgs?: { name?: string }[] };
  if (kind === "character") {
    const name = getCharacters().find(person => person.i === id)?.name;
    return name ? { key: "artOwnerPerson", name } : { key: "artOwnerUnknown", name: "" };
  }
  if (kind === "state") return { key: "artOwnerState", name: world.states?.[id]?.name ?? "" };
  if (kind === "market") {
    const markets = economySlice().markets as { i: number; centerBurgId: number }[] | undefined;
    const market = Array.isArray(markets) ? markets.find(candidate => candidate?.i === id) : undefined;
    return { key: "artOwnerMarket", name: world.burgs?.[market?.centerBurgId ?? 0]?.name ?? "" };
  }
  return { key: ownerKey ? "artOwnerLord" : "artOwnerLost", name: "" };
}
