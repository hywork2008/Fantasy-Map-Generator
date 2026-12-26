import { sampledWidth, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { DrawnTerrain } from "./finishedGround";
import type { VectorStreetSurface } from "./reliefStreets";
import { type ReliefPrism, STONE_COLOR } from "./reliefYards";
import type { VectorRenderSurface } from "./renderDataTypes";
import { bankStyle } from "./riverBankPlan";
import { planRiverRevetments } from "./riverRevetments";
import { isFort } from "./riverShores";

/** A quay's stone face reaches this far below its top: past the deepest bed beside it (P8i-3). */
const QUAY_FACE_DEPTH_METERS = 12;

/** Gives the surfaces placed without a height theirs: the waterfront its quays' and water's, the rest the ground's. */
export function settleSurfacesOnRelief({
  doc,
  terrain,
  roads,
  groundAt,
  surfaces,
  prisms
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  roads: VectorStreetSurface | undefined;
  groundAt: (point: Point) => number;
  surfaces: VectorRenderSurface[];
  prisms: ReliefPrism[];
}): void {
  if (terrain.relief) {
    // A harbour's quays, yards and piers lie level at their quay's height over the water (§5.6, P8i-3); its ships
    // float on the water and its cranes and cargo stand on the quays.
    const waterNear = (p: Point) => terrain.waterAt(p) ?? (terrain.quayLevelAt(p) ?? groundAt(p)) - 1;
    for (const surface of surfaces) {
      if (surface.featureKind !== "harbor" || surface.heightAt || surface.pieceRole === "harbor-water") continue;
      const item = surface.harborShip ?? surface.harborCrane ?? surface.harborPile;
      if (surface.harborShip) surface.elevationMeters = waterNear(surface.harborShip.point);
      else if (item) surface.elevationMeters += terrain.quayLevelAt(item.point) ?? groundAt(item.point);
      else if (surface.pieceRole === "cargo-transfer") surface.heightAt = p => waterNear(p) + 1;
      else surface.heightAt = p => terrain.quayLevelAt(p) ?? groundAt(p);
    }
    // A quay's and a yard's stone face down into the water and to the lower ground beside it.
    terrain.quays.forEach((quay, i) => {
      if (!quay.ground) return;
      const ring = quay.polygon.outer;
      prisms.push({
        id: `quay-face:${i}`,
        ring,
        bottom: ring.map(() => quay.level - QUAY_FACE_DEPTH_METERS),
        top: ring.map(() => quay.level - 0.02),
        sideColor: STONE_COLOR
      });
    });
    // A ferry's crossings lie on the water, its jetty and landing stage a little above it (P8i-3).
    for (const surface of surfaces) {
      if (surface.featureKind !== "ferry" || surface.heightAt) continue;
      const lift = surface.pieceRole === "pier" ? 0.4 : surface.pieceRole === "ferry-landing" ? 0.3 : 0;
      surface.heightAt = p => {
        const level = terrain.waterAt(p);
        return level === null ? groundAt(p) : Math.max(level + lift, groundAt(p));
      };
    }
    // Stone revetments where a street runs along a river high over its water (§5.2.5, P8i-3).
    // A fort leaves its river as it is (docs/plan/ce-meshless-river-shores.md §3).
    if (roads && !isFort(doc))
      prisms.push(
        ...planRiverRevetments(
          Object.values(doc.paths)
            .filter(p => p.role === "river")
            .map(p => {
              const samples = samplePath(p);
              return {
                centerline: samples.map(s => s.point),
                halfWidths: sampledWidth(p, samples).map(w => (w.left + w.right) / 2)
              };
            }),
          terrain.waterAt,
          terrain.heightAt,
          p => roads.surfaceAt(p),
          p =>
            terrain.quayLevelAt(p) !== null ||
            terrain.bridgeHeads.some(h => Math.hypot(p[0] - h.point[0], p[1] - h.point[1]) < h.widthMeters),
          bankStyle(doc.context.historicalPeriod)
        )
      );
  }
  // A harbour's water on relief lies at the sea's level, which follows the shore (P8i-2); its own level is drawn
  // below the quays on level ground.
  if (terrain.relief)
    for (const surface of surfaces)
      if (surface.pieceRole === "harbor-water" && !surface.heightAt) {
        const below = surface.elevationMeters;
        surface.heightAt = p => (terrain.waterAt(p) ?? terrain.heightAt(p)) - below;
      }
  // Ground surfaces pushed past `add` (land use, forest, wells, generated precincts) lie on the relief too (P8b).
  if (terrain.relief)
    for (const surface of surfaces)
      if (
        !surface.heightAt &&
        !surface.elevations &&
        surface.kind !== "building" &&
        surface.kind !== "bridge" &&
        // A feature's structures already stand on their own levelled floor.
        !(surface.kind === "feature" && surface.pieceRole === "structure") &&
        // A harbour's water lies level on the sea's (P8i-2); its ships, cranes and cargo stand at their own level.
        surface.pieceRole !== "harbor-water" &&
        !surface.harborShip &&
        !surface.harborCrane &&
        !surface.harborPile
      )
        surface.heightAt = surface.kind === "river" ? p => terrain.waterAt(p) ?? terrain.heightAt(p) : groundAt;
}
