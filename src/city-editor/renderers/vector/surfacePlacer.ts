import { showCastleOf } from "@/buildings/fortresses/showCastles";
import { planAxes } from "@/buildings/placementContract";
import { placementEntrances } from "@/buildings/placementModels";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { EXPOSURE_MAX_METERS, LANDMARK_EXPOSURE_MAX_METERS } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { DrawnTerrain, FinishedGround } from "./finishedGround";
import type { VectorStreetSurface } from "./reliefStreets";
import { type ReliefPrism, STONE_COLOR } from "./reliefYards";
import type { VectorRenderSurface } from "./renderDataTypes";
import { showCastleBase } from "./showCastles";

/** Adopted geometry only. The same clipped surfaces feed screen SVG, exports and 3D. */
/** A building's access point further than this from its footprint is no street before its door (§5.1). */
export const STREET_REACH_METERS = 6;

/**
 * Collects the drawn surfaces and the solids under them: buildings at their street or door with a plinth down to the
 * ground, everything else lying on the ground, all cut to the frame.
 */
export function createSurfacePlacer({
  doc,
  terrain,
  roads,
  finished: { groundAt, roadSurfaceAt },
  frame,
  hiddenPaths
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  roads: VectorStreetSurface | undefined;
  finished: FinishedGround;
  frame: VectorPolygon;
  hiddenPaths: ReadonlySet<string>;
}) {
  const surfaces: VectorRenderSurface[] = [],
    prisms: ReliefPrism[] = [];
  const entrances: { id: string; floor: number; level: number | null }[] = [];
  /** Landmark placements whose BV models declare doorways that may need external stairs down their plinths. */
  const pendingStairs: { placement: VectorPlacement; floor: number }[] = [];
  /** The street's edge before a door, or undefined when no street lies near (§5.1). */
  const streetLevel = (p: Point) => roads?.entranceLevel(p) ?? undefined;
  /**
   * A building's floor at its street (§5.1), unless the street stands so far above its ground that the plinth would
   * pass the exposure the generation built it under (a street along the brow of a drop above its lot, not the one it
   * was built to): then the street is out of reach and the building stands on its door's own ground.
   */
  const reachedFloor = (
    ring: Point[],
    street: Point | undefined,
    entry: number | undefined,
    door: Point | undefined,
    exposureMax: number
  ) => {
    const level = terrain.floorAt(ring, entry !== undefined ? street : door, entry ?? (door && terrain.heightAt(door)));
    if (entry === undefined || level.floor - level.low <= exposureMax) return { level, entry };
    return { level: terrain.floorAt(ring, door, door && terrain.heightAt(door)), entry: undefined };
  };
  const plinth = (id: string, ring: Point[], level: { floor: number; low: number }, capColor?: string) => {
    if (level.floor - level.low > 0.05) {
      const top = capColor ? level.floor - 0.02 : level.floor;
      prisms.push({
        id,
        ring,
        bottom: ring.map(() => level.low - 0.3),
        top: ring.map(() => top),
        sideColor: STONE_COLOR,
        ...(capColor ? { capColor } : {})
      });
    }
  };
  /** Ground height at a footprint on a tilted square (§5.3): level at the highest corner, plinth down to the lowest. */
  const squareFootprintLevel = (ring: readonly Point[]) => {
    if (!roads || roads.squareAt(polygonCentroid(ring as Point[])) === null) return null;
    let low = Infinity,
      high = -Infinity;
    for (const p of [polygonCentroid(ring as Point[]), ...ring]) {
      const h = roads.squareAt(p, 2);
      if (h === null) continue;
      if (h < low) low = h;
      if (h > high) high = h;
    }
    return Number.isFinite(high) ? { floor: high + 0.05, low, high } : null;
  };
  const add = (item: VectorRenderSurface) => {
    if (hiddenPaths.has(item.id)) return;
    if (terrain.hasRelief) {
      // A flight let into a square's edge opens its surface (§5.3).
      if (
        item.kind === "feature" &&
        item.featureKind === "market" &&
        item.pieceRole === "ground" &&
        roads?.squareNotches.length
      )
        item.polygons = regionBoolean(
          item.polygons,
          roads.squareNotches.map(outer => ({ outer, holes: [] })),
          "difference"
        );
      if (item.placement && showCastleOf(item.placement.modelId))
        // It brings its own footings down the slope: its court stands on the ground at its origin.
        item.elevationMeters += showCastleBase(terrain, item.placement.position) - 0.1;
      else if (item.kind === "building" && terrain.relief) {
        // A building's floor meets its street or, when set back in a yard, its door's own ground; a plinth carries the
        // downhill side down to the ground without cutting the terrain mesh under closed buildings (§5.1).
        const ring = item.polygons[0].outer,
          access = item.placement?.accesses[0],
          // Street-block facilities (workhomes, workshops) link to fabric streets via `building.entrances[0].connector`
          // rather than `accesses` (which only reference top-level `doc.paths`).
          entrance = item.placement?.building?.entrances?.[0],
          reach =
            (access && doc.paths[access.pathId] ? evaluateAnchor(doc.paths[access.pathId], access) : undefined) ??
            entrance?.connector.at(-1),
          // A stall or a cross on a square, or a works set back in its yard, reaches no street.
          street =
            reach && nearestOnPolyline(reach, [...ring, ring[0]]).dist <= STREET_REACH_METERS ? reach : undefined,
          entry = street ? streetLevel(street) : undefined,
          squareLevel = squareFootprintLevel(ring),
          modelEntrances = item.placement
            ? placementEntrances(item.placement.modelId, item.placement.appearance?.quality)
            : [];
        // Large churches on a slope embed their uphill masonry up to 1.5 m (below their windows) so their downhill
        // portals do not perch on an excessive cliff (§5.1).
        let level: { floor: number; low: number; high: number },
          entered = entry;
        if (squareLevel) level = squareLevel;
        else if (item.placement && modelEntrances.length) {
          const range = terrain.groundRange(ring),
            { axisX, axisZ } = planAxes((item.placement.facingDegrees * Math.PI) / 180),
            doorGrounds = modelEntrances.map(e => {
              const p: Point = [
                item.placement!.position[0] +
                  (e.local[0] + e.outward[0]) * axisX[0] +
                  (e.local[1] + e.outward[1]) * axisZ[0],
                item.placement!.position[1] +
                  (e.local[0] + e.outward[0]) * axisX[1] +
                  (e.local[1] + e.outward[1]) * axisZ[1]
              ];
              return Math.min(terrain.heightAt(p), roads?.roadAt(p) ?? Infinity);
            }),
            target = doorGrounds.reduce((sum, h) => sum + h, 0) / doorGrounds.length + 0.15,
            floor = Math.min(range.high + 0.15, Math.max(target, range.high - 1.5));
          level = { floor, low: range.low, high: range.high };
        } else {
          // A rear building set back in a yard levels its floor to its door's own ground rather than floating at the
          // uphill corner, so its doorway meets the yard naturally (§5.1).
          const reached = reachedFloor(
            ring,
            street,
            entry,
            entrance?.point,
            item.buildingKind === "housing" ? EXPOSURE_MAX_METERS : LANDMARK_EXPOSURE_MAX_METERS
          );
          level = reached.level;
          entered = reached.entry;
        }
        entrances.push({ id: item.id, floor: level.floor, level: entered ?? null });
        item.elevationMeters += level.floor - 0.1;
        plinth(item.id, ring, level, modelEntrances.length ? "#d4cbb8" : undefined);
        if (item.placement && modelEntrances.length)
          pendingStairs.push({ placement: item.placement, floor: level.floor });
      } else if (item.kind === "building")
        item.elevationMeters += terrain.foundationAt(item.id, item.polygons[0].outer);
      else if (item.kind !== "bridge")
        item.heightAt =
          item.kind === "river"
            ? p => terrain.waterAt(p) ?? terrain.heightAt(p)
            : item.kind === "feature" && item.featureKind === "market" && roads
              ? p => roads.squareAt(p, 0.5) ?? groundAt(p)
              : ["road", "junction", "access"].includes(item.kind)
                ? roads
                  ? item.kind === "junction"
                    ? p => roads.junctionAt(p, 3) ?? roadSurfaceAt(p)
                    : roadSurfaceAt
                  : terrain.surfaceAt
                : groundAt;
    }
    const clipped = regionBoolean(item.polygons, [frame], "intersection");
    if (clipped.length) surfaces.push({ ...item, polygons: clipped });
  };
  return { surfaces, prisms, entrances, pendingStairs, streetLevel, reachedFloor, plinth, squareFootprintLevel, add };
}

export type SurfacePlacer = ReturnType<typeof createSurfacePlacer>;
