/** The lesser parish churches of a walled Christian town, each in its small churchyard among the houses
 * (docs/plan/ce-meshless-town-churches-and-squares.md §4). */

import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import { placementFootprint } from "@/buildings/placementModels";
import { nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorCrossTown } from "./civicFurniture";
import { civicAngle } from "./civicPlan";
import { vectorTownProfile } from "./housingCulture";

export const PARISH_CHURCH_PREFIX = "feature:parish-church:";
const MODEL_ID = "town-church-parish";
/** The churchyard round the church: this much ground beyond its ends and sides. */
const YARD = { ends: 5, sides: 8 };
/** Its edge stands this far off the street it fronts, and off anything else. */
const VERGE_METERS = 1;
/** People to a parish. Most towns of central and southern Europe had one great parish church and a few under it; the
 * old towns of England had a church to every few streets. Both are this project's figures, not a source's. */
const PEOPLE_PER_PARISH = { few: 3000, many: 1500 };
/** The least town with more than its one church, and the most churches laid besides it. */
const LEAST_POPULATION = 4000;
const MOST_CHURCHES = 12;
/** Churches keep this far apart, less where the town is too small for all of them. */
const SPACING_METERS = [150, 110, 80] as const;
const STEP_METERS = 10;

/** How many parish churches a walled Christian town of this size has besides its great one. */
export function parishChurchCount(population: number, profile: BuildingAppearanceProfile, seed: string): number {
  if (population < LEAST_POPULATION) return 0;
  const people = profile === "atlantic" ? PEOPLE_PER_PARISH.many : PEOPLE_PER_PARISH.few,
    // One town's parishes are not another's: up to a quarter more or fewer.
    share = makeRng(`${seed}:parishes`).range(0.75, 1.25);
  return Math.max(1, Math.min(MOST_CHURCHES, Math.round((population / people) * share)));
}

/** The groups whose walled towns have lesser parish churches and a centre of their own plan. */
const PARISH_GROUPS: ReadonlySet<string> = new Set(["capital", "city", "town"]);
export const isParishTown = (group: string | undefined, walled: boolean): boolean =>
  walled && group !== undefined && PARISH_GROUPS.has(group);
/** Whether a document is such a town: a document made before the settlement groups, or without one, is not. */
export const hasParishChurches = (
  doc: Pick<VectorCityDocument, "context">,
  settings: Pick<VectorGenerationSettings, "wall">
): boolean => isParishTown(doc.context.settlementGroup, settings.wall !== "none");

/** A parish church's plot: along its nave, and across it. */
export function parishChurchPlot(): { length: number; width: number } {
  const f = placementFootprint(MODEL_ID, "low");
  if (!f) throw new Error("parish-church-model");
  return { length: 2 * (f.halfX + YARD.ends), width: 2 * (f.halfZ + YARD.sides) };
}

/**
 * Raises the town's parish churches beside its streets, as far from one another, from the great church and from the
 * religious houses as the town allows, each with its long axis nearer east to west than north to south. Mutates the
 * document; returns how many were wanted and placed.
 */
export function raiseParishChurches(doc: VectorCityDocument): { wanted: number; placed: number } {
  const site = doc.site,
    population = doc.context.targetPopulation ?? 0;
  if (!site || !doc.environment?.features["feature:civic-church"] || !vectorCrossTown(doc))
    return { wanted: 0, placed: 0 };
  const wanted = parishChurchCount(population, vectorTownProfile(doc), doc.recipe.seed),
    plot = parishChurchPlot(),
    footprint = placementFootprint(MODEL_ID, "low")!,
    // A precinct's own way in, such as the castle's, is no street to build a church on.
    roads = Object.values(doc.paths).filter(p => p.role === "road" && !p.id.startsWith("feature:")),
    blocked: VectorPolygon[] = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation"),
      ...Object.values(doc.paths).map(pathSurface)
    ],
    rng = makeRng(`${doc.recipe.seed}:parish-churches`);
  const boxAt = (c: Point, angle: number, length: number, width: number): Point[] => {
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    return [
      [-length / 2, -width / 2],
      [length / 2, -width / 2],
      [length / 2, width / 2],
      [-length / 2, width / 2]
    ].map(([x, y]): Point => [c[0] + x * cos - y * sin, c[1] + x * sin + y * cos]);
  };
  // Plots along both sides of every street inside the town.
  const candidates: { center: Point; angle: number; jitter: number }[] = [];
  for (const road of roads) {
    const line = samplePath(road).map(s => s.point),
      half = Math.max(road.width.leftMeters, road.width.rightMeters);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (span < 1e-6) continue;
      const u: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span],
        angle = civicAngle(u),
        // The nave runs along the street, or stands square to it where the street runs north.
        along = Math.abs(u[0]) >= Math.abs(u[1]),
        back = half + VERGE_METERS + (along ? plot.width : plot.length) / 2;
      for (let t = STEP_METERS / 2; t < span; t += STEP_METERS)
        for (const side of [1, -1])
          candidates.push({
            center: [a[0] + u[0] * t - u[1] * side * back, a[1] + u[1] * t + u[0] * side * back],
            angle,
            jitter: rng()
          });
    }
  }
  const clear = candidates.filter(({ center, angle }) => {
    const grown = [
      {
        outer: boxAt(center, angle, plot.length + 2 * VERGE_METERS - 0.1, plot.width + 2 * VERGE_METERS - 0.1),
        holes: []
      }
    ];
    return !regionsExceed(grown, site.domain, 1e-3) && !regionsOverlap(grown, blocked, 1e-3);
  });
  const middle = (ring: readonly Point[]): Point => [
      ring.reduce((n, p) => n + p[0], 0) / ring.length,
      ring.reduce((n, p) => n + p[1], 0) / ring.length
    ],
    great = middle(doc.environment.features["feature:civic-church"].boundary.outer),
    others: Point[] = [great, ...Object.values(doc.environment.monasteries ?? {}).map(m => middle(m.precinct))],
    chosen: typeof candidates = [];
  const gap = (p: Point) =>
    Math.min(...[...others, ...chosen.map(c => c.center)].map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
  for (const spacing of SPACING_METERS)
    while (chosen.length < wanted) {
      // A parish lies about its church: the next stands where the churches so far leave the widest ground, not
      // against the wall at the town's far end.
      let best: { c: (typeof candidates)[number]; score: number } | undefined;
      for (const c of clear) {
        const d = gap(c.center);
        if (d < spacing) continue;
        const score = Math.min(d, spacing * 1.6) + c.jitter * spacing * 0.5;
        if (!best || score > best.score) best = { c, score };
      }
      if (!best) break;
      chosen.push(best.c);
    }
  chosen.forEach(({ center, angle }, k) => {
    const id = `${PARISH_CHURCH_PREFIX}${k}`,
      outer = boxAt(center, angle, plot.length, plot.width),
      boundary: VectorPolygon = { outer: polygonArea(outer) < 0 ? outer.reverse() : outer, holes: [] },
      building = { outer: boxAt(center, angle, footprint.halfX * 2, footprint.halfZ * 2), holes: [] },
      road = roads
        .map(r => ({
          r,
          d: nearestOnPolyline(
            center,
            samplePath(r).map(s => s.point)
          ).dist
        }))
        .sort((a, b) => a.d - b.d)[0].r,
      access = nearestRoadAnchor(road, center),
      target = evaluateAnchor(road, access),
      entrance = nearestOnPolyline(target, [...boundary.outer, boundary.outer[0]]).point,
      pathId = `${id}:access`,
      placementId = `parish:church:${k}`;
    doc.paths[pathId] = {
      id: pathId,
      role: "road",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([entrance, target], "polyline", false),
      width: { leftMeters: 1, rightMeters: 1, stations: [] }
    };
    joinVectorGenerationAnchors(doc, [access, { pathId, segmentId: "segment:0", t: 1 }]);
    doc.placements[placementId] = {
      id: placementId,
      modelId: MODEL_ID,
      position: center,
      facingDegrees: (((180 + (angle * 180) / Math.PI) % 360) + 360) % 360,
      origin: "automatic",
      editPolicy: "editable",
      site: building,
      accesses: [access],
      appearance: { quality: "low" },
      display: {
        kind: "landmark",
        footprint: [building],
        provenance: "copied",
        note: "A lesser parish church; excluded from residential capacity.",
        dwellings: 0
      }
    };
    doc.environment!.features[id] = {
      id,
      kind: "temple",
      boundary,
      access,
      entrance,
      connector: [entrance, target],
      pathIds: [pathId],
      placementIds: [placementId],
      // Flat: ground of any height is drawn over the church in plan, and left out under its model in 3D.
      pieces: [{ id: `${id}:yard`, role: "ground", polygon: boundary, heightMeters: 0, color: "#9fb58a" }],
      settings: { density: 0, heightMeters: 13.9, activity: "closed", culture: "stone", moatWidthMeters: 0 },
      editPolicy: "editable"
    };
  });
  if (chosen.length) rebuildRoadGraph(doc);
  return { wanted, placed: chosen.length };
}
