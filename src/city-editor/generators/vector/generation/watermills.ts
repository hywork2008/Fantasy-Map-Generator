import { getUrbanDwellings } from "../../../../utils/urbanDwellings";
import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorPolygon } from "../../../types/vector/generation";
import type { VectorWatermill } from "../../../types/vector/watermill";
import { polygonArea } from "../../geom";
import { makeRng } from "../../prng";
import { calculateWatermillCount, layoutWatermills, surveyedWaterOf } from "../../watermillFabric";
import { featureReservations } from "../environmentState";
import { bridgeGeometry } from "../geometry/network";
import { containsRegion, regionBoolean, regionsExceed } from "../geometry/regions";
import { samplePath } from "../geometry/sampling";
import { allVectorWater, vectorWaterSurfaces } from "../geometry/water";
import { validateVectorWatermills } from "../watermill";
import { onReachableLand, vectorReachableLand } from "./reachability";

/**
 * The watermills of a town on a flowing river (feature parity P9g-4), by the mesh editor's watermill planner
 * (`layoutWatermills`, cut from `buildWatermillPlan`): as many as the FMG economy's water-mill capacity or, without
 * one, the planner's count for the town's buildings; bridge mills first, 36 m apart, each millhouse on the dry bank
 * with its wheel in the water and, on a river 7 m wide or more, a diagonal weir across it. They keep clear of the
 * bridges, the gates and walls, the ferry landings and every reserved ground, and their doors open onto ground reached
 * from the town centre. The site takes in a millhouse standing beyond it.
 */
/** How far across an FMG river's course its surveyed water is sought for a mill's bank. */
const BANK_SEARCH_METERS = 60;

export function raiseVectorWatermills(doc: VectorCityDocument): {
  document: VectorCityDocument;
  wanted: number;
  placed: number;
  /** Why the others were not placed: the test most bank sites failed, the spacing between mills aside. */
  reason?: string;
} {
  const site = doc.site,
    // A river the user may still move has no fixed bank for a mill, as it has none for a harbour.
    rivers = Object.values(doc.paths).filter(
      p => p.role === "river" && !p.id.includes("moat") && p.editPolicy === "fixed"
    );
  if (!site || !rivers.length) return { document: doc, wanted: 0, placed: 0 };
  const buildings = getUrbanDwellings(doc.context.targetPopulation ?? 0),
    capacity = site.descriptor?.economy?.mills?.water,
    wanted =
      typeof capacity === "number" && Number.isFinite(capacity)
        ? Math.max(0, Math.round(capacity))
        : calculateWatermillCount(buildings);
  if (!wanted) return { document: doc, wanted: 0, placed: 0 };
  const water = allVectorWater(doc),
    surveyed = new Set(site.water.flatMap(w => (w.riverPathId ? [w.riverPathId] : []))),
    half = doc.frame.extentMeters / 2,
    waterSurfaces = vectorWaterSurfaces(doc),
    reach = vectorReachableLand(doc, site.center),
    square = (p: Point, r = 1): Point[] => [
      [p[0] - r, p[1] - r],
      [p[0] + r, p[1] - r],
      [p[0] + r, p[1] + r],
      [p[0] - r, p[1] + r]
    ];
  // Which part of `isLand` refused the last point it was asked about: the map's edge or the water.
  let landFailure = "water";
  const tally: Record<string, number> = {};
  const plan = layoutWatermills(
    {
      rivers: rivers.map(r => ({
        id: r.id,
        points: samplePath(r).map(s => s.point),
        widthMeters: r.width.leftMeters + r.width.rightMeters,
        surveyed: surveyed.has(r.id)
      })),
      water: surveyedWaterOf(site.water.flatMap(w => w.polygons.map(p => [p.outer, ...p.holes]))),
      obstacles: {
        bridges: Object.values(doc.connections.bridges).flatMap(b => {
          try {
            const deck = bridgeGeometry(doc, b, waterSurfaces).deck,
              c: Point = [
                deck.reduce((n, p) => n + p[0], 0) / deck.length,
                deck.reduce((n, p) => n + p[1], 0) / deck.length
              ];
            return [{ point: c, radius: Math.max(...deck.map(p => Math.hypot(p[0] - c[0], p[1] - c[1]))) + 10 }];
          } catch {
            return [];
          }
        }),
        walls: Object.values(doc.paths)
          .filter(p => p.role === "wall")
          .flatMap(p => {
            const line = samplePath(p).map(s => s.point);
            return line.slice(1).map((b, i): [Point, Point] => [line[i], b]);
          }),
        gates: Object.values(doc.connections.gates).flatMap(g => {
          const node = doc.connections.nodes[g.nodeId];
          return node ? [node.position] : [];
        }),
        piers: [],
        // Ferry landings, the cemetery and every other reserved ground keep their banks clear of a mill.
        landings: featureReservations(doc).map(r => r.outer)
      },
      passages: Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(p => ({ points: samplePath(p).map(s => s.point), widthMeters: p.width.leftMeters + p.width.rightMeters })),
      fields: [],
      isLand: p => {
        landFailure = Math.abs(p[0]) <= half && Math.abs(p[1]) <= half ? "water" : "frame";
        return landFailure === "water" && !containsRegion(water, p);
      },
      reachable: p => onReachableLand(reach, square(p)),
      // An FMG stream's course runs through its coarse points, up to some 60 m off its surveyed water
      // (docs/analytics/ce-meshless-fmg-20261205.md E).
      bankSearchMeters: BANK_SEARCH_METERS
    },
    { buildingCount: buildings, derivedPopulation: doc.context.targetPopulation ?? 0, targetCount: wanted },
    makeRng(`${doc.recipe.seed}:watermill-fabric`),
    reason => {
      const key = reason === "land" ? landFailure : reason;
      tally[key] = (tally[key] ?? 0) + 1;
    }
  );
  // Bank sites beyond the map's edge say nothing of the river the map shows; when every site lies beyond it, so do
  // the mills (the user's decision 2026-12-05 for the open landmarks).
  const shown = Object.entries(tally).filter(([r]) => r !== "frame"),
    reason =
      plan.mills.length < wanted
        ? shown.length
          ? (shown.filter(([r]) => r !== "spacing").sort((a, b) => b[1] - a[1])[0]?.[0] ?? "spacing")
          : tally.frame
            ? "frame"
            : "no-bank"
        : undefined;
  if (!plan.mills.length) return { document: doc, wanted, placed: 0, ...(reason ? { reason } : {}) };
  const watermills: VectorWatermill[] = plan.mills.map(m => ({
      ...m,
      millhousePolygon: polygonArea(m.millhousePolygon) < 0 ? [...m.millhousePolygon].reverse() : m.millhousePolygon
    })),
    outside = watermills
      .map((m): VectorPolygon => ({ outer: m.millhousePolygon, holes: [] }))
      .filter(r => regionsExceed([r], site.domain, 1e-3));
  const next: VectorCityDocument = {
    ...doc,
    site: outside.length ? { ...site, domain: regionBoolean(site.domain, outside, "union") } : site,
    environment: { features: {}, hidden: [], ...doc.environment, watermills }
  };
  return validateVectorWatermills(next).length
    ? { document: doc, wanted, placed: 0, reason: "invalid" }
    : { document: next, wanted, placed: watermills.length, ...(reason ? { reason } : {}) };
}
