import {
  descriptorRiverCrossing,
  roadFromFerryLanding,
  roadToFerryLanding
} from "@/city-editor/generators/vector/generation/ferries";
import { containsRegion, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import {
  copy,
  filletCourse,
  importedPath,
  surfaceHolds,
  withoutRepeats,
  withoutShortEnds,
  withoutSpikes
} from "./courses";
import type { DescriptorInput } from "./fmgInput";

/** The road CE lays from a port's centre to the shore its sea route leaves from, when no land road reaches it. */
export const SHORE_ROAD_PREFIX = "fmg-shore-road:";

/** How far either side of FMG's crossing a road may meet the river it bridges. */
const CROSSING_MARGIN_METERS = 20;

/**
 * An imported road whose course folds its own width (an FMG road that turns back on itself near the town point) is
 * drawn with its corners rounded, as a carriageway would take them. A course that still folds on a stub at its far end
 * shorter than the road is wide (a branch FMG cut at the window's edge a step past a turn) loses the stub.
 */
function simplifyPreserving(
  points: Point[],
  tolerance: number,
  pinned?: readonly (readonly [number, number])[]
): Point[] {
  if (!pinned?.length || points.length <= 2) return simplifyFreehand(points, tolerance);
  const cuts: number[] = [0];
  for (let i = 1; i < points.length - 1; i++)
    if (pinned.some(q => Math.hypot(points[i][0] - q[0], points[i][1] - q[1]) < 1e-6)) cuts.push(i);
  cuts.push(points.length - 1);
  const out: Point[] = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const part = simplifyFreehand(points.slice(cuts[k], cuts[k + 1] + 1), tolerance);
    out.push(...(k ? part.slice(1) : part));
  }
  return out;
}

function importedRoad(
  id: string,
  points: Point[],
  width: number,
  pinned?: readonly (readonly [number, number])[]
): VectorPath {
  const path = importedPath(id, "road", points, width);
  if (surfaceHolds(path)) return path;
  const straightened = withoutSpikes(withoutRepeats(points).points),
    trimmed = withoutShortEnds(straightened, width);
  for (const course of [
    straightened,
    filletCourse(straightened, width * 0.55),
    trimmed,
    ...[0.5, 1, 2, 4].map(tolerance => simplifyPreserving(straightened, tolerance, pinned))
  ]) {
    if (course.length < 2) continue;
    const eased = importedPath(id, "road", course, width);
    if (surfaceHolds(eased)) return eased;
  }
  return path;
}

/** FMG's roads, and a port's own way to its shore. */
export function layFmgRoads({ doc, d, fixed, site }: DescriptorInput) {
  for (const [i, road] of d.roads.entries())
    if (road.group !== "searoutes") {
      const id = `fmg-road:${road.routeId}:${i}`;
      const crossing =
        road.sharedCrossingId !== undefined ? fixed?.crossings.find(c => c.id === road.sharedCrossingId) : undefined;
      const pinned = crossing ? [crossing.approachA, crossing.approachB] : undefined;
      doc.paths[id] = importedRoad(id, road.path.map(copy), fixed?.roadWidthMeters ?? 5, pinned);
      for (const [j, branch] of (road.sharedBranches ?? []).entries()) {
        const branchId = `fmg-branch:${road.routeId}:${i}:${j}`;
        doc.paths[branchId] = importedRoad(branchId, branch.path.map(copy), fixed?.roadWidthMeters ?? 5, pinned);
      }
    }
  // A port no land road of FMG's reaches (13 Seras: only its sea route) has a road of its own from its centre down to
  // the shore its sea route leaves from, as a town's way to its harbour: its wall takes a gate there and its streets
  // and harbour hang on it (docs/analytics/ce-meshless-fmg-20261205.md, M).
  const seaRoute = d.roads.findIndex(r => r.group === "searoutes" && r.path.length);
  if (d.burg.port && seaRoute >= 0 && d.roads.every(r => r.group === "searoutes")) {
    const road = d.roads[seaRoute],
      id = `${SHORE_ROAD_PREFIX}${road.routeId}:${seaRoute}`,
      water = site.water.filter(w => !w.riverPathId).flatMap(w => w.polygons),
      course = [copy(site.center), ...road.path.map(copy)].filter(
        (q, i, all) => !i || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 1
      ),
      cut = roadToFerryLanding(course, (fixed?.roadWidthMeters ?? 5) / 2, q => containsRegion(water, q), site.center);
    if (cut && cut.length >= 2) doc.paths[id] = importedRoad(id, cut, fixed?.roadWidthMeters ?? 5);
  }
}

/** Ends the roads at the ferries that carry them over. */
export function endRoadsAtFerries({ doc, d, site }: DescriptorInput) {
  // A road over a river FMG crosses by ferry ends on the town bank, where its ferry lands (P5b-4).
  for (const river of d.rivers) {
    if (descriptorRiverCrossing(d, river).kind !== "ferry") continue;
    const channel = [
      ...site.water.filter(w => w.riverPathId?.startsWith(`fmg-river:${river.riverId}:`)).flatMap(w => w.polygons),
      ...Object.values(doc.paths)
        .filter(
          p =>
            p.role === "river" &&
            p.id.startsWith(`fmg-river:${river.riverId}:`) &&
            !site.water.some(w => w.riverPathId === p.id)
        )
        .map(pathSurface)
    ];
    if (!channel.length) continue;
    for (const [i, road] of d.roads.entries()) {
      const id = `fmg-road:${road.routeId}:${i}`,
        path = doc.paths[id];
      if (!path || road.sharedCrossingId !== undefined) continue;
      const wet = (p: Point) => containsRegion(channel, p),
        cut = roadToFerryLanding(road.path.map(copy), path.width.leftMeters, wet, site.center);
      if (!cut) continue;
      doc.paths[id] = importedRoad(id, cut, path.width.leftMeters + path.width.rightMeters);
      // The road goes on beyond the river from where the ferry lands on the far bank (P9g-3), as the mesh editor
      // draws its river connection's far road.
      const far = roadFromFerryLanding(road.path.map(copy), path.width.leftMeters, wet, site.center);
      if (far) doc.paths[`${id}:far`] = importedRoad(`${id}:far`, far, path.width.leftMeters + path.width.rightMeters);
    }
  }
}

/** Ends the roads that run into water nothing bridges. */
export function endRoadsAtShores({ doc, fixed, site }: DescriptorInput) {
  // A land road FMG drew straight across the sea or a lake to its next node ends on the town's shore: nothing
  // bridges open water, and a road left running into it would hold the whole town back (`unbridged-road`).
  const endAtShore = (water: VectorPolygon[]) => {
    if (water.length)
      for (const path of Object.values(doc.paths)) {
        if (path.role !== "road" || !/^fmg-(road|branch):/.test(path.id)) continue;
        if (!regionsOverlap(regionBoolean([pathSurface(path)], site.domain, "intersection"), water, 1e-5)) continue;
        const cut = roadToFerryLanding(
          samplePath(path).map(s => s.point),
          path.width.leftMeters,
          p => containsRegion(water, p),
          site.center
        );
        if (cut && cut.length >= 2) doc.paths[path.id] = importedRoad(path.id, cut, path.width.leftMeters * 2);
      }
  };
  endAtShore(site.water.filter(w => !w.riverPathId).flatMap(w => w.polygons));
  // So does a road into a surveyed river where FMG certified no crossing (its bridges come as fixed crossings below):
  // a river FMG's road runs along, or one too wide or skewed for the period, has no bridge, as at the bank of a ferry.
  // The water at FMG's own crossings is left out: a road meeting its bridge reaches the water under the deck.
  if (fixed)
    endAtShore(
      regionBoolean(
        site.water
          .filter(w => fixed.rivers.some(r => r.rings.length && w.riverPathId?.startsWith(`fmg-river:${r.id}:`)))
          .flatMap(w => w.polygons),
        fixed.crossings.map(c =>
          pathSurface(
            importedPath(
              "crossing-probe",
              "road",
              [c.approachA, c.deckA, c.deckB, c.approachB].map(copy),
              fixed.roadWidthMeters + CROSSING_MARGIN_METERS * 2
            )
          )
        ),
        "difference"
      )
    );
}
