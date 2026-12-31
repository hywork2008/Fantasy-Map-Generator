import { showCastleOf, showCastlePart } from "@/buildings/fortresses/showCastles";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { DrawnTerrain } from "./finishedGround";
import type { VectorRenderData, VectorRenderSurface } from "./renderDataTypes";

/** The level a show castle's court lies on: the ground at its origin, or the water there. */
export function showCastleBase(terrain: DrawnTerrain, position: Point): number {
  return terrain.hasRelief ? (terrain.waterAt(position) ?? terrain.heightAt(position)) : 0;
}

/** The show castles among the drawn placements, for the 3D scene. */
export function placedShowCastles(
  doc: VectorCityDocument,
  terrain: DrawnTerrain,
  surfaces: readonly VectorRenderSurface[]
): NonNullable<VectorRenderData["showCastles"]> {
  const drawn = new Set(surfaces.filter(s => s.placement).map(s => s.id));
  return Object.values(doc.placements).flatMap(p => {
    const castle = drawn.has(p.id) ? showCastleOf(p.modelId) : undefined;
    return castle
      ? [
          {
            id: p.id,
            part: showCastlePart(castle).id,
            position: p.position,
            facingDegrees: p.facingDegrees,
            baseMeters: showCastleBase(terrain, p.position)
          }
        ]
      : [];
  });
}
