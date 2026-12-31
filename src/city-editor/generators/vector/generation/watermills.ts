import { polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { bridgeGeometry } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsExceed
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorWatermills } from "@/city-editor/generators/vector/watermill";
import {
  calculateWatermillCount,
  layoutWatermills,
  surveyedWaterOf,
  watermillStreamCapacity
} from "@/city-editor/generators/watermillFabric";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorWatermill } from "@/city-editor/types/vector/watermill";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { joinedLand } from "./joinedLand";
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
  // A milling trade of its own is European: rice was hulled and pounded by hand.
  if (!site || !rivers.length || plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan")
    return { document: doc, wanted: 0, placed: 0 };
  const half = doc.frame.extentMeters / 2,
    surveyed = new Set(site.water.flatMap(w => (w.riverPathId ? [w.riverPathId] : []))),
    // The water's own width within the map, by which a river's mills are counted and their wheels sized: FMG's course
    // width is at least 2 m, while a headwater brook's surveyed water can be a few tenths of a metre wide.
    channel = new Map(
      rivers.flatMap(r => {
        const width = surveyedWidth(
          site.water.filter(w => w.riverPathId === r.id).flatMap(w => w.polygons),
          half
        );
        return width === undefined ? [] : [[r.id, width] as const];
      })
    ),
    courseWidth = (r: (typeof rivers)[number]) => r.width.leftMeters + r.width.rightMeters,
    // As many as its rivers keep turning (docs/plan/watermill-stream-capacity.md).
    turned = rivers.reduce((n, r) => n + watermillStreamCapacity(channel.get(r.id) ?? courseWidth(r)), 0),
    buildings = getUrbanDwellings(doc.context.targetPopulation ?? 0),
    capacity = site.descriptor?.economy?.mills?.water,
    wanted = Math.min(
      turned,
      typeof capacity === "number" && Number.isFinite(capacity)
        ? Math.max(0, Math.round(capacity))
        : calculateWatermillCount(buildings)
    );
  if (!wanted) return { document: doc, wanted: 0, placed: 0 };
  const water = allVectorWater(doc),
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
        widthMeters: courseWidth(r),
        // The bank is the water's drawn edge on every river: at a bend it lies off half the course's width, and a
        // millhouse set out from the course alone stood with a corner in the water.
        surveyed: true,
        ...(channel.has(r.id) ? { channelWidthMeters: channel.get(r.id) } : {})
      })),
      water: surveyedWaterOf(
        [
          ...site.water.flatMap(w => w.polygons),
          ...rivers.filter(r => !surveyed.has(r.id)).map(r => pathSurface(r))
        ].map(p => [p.outer, ...p.holes])
      ),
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
  const raised = (watermills: VectorWatermill[]): VectorCityDocument => {
      const outside = watermills
        .map((m): VectorPolygon => ({ outer: m.millhousePolygon, holes: [] }))
        .filter(r => regionsExceed([r], site.domain, 1e-3));
      return {
        ...doc,
        site: outside.length ? { ...site, domain: joinedLand(regionBoolean(site.domain, outside, "union")) } : site,
        environment: { features: {}, hidden: [], ...doc.environment, watermills }
      };
    },
    // One mill the document would refuse is left out, not the town's every mill with it.
    watermills = plan.mills
      .map(m => ({
        ...m,
        millhousePolygon: polygonArea(m.millhousePolygon) < 0 ? [...m.millhousePolygon].reverse() : m.millhousePolygon
      }))
      .filter(m => !validateVectorWatermills(raised([m])).length),
    next = raised(watermills);
  return !watermills.length || validateVectorWatermills(next).length
    ? { document: doc, wanted, placed: 0, reason: "invalid" }
    : {
        document: next,
        wanted,
        placed: watermills.length,
        ...(watermills.length < wanted ? { reason: reason ?? "invalid" } : {})
      };
}

/**
 * The mean width of a river's surveyed water within the map (twice its area over its outline), or undefined when none
 * of it lies within. The map's edge adds its cut twice to the outline, a small share on a river crossing the map.
 */
function surveyedWidth(polygons: VectorPolygon[], half: number): number | undefined {
  if (!polygons.length) return undefined;
  const frame: VectorPolygon = {
      outer: [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half]
      ],
      holes: []
    },
    within = regionBoolean(polygons, [frame], "intersection"),
    area = within.reduce((n, r) => n + regionArea(r), 0),
    outline = within.reduce(
      (n, r) =>
        n +
        [r.outer, ...r.holes].reduce(
          (m, ring) =>
            m +
            ring.reduce(
              (k, p, i) => k + Math.hypot(ring[(i + 1) % ring.length][0] - p[0], ring[(i + 1) % ring.length][1] - p[1]),
              0
            ),
          0
        ),
      0
    );
  return area > 0 && outline > 0 ? (2 * area) / outline : undefined;
}
