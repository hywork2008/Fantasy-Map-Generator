import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";
import { FORT_FINE_GRID_SIZE } from "./heightmapEngine";

/** Id of the rock mass a fort saved before 2026-12-23 stands on. */
export const STRONGHOLD_ROCK_ID = "fort:stronghold-rock";

/** Whether a document already carries broad CE stronghold terrain lattices (at least 65x65 fine grid). */
export function hasFortStrongholdRelief(doc: Pick<VectorCityDocument, "environment">): boolean {
  const parts = doc.environment?.relief?.parts;
  if (!parts?.length) return false;
  return parts.some(p => p.kind === "lattice" && p.columns >= FORT_FINE_GRID_SIZE && p.rows >= FORT_FINE_GRID_SIZE);
}

/** The stronghold's rock mass (saved before 2026-12-23): the summit the castle is built on. */
export function strongholdRock(doc: Pick<VectorCityDocument, "environment">): VectorReliefRockMassPart | undefined {
  const part = doc.environment?.relief?.parts.find(p => p.kind === "rock-mass" && p.id === STRONGHOLD_ROCK_ID);
  return part?.kind === "rock-mass" ? part : undefined;
}
