import { burgageLandFactor } from "@/city-editor/generators/burgage/profiles";
import { standardGlacisMeters } from "@/city-editor/generators/defenseClearance";
import { nearestOnPolyline, pointInPolygon, polygonCentroid, segmentsIntersect } from "@/city-editor/generators/geom";
import type { MiningTownProgramme } from "@/city-editor/generators/miningTownProgramme";
import {
  buildPopulationFacilityRequests,
  type FacilityCulture
} from "@/city-editor/generators/populationFacilityRequests";
import { type ApproachBand, type SuburbanLotContext, suburbanLotKept } from "@/city-editor/generators/suburbanLanduse";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { gateOpening } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  offsetSimpleRing,
  regionArea,
  regionBoolean
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import {
  descriptorRoadIndex,
  openTownRing,
  type VectorGrowthBand,
  vectorApproachBands,
  vectorGrowthBands
} from "./approachBands";
import { vectorAnchorStrips, vectorGrowthBudget, vectorGrowthPlan, vectorGrowthRegionOf } from "./growthPlan";
import { vectorHousingHeights } from "./housingHeights";
import { townRivers } from "./riverDefence";
import { isNaturalRiverPath } from "./townMoat";

export { descriptorRoadIndex, openTownRing, type VectorGrowthBand, vectorApproachBands, vectorGrowthBands };

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The lot test for houses beyond the wall (P7a): the mesh editor's roadside ribbon (`suburbanLotKept`) for land
 * outside the curtain, the glacis only for the shanty and for residential outskirts (asked for by `residential`
 * when the town inside the wall and the ribbon cannot house everyone, as the mesh editor opens its residential
 * outskirts as suburbs). Inside the wall, or in an open town, every
 * lot keeps its house. A town of an FMG burg with an urban-morphology profile grows by the mesh editor's growth rows
 * instead (`vectorGrowthBands`, P9b).
 */
export function vectorSuburbanLots(
  doc: VectorCityDocument,
  suburb: (cellId: string) => boolean,
  /** Tannery yards: houses beyond the wall keep `TANNERY_HOUSE_CLEARANCE_METERS` from them and thin out to
   * `TANNERY_THINNING_METERS` (pre-acceptance U4). */
  stench: Point[][] = []
): (cellId: string, polygon: Point[], residential: boolean, spare?: boolean) => boolean {
  const { bands, walls, ring: bandRing, open } = vectorApproachBands(doc);
  const outer = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner"));
  if ((!outer && !open) || !bands.length) return () => true;
  // An open town keeps every lot on its own land; beyond it, the roadside rules hold as beyond a wall (P9e).
  const ring = outer ? samplePath(outer).map(s => s.point) : bandRing!,
    growth = vectorGrowthPlan(doc),
    wallDistance = (p: Point) => Math.min(...walls.map(w => nearestOnPolyline(p, w).dist)),
    // The residential outskirts of a wall holding a share of the town (P9h-3) are the town's own blocks: every lot
    // there keeps its house beyond the glacis, as on the mesh editor's outskirts cells.
    outskirts = vectorWallOutskirts(doc),
    glacisMeters = Math.min(...bands.map(b => b.clearance)),
    inOutskirts = (polygon: Point[]) =>
      !!outskirts &&
      containsRegion(outskirts, polygonCentroid(polygon)) &&
      !polygon.some(p => wallDistance(p) < glacisMeters);
  if (growth)
    return (cellId, polygon, residential, spare) => {
      if (pointInPolygon(polygonCentroid(polygon), ring) || inOutskirts(polygon)) return true;
      // The shanty, and the houses the town needs beyond what its interior and the rows hold, keep only the glacis, as
      // on any other town: no one is left unhoused.
      if (residential || suburb(cellId)) {
        const glacis = Math.min(...bands.map(b => b.clearance));
        return !polygon.some(p => wallDistance(p) < glacis);
      }
      return !!vectorGrowthRegionOf(growth, polygon, wallDistance, !spare);
    };
  const ctx: SuburbanLotContext = {
    bands,
    wallDistance,
    slack: 0
  };
  // A roadside plot fronts its road: the lanes behind the front row are yards and gardens, not more rows of houses
  // parallel to the road. Only the shanty and residential outskirts build back from the road.
  const fronts = (polygon: Point[]) =>
    bands.some(b => polygon.some(q => nearestOnPolyline(q, b.points).dist <= ROAD_FRONTAGE_METERS));
  // Beyond the clearance the houses thin out towards the yards, and along a road that passes the tanners' bank they
  // stand sparser than on the others. A plot keeps its house with those odds, drawn from its own position so a
  // regeneration keeps the same plots.
  const yards = stench.map(y => [...y, y[0]]),
    passing = downstreamOf(doc, ring, TANNERY_NEIGHBOURHOOD_METERS),
    tanneryRoads = new Set(bands.filter(b => passing(b.points.slice(0, TANNERY_REACH_SAMPLES)))),
    reeks = (polygon: Point[]) => {
      if (!yards.length) return false;
      const d = Math.min(
        ...yards.map(y =>
          y.some(q => pointInPolygon(q, polygon)) ? 0 : Math.min(...polygon.map(q => nearestOnPolyline(q, y).dist))
        )
      );
      if (d < TANNERY_HOUSE_CLEARANCE_METERS) return true;
      const c = polygonCentroid(polygon),
        road = bands.reduce(
          (best, b) => {
            const dist = nearestOnPolyline(c, b.points).dist;
            return dist < best.dist ? { band: b, dist } : best;
          },
          { band: undefined as ApproachBand | undefined, dist: Infinity }
        ).band;
      let odds = Math.min(
        1,
        (d - TANNERY_HOUSE_CLEARANCE_METERS) / (TANNERY_THINNING_METERS - TANNERY_HOUSE_CLEARANCE_METERS)
      );
      if (road && tanneryRoads.has(road)) odds *= TANNERY_ROAD_HOUSE_SHARE;
      return odds < 1 && positionDraw(c) > odds;
    };
  return (cellId, polygon, residential) =>
    pointInPolygon(polygonCentroid(polygon), ring) ||
    inOutskirts(polygon) ||
    ((residential || suburb(cellId) || fronts(polygon)) &&
      !reeks(polygon) &&
      suburbanLotKept(polygon, cellId, residential || suburb(cellId), ctx));
}

/** The seam between an open town's land and the roadside strips beyond it (P9e): wider than the metre to which
 * `wallBerm` eases the town's outline. */
export const OPEN_SEAM_METERS = 2;
/** Farthest a roadside plot's corner may stand from its road's centre line: road half width plus the verge. */
const ROAD_FRONTAGE_METERS = 8;
/** Half the width of the roadside ribbon land either side of its approach: one row of lots each side. */
const RIBBON_HALF_METERS = 28;
/** Clearance kept from natural river banks so extramural ribbons stay off floodplains. */
const RIVER_FLOODPLAIN_BUFFER_METERS = 14;
/** Minimum ribbon run before a natural river crossing needed to truncate the ribbon on the near bank. */
const MIN_BEFORE_RIVER_METERS = 30;
/** Dwellings a built-up roadside strip of one row each side holds per metre of road (gate-ribbon plan W0: street
 * blocks hold 0.017 dwellings per m², about 50 m² of blocks per metre of road). Provisional until measured on the
 * strips themselves. */
export const RIBBON_DWELLINGS_PER_METER = 0.85;
/** Interior dwellings per m² of free land inside the wall, every lot built, at the measured 2.25 storeys
 * (gate-ribbon plan W2, measured on the W0 cases). */
export const INTERIOR_DWELLINGS_PER_M2 = 0.016;
/** Roadside land a growing approach lays out beyond the dwellings it is to hold, for the lots its gates, junctions
 * and bridges cut away (docs/analytics/ce-meshless-fmg-20261205.md). */
export const GROWTH_RIBBON_MARGIN = 2;
/** The margin for the workshops beyond the town (facility mode) in place of `GROWTH_RIBBON_MARGIN`. */
const WORKS_RIBBON_MARGIN = 8;
/** Shortest strip a growing approach lays out: the faubourg before its gate. */
const MIN_GROWTH_RIBBON_METERS = 40;
/** Length of a strip next to the gate that may widen to a second row of plots. */
const SECOND_ROW_METERS = 100;
/** A strip this close to the river below the town is left to the yards that foul the water (tanneries). */
const DOWNSTREAM_METERS = 80;
/** A road whose first stretch beyond the gate (`TANNERY_REACH_SAMPLES` points 2 m apart) comes this close to the
 * river below the town passes the tanners' bank. */
const TANNERY_NEIGHBOURHOOD_METERS = 200;
const TANNERY_REACH_SAMPLES = 100;
/** Share of the dwellings beyond the wall such a road takes, against its traffic: the town grows on the other roads. */
const TANNERY_RIBBON_WEIGHT = 0.25;
/** No house beyond the wall stands this close to a tannery yard, the shanty included. */
export const TANNERY_HOUSE_CLEARANCE_METERS = 60;
/** Houses beyond the wall thin out from the clearance to this distance from a tannery yard. */
const TANNERY_THINNING_METERS = 250;
/** Share of the plots beyond the wall that keep their house on a road passing the tanners' bank. */
const TANNERY_ROAD_HOUSE_SHARE = 0.4;

/** A uniform draw in [0, 1) fixed by a point (to the decimetre). */
function positionDraw(p: Point): number {
  let h = Math.imul(Math.round(p[0] * 10), 0x85ebca6b) ^ Math.imul(Math.round(p[1] * 10), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Half the stretch of road averaged to ease a strip's line: a gate's dog-leg or a kink of the FMG route does not
 * fold the strip, which still holds the road. */
const RIBBON_EASE_METERS = 15;
/** Farthest the road may stray from a strip's eased line. */
const RIBBON_EASE_TOLERANCE_METERS = 8;

/** A line resampled every `step` metres or less, with each point's distance along it. */
function resampled(points: Point[], step: number): { points: Point[]; along: number[] } {
  const out: Point[] = [points[0]],
    along = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = Math.max(1, Math.ceil(l / step));
    if (l < 1e-9) continue;
    const base = along.at(-1)!;
    for (let j = 1; j <= n; j++) {
      out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
      along.push(base + (l * j) / n);
    }
  }
  return { points: out, along };
}

/**
 * The roadside strip as one polygon that bends with the road: the road's line eased over `RIBBON_EASE_METERS`
 * either way, offset by `width(i)` on both sides. On the inside of a bend, offset points that would run backwards
 * are dropped so the edge stays a single curve. Undefined when the road strays from the eased line or the outline
 * crosses itself (the caller then lays straight pieces).
 */
export function curvedRibbon(run: Point[], width: (i: number) => number): Point[][] | undefined {
  if (run.length < 3) return undefined;
  const reach = Math.max(1, Math.round(RIBBON_EASE_METERS / 5)),
    eased = run.map((_, i): Point => {
      // Ends keep their place so the strip starts at the glacis and ends where the ribbon does.
      const k = Math.min(reach, i, run.length - 1 - i);
      let x = 0,
        y = 0;
      for (let j = i - k; j <= i + k; j++) {
        x += run[j][0];
        y += run[j][1];
      }
      return [x / (2 * k + 1), y / (2 * k + 1)];
    });
  if (run.some(q => nearestOnPolyline(q, eased).dist > RIBBON_EASE_TOLERANCE_METERS)) return undefined;
  const tangents = eased.map((_, i): Point => {
    const a = eased[Math.max(0, i - 1)],
      b = eased[Math.min(eased.length - 1, i + 1)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return l > 1e-9 ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [1, 0];
  });
  const side = (sign: 1 | -1): Point[] => {
    const edge: Point[] = [];
    eased.forEach((p, i) => {
      const t = tangents[i],
        w = width(i) * sign,
        q: Point = [p[0] - t[1] * w, p[1] + t[0] * w],
        prev = edge.at(-1);
      // Inside a bend the offset doubles back; the edge skips to where it moves on again.
      if (prev && (q[0] - prev[0]) * t[0] + (q[1] - prev[1]) * t[1] < 0.5) return;
      edge.push(q);
    });
    // Run on 2 m past both ends, as the straight pieces do, so neighbouring land joins.
    const t0 = tangents[0],
      t1 = tangents.at(-1)!;
    edge[0] = [edge[0][0] - t0[0] * 2, edge[0][1] - t0[1] * 2];
    edge[edge.length - 1] = [edge.at(-1)![0] + t1[0] * 2, edge.at(-1)![1] + t1[1] * 2];
    return edge;
  };
  const left = side(1),
    right = side(-1);
  if (left.length < 2 || right.length < 2) return undefined;
  const outer = [...left, ...right.reverse()];
  return simpleContour(outer, true) ? [outer] : undefined;
}

/** Ground within `meters` of a wall line, as one piece per wall segment (each run on past its ends so the joins are
 * covered): a mitred offset of a bastioned or folded line would cross itself. */
export function wallBerm(line: Point[], meters: number, closed = true): VectorPolygon[] {
  // Pieces are left as they are: a union of hundreds of overlapping quads defeats the polygon kernel. A sampled
  // round wall is eased to metre accuracy first, which a berm of several metres does not notice.
  const eased = simplifyFreehand(closed ? [...line, line[0]] : line, 1);
  if (closed) eased.pop();
  const pieces: VectorPolygon[] = [];
  const n = closed ? eased.length : eased.length - 1;
  for (let i = 0; i < n; i++) {
    const a = eased[i],
      b = eased[(i + 1) % eased.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const u: Point = [((b[0] - a[0]) / l) * meters, ((b[1] - a[1]) / l) * meters],
      v: Point = [-u[1], u[0]];
    pieces.push({
      outer: [
        [a[0] - u[0] + v[0], a[1] - u[1] + v[1]],
        [b[0] + u[0] + v[0], b[1] + u[1] + v[1]],
        [b[0] + u[0] - v[0], b[1] + u[1] - v[1]],
        [a[0] - u[0] - v[0], a[1] - u[1] - v[1]]
      ],
      holes: []
    });
  }
  return pieces;
}

/** The town's interior: the domain inside the closed outer wall, with its gate openings. With `open`, a coastal town's
 * wall from shore to shore stands for it too, closed across its ends (docs/plan/ce-outskirts-workshop-sizes.md §8.19). */
function outerWallRing(doc: VectorCityDocument, open = false): Point[] | undefined {
  const outer =
    townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")) ??
    (open ? townWallPaths(doc).find(p => !p.id.includes("inner")) : undefined);
  return outer ? samplePath(outer).map(s => s.point) : undefined;
}

/**
 * Cut the site to the walled town (gate-ribbon plan W1): the round site the town was planned on keeps only the land
 * inside the outer wall, the ground already reserved beyond it (cemetery, castle, fortress works) and placements.
 * The ring between the round site and a narrower wall holds no street block; the town grows beyond the wall only
 * along the approaches (`raiseVectorShantyLand`, `raiseVectorRibbonLand`). An open sea wall keeps the land on the
 * town's side of its line. A town without a wall keeps its site; one whose wall holds only a share of it keeps the
 * land within the line that wall would take round the whole town.
 */
export function clipVectorDomainToWall(
  doc: VectorCityDocument,
  /** The wall holds a share of the town (P9h-3): the line it would take holding the whole town, within which the
   * land beyond it is the town's residential outskirts. */
  outskirts?: Point[]
): VectorCityDocument {
  const site = doc.site;
  if (!site) return doc;
  const walls = Object.values(doc.paths).filter(p => p.role === "wall" && !p.id.includes("inner"));
  if (!walls.length) return doc;
  const keep: VectorPolygon[] = [
    ...Object.values(doc.connections.gates).map(g => ({ outer: gateOpening(doc, g), holes: [] })),
    ...featureReservations(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind === "reservation")
      .map(r => ({ outer: r.outer, holes: r.holes })),
    ...Object.values(doc.placements).map(p => ({ outer: p.site.outer, holes: p.site.holes }))
  ];
  let inside: VectorPolygon[];
  const ring = outskirts ?? outerWallRing(doc);
  if (ring) inside = [{ outer: ring, holes: [] }];
  else {
    // An open wall line ending at the shore: the land it hides from the centre is outside. A piece of the site that
    // reaches round a wall's end along the shore, or along a river through it, is cut at the wall all the same, so
    // no strip outside the wall is left to the town (a round town ringing an oval sea wall).
    const lines = walls.map(w => samplePath(w).map(q => q.point)),
      crosses = (a: Point, b: Point) =>
        lines.some(line => line.slice(1).some((q, i) => segmentsIntersect(a, b, line[i], q))),
      far = site.domain.flatMap(d => d.outer).reduce((n, p) => Math.max(n, distance(p, site.center)), 0) * 2 + 1,
      beyond = (p: Point): Point => {
        const d = distance(p, site.center) || 1;
        return [
          site.center[0] + ((p[0] - site.center[0]) / d) * far,
          site.center[1] + ((p[1] - site.center[1]) / d) * far
        ];
      },
      // The shadow of each wall segment seen from the centre, out past the site.
      shadows = lines.flatMap(line =>
        line.slice(1).flatMap((b, i): VectorPolygon[] => {
          const a = line[i],
            cross =
              (a[0] - site.center[0]) * (b[1] - site.center[1]) - (a[1] - site.center[1]) * (b[0] - site.center[0]);
          return Math.abs(cross) < 1e-6 ? [] : [{ outer: [a, b, beyond(b), beyond(a)], holes: [] }];
        })
      );
    inside = regionBoolean(site.domain, [...walls.map(w => pathSurface(w)), ...shadows], "difference").filter(piece => {
      const c = polygonCentroid(piece.outer);
      return !crosses(c, site.center);
    });
    // A wall opened on a river bank (`riverBankWall`) holds its own bank: the land across the river is the town's
    // outskirts, not its interior (the user's decision 2026-12-05).
    if (!site.water.some(w => !w.riverPathId)) {
      const river = townRivers(doc);
      if (river.length) {
        const across = regionBoolean(inside, river, "difference").filter(p => !containsRegion([p], site.center));
        if (across.length) inside = regionBoolean(inside, across, "difference");
      }
    }
  }
  let domain: VectorPolygon[];
  try {
    domain = regionBoolean(
      regionBoolean(site.domain, inside, "intersection"),
      regionBoolean(site.domain, keep, "intersection"),
      "union"
    ).filter(r => regionArea(r) > 1);
  } catch {
    return doc;
  }
  if (!domain.length || !domain.every(p => simpleContour(p.outer, true) && p.holes.every(h => simpleContour(h, true))))
    return doc;
  // The town's own land, from which the ribbons and shanty strips beyond it keep a seam.
  return { ...doc, site: { ...site, domain, ...(outskirts ? { edge: domain } : {}) } };
}

/**
 * The residential outskirts of a town whose single outer wall holds a share of it (P9h-3, the mesh editor's walled
 * share): the town's own land (`site.edge`) the wall was drawn inside. Undefined for a wall holding the whole town.
 */
export function vectorWallOutskirts(doc: VectorCityDocument): VectorPolygon[] | undefined {
  return doc.generation?.settings.wallShare && outerWallRing(doc) ? doc.site?.edge : undefined;
}
/** The glacis before a wall: the least clearance of its approach bands. */
function vectorGlacisMeters(doc: VectorCityDocument): number {
  const clearances = vectorApproachBands(doc).bands.map(b => b.clearance);
  return clearances.length
    ? Math.min(...clearances)
    : standardGlacisMeters(doc.context.historicalPeriod, doc.recipe.seed);
}

/** Free land inside the outer wall: the site there less water, reserved ground, placements and every path. With
 * `share` (P9h-3), the residential outskirts beyond the wall's glacis count too. */
export function vectorInteriorFreeM2(doc: VectorCityDocument, outskirts = false): number {
  const wallRing = outerWallRing(doc, true),
    site = doc.site;
  if (!wallRing || !site) return 0;
  const land = outskirts ? (site.edge ?? site.domain) : [{ outer: wallRing, holes: [] }];
  const obstacles: VectorPolygon[] = [
    ...allVectorWater(doc),
    ...featureReservations(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind === "reservation")
      .map(r => ({ outer: r.outer, holes: r.holes })),
    ...Object.values(doc.placements).map(p => ({ outer: p.site.outer, holes: p.site.holes })),
    ...Object.values(doc.paths).flatMap(p => {
      try {
        return [pathSurface(p)];
      } catch {
        return [];
      }
    }),
    // The glacis before the wall, not the ground inside it.
    ...(outskirts
      ? regionBoolean(wallBerm(wallRing, vectorGlacisMeters(doc)), [{ outer: wallRing, holes: [] }], "difference")
      : [])
  ];
  try {
    return regionBoolean(regionBoolean(site.domain, land, "intersection"), obstacles, "difference").reduce(
      (n, r) => n + regionArea(r),
      0
    );
  } catch {
    return 0;
  }
}

/** Dwellings the town needs beyond its wall (gate-ribbon plan §3.3): what the free land inside the wall, every lot
 * built, falls short of the town's dwellings, with a tenth of the interior left for the vacancy CE draws spread. */
export function vectorRibbonShortfall(
  doc: VectorCityDocument,
  storeys: number,
  lotOccupancy = 1,
  /** Population facilities to come (facility mode): their sites inside the town and beyond it, in m². */
  facilities: VectorFacilityLand = NO_FACILITY_LAND,
  /** The wall holds a share of the town (P9h-3): its residential outskirts hold dwellings too. */
  outskirts = false
): { dwellings: number; riverside: number; works: number } {
  const site = doc.site,
    profile = site?.descriptor?.urbanMorphology,
    walled = !!outerWallRing(doc, true);
  if (!site || (!walled && !profile)) return { dwellings: 0, riverside: 0, works: 0 };
  const perM2 = INTERIOR_DWELLINGS_PER_M2 * (storeys / 2.25) * lotOccupancy,
    required = site.descriptor?.burg.dwellings ?? getUrbanDwellings(doc.context.targetPopulation ?? 0),
    // The outskirts facilities stand beyond the wall whatever the interior holds; their land is counted as the
    // dwellings it would take on the roadside. Core facilities that spill beyond a tight walled interior also take
    // roadside land so housing keeps its budget. Riverside works (tanneries, dyers) go to the strips below the town.
    interiorFreeM2 = vectorInteriorFreeM2(doc, outskirts),
    spilledCoreM2 = Math.max(0, facilities.coreM2 - interiorFreeM2),
    works = Math.ceil((facilities.outskirtsM2 + spilledCoreM2) * perM2),
    riverside = Math.ceil(facilities.riversideM2 * perM2),
    // Burgage plots take their yards with them: the interior holds that many times fewer houses (`burgageLandFactor`).
    interiorAt = (perStorey: number) =>
      (Math.max(0, interiorFreeM2 - facilities.coreM2) * perStorey * 0.9) /
      burgageLandFactor({ ...doc.context.requestedSettings, historicalPeriod: doc.context.historicalPeriod });
  if (profile) {
    // A town that grows by its growth plan (P9e-2) builds its outside budget beyond its land first, then fills its
    // interior, raising its houses under growth pressure (P9e-3) before it builds beyond the budget
    // (`placeVectorPerimeterHouses`): the roadside holds the budget and what the raised interior cannot
    // (docs/analytics/ce-meshless-fmg-20261205.md). An open town's land is sized without its budget.
    const { budget } = vectorGrowthBudget(profile, required, walled);
    if (!walled) return { dwellings: budget + works, riverside, works };
    const lift = Math.max(storeys, vectorHousingHeights(doc).pressureStoreys ?? 0),
      raised = interiorAt(perM2 * (lift / storeys));
    return { dwellings: budget + Math.max(0, Math.ceil(required - budget - raised)) + works, riverside, works };
  }
  return { dwellings: Math.max(0, Math.ceil(required - interiorAt(perM2))) + works, riverside, works };
}

export interface VectorFacilityLand {
  coreM2: number;
  outskirtsM2: number;
  riversideM2: number;
}
/** Land a facility takes per m² of its minimum site: its outline, the pieces of the lots it stands across that no
 * rectangular house takes (joined to its parcel), and the lots' share of the block's edges. Measured 2026-11-13 with
 * the interior sized to be built out (pre-acceptance U3): at 1.6 the measured facility towns housed 97–100% of their
 * people inside the wall (1.4: 88–100%, 1.2: 80–99%). */
const FACILITY_PARCEL_FACTOR = 1.6;
/** House land a facility inside the town takes beyond its parcel: the lots left too small beside it and the lane
 * frontage it closes. The lowest value at which the interior of the four measured river towns (polygon and square
 * 5,000, round and square 20,000, facility mode, 2026-11-12) housed everyone, so that the roadside ribbon, built
 * whatever the demand, holds no surplus rows of houses: at 1.15 the round 20,000 town still built 2,147 dwellings
 * beyond its wall it did not need. */
const FACILITY_CORE_DISPLACEMENT = 1.3;
const NO_FACILITY_LAND: VectorFacilityLand = { coreM2: 0, outskirtsM2: 0, riversideM2: 0 };

/** Sites of the population facilities a facility-mode town will raise, inside it, beyond it and beyond it on the
 * river, as the parcels they take on the CE lots. */
export function vectorFacilityLand(
  population: number,
  period: string,
  port: boolean,
  facilityLayout: string | undefined,
  culture: FacilityCulture,
  horseMills?: number,
  /** A mining town's crews: its trades are its own; its works stand on ground of their own, not counted here. */
  mining?: MiningTownProgramme
): VectorFacilityLand {
  if (facilityLayout !== "population" || !population) return NO_FACILITY_LAND;
  const land = { coreM2: 0, outskirtsM2: 0, riversideM2: 0 };
  for (const r of buildPopulationFacilityRequests(population, { period, port, culture, horseMills, mining }).requests) {
    if (r.id.includes(":mine:")) continue;
    const m2 =
      r.asset.minimumSite.reduce((n, p) => n + regionArea({ outer: p.outer, holes: [] }), 0) * FACILITY_PARCEL_FACTOR;
    if (r.zone !== "outskirts") land.coreM2 += m2 * FACILITY_CORE_DISPLACEMENT;
    else if (r.riverbankMaxDistanceMeters !== undefined) land.riversideM2 += m2;
    else land.outskirtsM2 += m2;
  }
  return land;
}

/** Whether a band runs beside the river below the town: the run of each river after it last leaves the wall. */
function downstreamOf(doc: VectorCityDocument, ring: Point[], meters = DOWNSTREAM_METERS): (line: Point[]) => boolean {
  const runs = Object.values(doc.paths)
    .filter(p => p.role === "river" && !p.id.includes("moat"))
    .map(p => {
      const pts = samplePath(p).map(q => q.point),
        last = pts.reduce((k, q, i) => (pointInPolygon(q, ring) ? i : k), -1);
      return last < 0 ? [] : pts.slice(last + 1);
    })
    .filter(run => run.length > 1);
  return line => runs.some(run => line.some(q => nearestOnPolyline(q, run).dist < meters));
}

/**
 * Land for the roadside ribbon of a walled town (P7a, gate-ribbon plan W2): a strip along each approach band from its
 * glacis clearance to the end of its ribbon, measured from the gate, as the mesh editor's outskirts cells hold them.
 * A frontier approach keeps none. The dwellings the interior cannot hold (`shortfall`) lengthen the strips by the
 * approaches' traffic; a strip beside the river below the town takes none of them (the tanneries' bank), and one
 * reaching the frame's edge widens to a second row instead. In the barbican era each lengthened strip keeps the
 * reach of a barbican to come. The strips start beyond the glacis, so they never join the town's land.
 */
export function raiseVectorRibbonLand(
  doc: VectorCityDocument,
  faubourgAdded: boolean,
  shortfall = 0,
  barbicanSlack = 0,
  /** Dwellings' worth of riverside works for the strips beside the river below the town. */
  riverside = 0,
  /** The town's land runs on beyond its wall as residential outskirts (P9h-3): the strips start a seam beyond it. */
  outskirts = false,
  /** Dwellings' worth of the workshops beyond the town (facility mode), counted in `shortfall` too. */
  works = 0
): { document: VectorCityDocument; unplacedLength: number } {
  const site = doc.site;
  const none = { document: doc, unplacedLength: 0 };
  if (!site) return none;
  const approachBands = vectorApproachBands(doc, { openWall: true, chain: outskirts }),
    // Each approach run on along the road its far end meets (`chain`), for a band whose own road ends before its
    // ribbon does: a short way from the gate to a junction, beyond which the road it joins leads on (burg 74).
    chained = new Map(
      (outskirts ? [] : vectorApproachBands(doc, { openWall: true, chain: true }).bands).map(b => [b.groupId, b.points])
    ),
    // An open town's roadside grows from the edge of its own land (P9e).
    open = !outerWallRing(doc, true) && !!approachBands.open,
    ring = outerWallRing(doc, true) ?? (open ? approachBands.ring : undefined);
  if (!ring) return none;
  void faubourgAdded;
  const slack = open ? 0 : barbicanSlack;
  const half = doc.frame.extentMeters / 2 - 4,
    strips: VectorPolygon[] = [],
    roads = site.descriptor?.roads ?? [],
    downstream = downstreamOf(doc, ring),
    // The gate end of a road passing the tanners' bank (pre-acceptance U4): the stench keeps the houses away.
    nearTanneries = downstreamOf(doc, ring, TANNERY_NEIGHBOURHOOD_METERS);
  // An FMG burg with an urban-morphology profile grows its approaches by the mesh editor's growth plan (P9b): their
  // lengths and shares of the dwellings the interior cannot hold come from it.
  const approach = approachBands.bands,
    growth = vectorGrowthBands(doc, approach),
    bands: ApproachBand[] = growth ?? approach.filter(b => b.profile !== "frontier");
  const traffic = (id: string) => {
    const i = descriptorRoadIndex(roads, id);
    return i >= 0 ? Math.max(0, roads[i].traffic ?? 0) : 0;
  };
  const share = (b: ApproachBand) => (growth ? (b as VectorGrowthBand).weight : traffic(b.groupId) + 1);
  const takers = bands.filter(b => !downstream(b.points)),
    weights = takers.map(
      b => share(b) * (nearTanneries(b.points.slice(0, TANNERY_REACH_SAMPLES)) ? TANNERY_RIBBON_WEIGHT : 1)
    ),
    total = weights.reduce((n, w) => n + w, 0);
  // The river below the town takes the works that foul the water; without such a strip they share the others.
  // Away from the tanners' bank where another road can take them.
  const below = bands.filter(b => downstream(b.points)),
    clean = takers.filter(b => !nearTanneries(b.points.slice(0, TANNERY_REACH_SAMPLES))),
    banks = below.length ? below : clean.length ? clean : takers;
  const glacis = bands.length
    ? Math.min(...bands.map(b => b.clearance))
    : standardGlacisMeters(doc.context.historicalPeriod, doc.recipe.seed);
  // Natural river floodplain clearance so extramural ribbons stop clear of flood-prone banks (artificial moats aside).
  const representedRivers = new Set((doc.site?.water ?? []).flatMap(w => (w.riverPathId ? [w.riverPathId] : [])));
  const naturalRiverSurfaces: VectorPolygon[] = [
    ...(doc.site?.water ?? []).filter(w => w.riverPathId).flatMap(w => w.polygons),
    ...Object.values(doc.paths)
      .filter(p => isNaturalRiverPath(p) && !representedRivers.has(p.id))
      .map(pathSurface)
  ];
  const riverFloodplains: VectorPolygon[] = naturalRiverSurfaces.flatMap(surface => {
    const buffered = offsetSimpleRing(surface.outer, RIVER_FLOODPLAIN_BUFFER_METERS);
    return [buffered ? { outer: buffered, holes: [] } : surface];
  });
  /** Land no strip takes: the water, river floodplains, the reserved features, and the town's own land with its glacis or seam. */
  const obstacles: VectorPolygon[] = [
    ...allVectorWater(doc),
    ...riverFloodplains,
    ...featureReservations(doc),
    ...(open
      ? // An open town's strips stand a seam apart from its own land, so its street blocks keep their outlines.
        (site.edge ?? site.domain).flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)])
      : [
          { outer: ring, holes: [] },
          // The glacis along the whole wall, not only before the gates.
          ...wallBerm(ring, glacis),
          // Residential outskirts: a seam apart from the town's own land, as an open town's strips.
          ...(outskirts ? (site.edge ?? site.domain).flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)]) : [])
        ])
  ];
  /** A strip of land along `run`, `width` either side of it at each point. */
  const stripOf = (run: Point[], width: (i: number) => number): VectorPolygon[] => {
    const pieces: VectorPolygon[] = [];
    // One band either side of the road, offset from its eased line, so the strip bends with the road
    // (pre-acceptance U4); a bend too sharp for the band falls back to straight pieces along the road.
    const curved = curvedRibbon(run, width);
    if (curved)
      return curved.map(c => ({
        outer: c.map(([x, y]): Point => [Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, y))]),
        holes: []
      }));
    for (let i = 0; i + 1 < run.length; ) {
      let j = i + 1;
      while (j + 1 < run.length && nearestOnPolyline(run[j], [run[i], run[j + 1]]).dist < 3) j++;
      const a = run[i],
        b = run[j],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l >= 10) {
        const w = width(i),
          n: Point = [(-(b[1] - a[1]) / l) * w, ((b[0] - a[0]) / l) * w],
          // Pieces overlap a little at the bends so the strip stays one piece.
          t: Point = [((b[0] - a[0]) / l) * 2, ((b[1] - a[1]) / l) * 2],
          a2: Point = [a[0] - t[0], a[1] - t[1]],
          b2: Point = [b[0] + t[0], b[1] + t[1]];
        pieces.push({
          outer: (
            [
              [a2[0] + n[0], a2[1] + n[1]],
              [b2[0] + n[0], b2[1] + n[1]],
              [b2[0] - n[0], b2[1] - n[1]],
              [a2[0] - n[0], a2[1] - n[1]]
            ] as Point[]
          ).map(([x, y]): Point => [Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, y))]),
          holes: []
        });
      }
      i = j;
    }
    return pieces;
  };
  /** The land a strip along `run` holds once the water, the features and the town's own land are taken out. */
  const usableM2 = (run: Point[]) => {
    try {
      return regionBoolean(
        regionBoolean(
          stripOf(run, () => RIBBON_HALF_METERS),
          [],
          "union"
        ),
        obstacles,
        "difference"
      ).reduce((n, r) => n + regionArea(r), 0);
    } catch {
      return Infinity;
    }
  };
  let unplacedLength = 0;
  for (const band of bands) {
    const k = takers.indexOf(band),
      extra =
        (k >= 0 && shortfall > 0 ? (shortfall * weights[k]) / total / RIBBON_DWELLINGS_PER_METER + slack : 0) +
        (riverside > 0 && banks.includes(band) ? riverside / banks.length / RIBBON_DWELLINGS_PER_METER : 0);
    // A road by the tanners' bank keeps half its ribbon: its land would mostly stand empty (`vectorSuburbanLots`).
    const planned = band.length * (nearTanneries(band.points.slice(0, TANNERY_REACH_SAMPLES)) ? 0.5 : 1) + extra,
      own = resampled(band.points, 5),
      // Every 5 m along the road, measured along it from the gate, then the stretch the ribbon may hold. A band
      // whose own road ends short of its ribbon runs on along the road that road joins.
      { points: line, along } =
        own.along.at(-1)! < band.clearance + planned && chained.has(band.groupId)
          ? resampled(chained.get(band.groupId)!, 5)
          : own,
      inFrame = (q: Point) =>
        Math.abs(q[0]) <= half - RIBBON_HALF_METERS && Math.abs(q[1]) <= half - RIBBON_HALF_METERS,
      kept = line.map((q, i) => along[i] >= band.clearance && along[i] <= band.clearance + planned && inFrame(q)),
      first = kept.indexOf(true),
      last = first < 0 ? -1 : kept.indexOf(false, first) < 0 ? kept.length - 1 : kept.indexOf(false, first) - 1;
    if (first < 0 || last - first < 1) continue;
    // The ribbon ends where the frame first cuts the road: a piece beyond would stand apart from the town.
    let run = line.slice(first, last + 1),
      wanted = planned;
    const from = (i: number) => along[first + i] - along[first];
    // Stop the ribbon before a natural river floodplain when enough room already exists on the town side,
    // so suburbs do not leap across the river into disconnected strips on the far bank.
    if (riverFloodplains.length) {
      const crossIdx = run.findIndex(pt => containsRegion(riverFloodplains, pt));
      if (crossIdx >= 2 && from(crossIdx - 1) >= MIN_BEFORE_RIVER_METERS) {
        run = run.slice(0, crossIdx);
      }
    }
    /** Land a growing approach's dwellings lack on the strip the frame and the water leave it, in m². */
    let landShort: number | undefined;
    if (growth) {
      // A growing approach (P9b) lays out the land its dwellings take, not its growth plan's full reach: the town's
      // outside budget is in the shortfall already, and the rest of the reach stood empty beyond the last house
      // (docs/analytics/ce-meshless-fmg-20261205.md). The strip is measured on the land it holds, water and
      // features taken out, and keeps the barbican's reach beyond; the plan's reach stays the most it lays out.
      const held =
          (k >= 0 && shortfall > 0 ? (shortfall * weights[k]) / total : 0) +
          (riverside > 0 && banks.includes(band) ? riverside / banks.length : 0),
        // A workshop's yard fits the strip less closely than a row of houses: its share takes a wider margin.
        yards = k >= 0 && shortfall > 0 ? (Math.min(works, shortfall) * weights[k]) / total : 0,
        // Burgage plots take their yards with them (`burgageLandFactor`).
        need =
          ((held * GROWTH_RIBBON_MARGIN + yards * (WORKS_RIBBON_MARGIN - GROWTH_RIBBON_MARGIN)) *
            burgageLandFactor({ ...doc.context.requestedSettings, historicalPeriod: doc.context.historicalPeriod })) /
          INTERIOR_DWELLINGS_PER_M2,
        tail = k >= 0 && shortfall > 0 ? slack : 0;
      let lo = Math.max(
          1,
          from(run.length - 1) >= MIN_GROWTH_RIBBON_METERS
            ? run.findIndex((_, i) => from(i) >= MIN_GROWTH_RIBBON_METERS)
            : run.length - 1
        ),
        hi = run.length - 1;
      const whole = usableM2(run.slice(0, hi + 1));
      landShort = Math.max(
        0,
        (held *
          burgageLandFactor({ ...doc.context.requestedSettings, historicalPeriod: doc.context.historicalPeriod })) /
          INTERIOR_DWELLINGS_PER_M2 -
          whole
      );
      if (whole >= need) {
        // The shortest strip, at least the faubourg, whose land holds them.
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (usableM2(run.slice(0, mid + 1)) >= need) hi = mid;
          else lo = mid + 1;
        }
        const end = run.findIndex((_, i) => from(i) >= from(hi) + tail),
          cut = end < 0 ? run.length - 1 : end;
        run = run.slice(0, cut + 1);
        wanted = from(cut);
      }
    }
    // A strip the frame cuts short takes some of the rest as a second row, but only in the faubourg before the
    // gate: further out a medieval suburb is one row of plots on the road with yards and fields behind them.
    const reach = from(run.length - 1),
      doubled = extra > 0 && reach < wanted * 0.95 ? Math.min(reach, SECOND_ROW_METERS) : 0,
      rows = doubled > 0 ? 2 : 1;
    // A growing approach falls short only when its land cannot hold its dwellings, the reach of its plan aside, by a
    // step along the road or more. An open town houses them on its own land as before (its strips were never measured).
    if (landShort !== undefined) {
      const short = landShort / (2 * RIBBON_HALF_METERS);
      if (!open && short >= 5) unplacedLength += short;
    } else if (extra > 0 && reach + doubled < wanted * 0.95) unplacedLength += wanted - reach - doubled;
    strips.push(...stripOf(run, i => RIBBON_HALF_METERS * (rows === 2 && from(i) < doubled ? 2 : 1)));
  }
  // The ways out to the anchors beyond the town (a cemetery, a religious house) draw houses round them (P9e-2).
  if (growth) strips.push(...vectorAnchorStrips(doc, RIBBON_HALF_METERS));
  if (!strips.length) return { ...none, unplacedLength };
  const land = regionBoolean(regionBoolean(strips, [], "union"), obstacles, "difference").filter(
    r => regionArea(r) > 200
  );
  if (!land.length) return { ...none, unplacedLength };
  const domain = regionBoolean(site.domain, land, "union");
  return domain.every(p => simpleContour(p.outer, true) && p.holes.every(h => simpleContour(h, true)))
    ? {
        document: { ...doc, site: { ...site, domain, ...(open ? { edge: site.edge ?? site.domain } : {}) } },
        unplacedLength
      }
    : { ...none, unplacedLength };
}
