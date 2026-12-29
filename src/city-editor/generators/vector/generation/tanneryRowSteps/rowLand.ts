import RBush from "rbush";
import { standardGlacisMeters } from "@/city-editor/generators/defenseClearance";
import { builtFeatureReservations, featureReservations } from "@/city-editor/generators/vector/environmentState";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { vectorWorksHalf } from "@/city-editor/generators/vector/generation/townExtent";
import { gateOpening, junctionSurface } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export type RowLand = ReturnType<typeof surveyRowLand>;

/** What the tanners' yards keep off. Yards and leats laid meanwhile are added to `occupied` and `water`. */
export function surveyRowLand(doc: VectorCityDocument) {
  const occupied = new RBush<Box & { polygon: VectorPolygon }>();
  occupied.load(vectorOccupiedSites(doc, "reserved").map(polygon => ({ ...boxOf(polygon.outer), polygon })));
  const protectedLand: VectorPolygon[] = [
    ...Object.values(doc.connections.gates).map(g => ({ outer: gateOpening(doc, g), holes: [] })),
    ...Object.keys(doc.connections.nodes).flatMap(id => {
      const junction = junctionSurface(doc, id);
      return junction ? [junction] : [];
    })
  ];
  const roads = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .map(p => pathSurface(p));
  const walls = Object.values(doc.connections.circuits).map(c => {
    const ring: Point[] = samplePath(doc.paths[c.pathId]).map(q => q.point);
    return [...ring, ring[0]];
  });
  const setAside = [
    ...featureReservations(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind !== "district")
      .map(r => ({ outer: r.outer, holes: r.holes }))
  ];
  return {
    /** Half the side of the map's frame. */
    half: vectorWorksHalf(doc),
    occupied,
    protectedLand,
    roads,
    water: allVectorWater(doc),
    walls,
    setAside,
    /** Open ground kept between a town wall and the row (its period glacis). */
    wallClearanceMeters: standardGlacisMeters(doc.context.historicalPeriod, doc.recipe.seed)
  };
}

/** A lane may cross fields and woods as a farm track does, never a burial ground, a park or a reserved feature. */
export function laneSetAside(doc: VectorCityDocument): VectorPolygon[] {
  return [
    ...builtFeatureReservations(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind !== "district" && r.kind !== "farm" && r.kind !== "forest")
      .map(r => ({ outer: r.outer, holes: r.holes }))
  ];
}
