import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import type { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type VectorStreetSurface, vectorStreetSurface } from "./reliefStreets";
import type { ReliefCut } from "./reliefYards";
import { vectorRoadRibbons } from "./roadRibbons";
import { vectorGateFloors } from "./structureMassing";

export type DrawnTerrain = ReturnType<typeof vectorTerrain>;
export function vectorReliefStreets(doc: VectorCityDocument, terrain: DrawnTerrain): VectorStreetSurface | undefined {
  // Town streets are the ground smoothed, junctions level, highways graded and sunk in (natural relief §5.2).
  return terrain.relief
    ? vectorStreetSurface(vectorRoadRibbons(doc).ribbons, terrain.heightAt, {
        townPoints: [
          ...Object.values(doc.placements).flatMap(p => (p.building ? [polygonCentroid(p.site.outer)] : [])),
          ...Object.values(doc.fabric?.cells ?? {}).flatMap(cell =>
            Array.from({ length: cellHouseCount(cell) }, (_, i) => polygonCentroid(cellHouseRing(cell, i)))
          )
        ],
        bridgeHeads: terrain.bridgeHeads,
        ...(terrain.holdsLevels ? { heldLevel: terrain.roadLevelAt } : {}),
        gates: vectorGateFloors(doc),
        // Market places are level ground of their own: one plane each (§5.3).
        squares: Object.values(doc.environment?.features ?? {})
          .filter(f => f.kind === "market")
          .map(f => f.boundary.outer),
        // What stands on a square or a street keeps the steps at its edge off it.
        squareObstacles: [
          ...Object.values(doc.placements).map(p => p.site.outer),
          ...Object.values(doc.environment?.features ?? {})
            .filter(f => f.kind === "market")
            .flatMap(f =>
              f.pieces
                .filter(
                  piece =>
                    piece.role !== "ground" &&
                    !piece.id.includes(":aisle:") &&
                    !(piece.role === "stall" && f.settings.activity === "closed")
                )
                .map(piece => piece.polygon.outer)
            )
        ]
      })
    : undefined;
}

/** The finished ground of the drawing: the natural ground with its cuts and the streets laid in it. */
export function createFinishedGround(terrain: DrawnTerrain, roads: VectorStreetSurface | undefined) {
  const cuts: ReliefCut[] = [];
  // The finished ground: the natural ground, cut down where level ground (a yard terrace) lies below it. Indexed on
  // first use, once every cut is known (natural relief §4.1, §7.1).
  let cutIndex: Map<string, ReliefCut[]> | undefined;
  const CUT_CELL = 24;
  const roadSurfaceAt = (p: Point) => roads?.roadAt(p) ?? groundAt(p);
  const yardGroundFromNatural = (p: Point, natural: number): number => {
    if (!cuts.length) return natural;
    if (!cutIndex) {
      cutIndex = new Map();
      for (const cut of cuts) {
        const xs = cut.ring.map(q => q[0]),
          ys = cut.ring.map(q => q[1]);
        for (let x = Math.floor(Math.min(...xs) / CUT_CELL); x <= Math.floor(Math.max(...xs) / CUT_CELL); x++)
          for (let y = Math.floor(Math.min(...ys) / CUT_CELL); y <= Math.floor(Math.max(...ys) / CUT_CELL); y++) {
            const key = `${x},${y}`;
            cutIndex.set(key, [...(cutIndex.get(key) ?? []), cut]);
          }
      }
    }
    let h = natural;
    for (const cut of cutIndex.get(`${Math.floor(p[0] / CUT_CELL)},${Math.floor(p[1] / CUT_CELL)}`) ?? [])
      if (h > cut.level - 0.25 && pointInPolygon(p, cut.ring)) h = cut.level - 0.25;
    return h;
  };
  const groundAtFromNatural = (p: Point, natural: number): number => {
    const h = yardGroundFromNatural(p, natural);
    if (!roads) return h;
    const finished = roads.finishGround(p, h);
    // A bank under the water is not eased up to a riverside street: its waterline would be ragged.
    return finished > h && terrain.waterAt(p) !== null ? h : finished;
  };
  const groundAt = (p: Point): number => groundAtFromNatural(p, terrain.heightAt(p));
  const yardGroundAt = (p: Point): number => yardGroundFromNatural(p, terrain.heightAt(p));
  return {
    cuts: cuts as readonly ReliefCut[],
    /** Cuts the ground down to a level inside a ring. */
    addCut(cut: ReliefCut) {
      cuts.push(cut);
      cutIndex = undefined;
    },
    groundAt,
    groundAtFromNatural,
    yardGroundAt,
    roadSurfaceAt
  };
}

export type FinishedGround = ReturnType<typeof createFinishedGround>;
