import type { WorldContext } from "@/context/worldContext";
import { STANDARD_BIOME_DEFINITIONS } from "@/data/biomeCatalog";
import type { PackedGraph } from "@/types/PackedGraph";

/** The ground around a culture center, as far as burial customs depend on it. */
export function burialGeography(world: WorldContext, pack: PackedGraph, center: number) {
  const cells = pack.cells;
  const feature = pack.features?.[cells.f[cells.haven[center]]];
  return {
    hasRiver: !!cells.r[center],
    hasElevation: cells.h[center] >= 50,
    isCoastal: cells.t[center] === 1 && feature?.type !== "lake",
    biome:
      world.biomesData.keys?.[cells.biomeCode[center]] ??
      STANDARD_BIOME_DEFINITIONS[cells.biomeCode[center]]?.key ??
      "temperate"
  };
}
