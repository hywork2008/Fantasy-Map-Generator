import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { unpackLine, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import {
  indexedContains,
  regionArea,
  regionBoolean,
  regionsOverlap,
  type VectorPolygon
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import { growthRandom } from "@/utils/urbanMorphology";
import { unpinched } from "./forest";
import type { VectorPerimeterPlan } from "./perimeter";
import { OPEN_SEAM_METERS, wallBerm } from "./suburbs";
import { streetBlockOf } from "./wards";

/**
 * The edge of an unwalled town laid out in uneven blocks (docs/plan/ce-meshless-unwalled-irregular-town.md §5.6): a
 * block the town surrounds is built up whole; one with a side on the open country keeps its houses along its streets
 * and thins out towards the fields; beyond the town a single row lines the main roads and ends house by house.
 */
export interface TownOutskirts {
  /** How far a lot stands back from the streets that serve it, in metres; undefined in a block the town surrounds. */
  depth: (districtId: string, polygon: Point[]) => number | undefined;
  /** How far out along its road a roadside lot beyond the town stands, 0 at the town to 1 at the strips' end. */
  outward: (polygon: Point[]) => number;
  /** Whether a lot is built before the town runs short of room. */
  keeps: (districtId: string, polygon: Point[], inside: boolean) => boolean;
  /** Place in the build order, 0 first to 1 last, from the lot's draw. */
  rank: (districtId: string, polygon: Point[], inside: boolean, draw: number) => number;
  /** Whether a street of an edge block runs along the open country, behind the houses. */
  back: (districtId: string, line: Point[]) => boolean;
  /** Whether a point lies on the town's edge towards the open country. */
  facesCountry: (p: Point) => boolean;
  /** Whether a point lies on the town's own land, not on the roadside beyond it. */
  inTown: (p: Point) => boolean;
  /** Whether a street block without a house is given back to the fields. */
  open: (districtId: string) => boolean;
}

/** An edge of the town this close to a street, water or reserved ground does not face the open country. */
const ROAD_SIDE_METERS = 6;
const WATER_SIDE_METERS = 12;
const EDGE_STEP_METERS = 4;
/** A block with this much of its outline on the open country is a block of the edge. */
const LEAST_OPEN_METERS = 10;
/** A block's outline lies on the town's edge within this. */
const TOUCH_METERS = 1.5;
/** A street this near the open country runs along it. */
const BACK_METERS = 7;
/** Lots of an edge block stand back from its streets at most this far, less up to `DEPTH_NOISE_METERS` by its draw. */
const EDGE_DEPTH_METERS = 26;
const DEPTH_NOISE_METERS = 12;
/** Depth at which an edge lot comes last in the build order. */
const LAST_DEPTH_METERS = 45;
/** The single row beyond the town: its houses stand this near the road's middle. */
const ROADSIDE_METERS = 16;
/** Width of the land laid out for it either side of the road: the row, its yards and the workshops among them. */
const ROADSIDE_HALF_METERS = 28;
/** Odds a roadside lot is built, at the town and at the end of its strip. */
const ROADSIDE_ODDS: readonly [number, number] = [0.95, 0.3];
const MIN_ROADSIDE_M2 = 250;

const distanceTo = (polygon: Point[], lines: readonly Point[][]) =>
  Math.min(Infinity, ...lines.map(l => Math.min(...polygon.map(p => nearestOnPolyline(p, l).dist))));

/** Land for the row of houses along the main roads just beyond the town, from the blocks picked beside them
 * (`TownPatchPlan.roadside`): a seam apart from the town's own land, which becomes the site's edge. */
export function raiseTownRoadside(doc: VectorCityDocument, blocks: readonly VectorPolygon[]): VectorCityDocument {
  const site = doc.site;
  if (!site || !blocks.length) return doc;
  const roads = Object.values(doc.paths)
      .filter(p => p.role === "road" && !p.id.startsWith("auto-street:"))
      .flatMap(p =>
        wallBerm(
          samplePath(p).map(s => s.point),
          ROADSIDE_HALF_METERS,
          false
        )
      ),
    edge = site.edge ?? site.domain;
  try {
    const land = regionBoolean(
        regionBoolean([...blocks], roads, "intersection"),
        [
          ...allVectorWater(doc),
          ...featureReservations(doc),
          ...Object.values(doc.regions).map(r => ({ outer: r.outer, holes: r.holes })),
          ...edge.flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)])
        ],
        "difference"
      ).filter(r => regionArea(r) > MIN_ROADSIDE_M2),
      domain = land.length ? regionBoolean(site.domain, land, "union") : [];
    if (!domain.length || !domain.every(p => [p.outer, ...p.holes].every(r => simpleContour(r, true)))) return doc;
    return { ...doc, site: { ...site, domain, edge } };
  } catch {
    // The row is an addition: a town whose land the clipping kernel cannot join keeps its own.
    return doc;
  }
}

export function townOutskirts(
  doc: VectorCityDocument,
  districts: readonly { id: string; outline: Point[] }[]
): TownOutskirts {
  const site = doc.site!,
    edge = site.edge ?? site.domain,
    owned = new Set(doc.urban?.ownedPaths ?? []),
    roads = Object.values(doc.paths).filter(p => p.role === "road" && !owned.has(p.id)),
    lines = roads.map(p => samplePath(p).map(s => s.point)),
    main = roads.filter(p => !p.id.startsWith("auto-street:")).map(p => samplePath(p).map(s => s.point)),
    ground = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...Object.values(doc.regions).map(r => ({ outer: r.outer, holes: r.holes }))
    ],
    inGround = indexedContains(ground),
    groundLines = ground.flatMap(g => [g.outer, ...g.holes].map(r => [...r, r[0]])),
    faces = (p: Point) =>
      !inGround(p) &&
      groundLines.every(l => nearestOnPolyline(p, l).dist > WATER_SIDE_METERS) &&
      lines.every(l => nearestOnPolyline(p, l).dist > ROAD_SIDE_METERS);
  const country: Point[] = edge.flatMap(({ outer }) =>
    outer.flatMap((a, i) => {
      const b = outer[(i + 1) % outer.length],
        n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / EDGE_STEP_METERS));
      return Array.from(
        { length: n },
        (_, k): Point => [a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, a[1] + ((b[1] - a[1]) * (k + 0.5)) / n]
      ).filter(faces);
    })
  );
  const onEdge = new Set(
      districts
        .filter(d => {
          const closed = [...d.outline, d.outline[0]];
          return (
            country.filter(p => nearestOnPolyline(p, closed).dist < TOUCH_METERS).length * EDGE_STEP_METERS >=
            LEAST_OPEN_METERS
          );
        })
        .map(d => d.id)
    ),
    inTown = indexedContains(edge),
    beyond = new Set(districts.filter(d => !inTown(polygonCentroid(d.outline))).map(d => d.id)),
    edgeLines = edge.map(r => [...r.outer, r.outer[0]]),
    fromTown = (p: Point) => Math.min(...edgeLines.map(l => nearestOnPolyline(p, l).dist)),
    reach = Math.max(1, ...districts.filter(d => beyond.has(d.id)).flatMap(d => d.outline.map(fromTown))),
    nearCountry = (p: Point) => country.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < BACK_METERS),
    depths = new WeakMap<Point[], number>();
  const depth = (districtId: string, polygon: Point[]) => {
      if (!onEdge.has(districtId)) return undefined;
      let d = depths.get(polygon);
      if (d === undefined) {
        d = distanceTo(polygon, lines);
        depths.set(polygon, d);
      }
      return d;
    },
    outward = (polygon: Point[]) => Math.min(1, fromTown(polygonCentroid(polygon)) / reach),
    chance = (polygon: Point[]) => growthRandom(`${doc.recipe.seed}:outskirts:${JSON.stringify(polygon[0])}`);
  return {
    depth,
    outward,
    keeps: (districtId, polygon, inside) => {
      if (!inside)
        return (
          distanceTo([polygonCentroid(polygon)], main) <= ROADSIDE_METERS &&
          chance(polygon) < ROADSIDE_ODDS[0] + (ROADSIDE_ODDS[1] - ROADSIDE_ODDS[0]) * outward(polygon)
        );
      const d = depth(districtId, polygon);
      return d === undefined || d + DEPTH_NOISE_METERS * chance(polygon) <= EDGE_DEPTH_METERS;
    },
    // The town within its edge is built first; the houses along the streets of its edge come with it, those farther
    // back after them.
    rank: (districtId, polygon, inside, draw) => {
      if (!inside) return 0.35 + 0.4 * outward(polygon) + 0.2 * draw;
      const d = depth(districtId, polygon);
      return d === undefined ? 0.4 * draw : 0.2 * draw + 0.8 * Math.min(1, d / LAST_DEPTH_METERS);
    },
    back: (districtId, line) =>
      beyond.has(districtId) ||
      (onEdge.has(districtId) &&
        line.slice(1).every((b, i) => {
          const a = line[i];
          return [0.25, 0.75].every(t => nearCountry([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
        })),
    facesCountry: nearCountry,
    inTown,
    open: districtId => onEdge.has(districtId) || beyond.has(districtId)
  };
}

/** The districts without the streets that run along the open country behind the houses of the town's edge. */
export function withoutBackStreets(
  districts: VectorPerimeterPlan["districts"],
  outskirts: TownOutskirts
): VectorPerimeterPlan["districts"] {
  return districts.map(d => {
    if (!outskirts.open(d.id)) return d;
    const index = new Map(
      d.streets.flatMap((s, i) => (outskirts.back(d.id, s.points) ? [] : [i])).map((from, to) => [from, to])
    );
    if (index.size === d.streets.length) return d;
    return {
      ...d,
      streets: d.streets.filter((_, i) => index.has(i)),
      mouths: d.mouths.flatMap(m => (index.has(m.street) ? [{ ...m, street: index.get(m.street)! }] : [])),
      cells: d.cells.map(c => ({
        ...c,
        attachments: c.attachments.flatMap(a => (index.has(a.street) ? [{ ...a, street: index.get(a.street)! }] : []))
      }))
    };
  });
}

/** Pieces of vacated ground smaller than this stay the town's. */
const MIN_VACANT_M2 = 150;
const MIN_PARCEL_M2 = 30;
/** A verge kept beside the streets that stay, and the yard behind the farthest house of a parcel. */
const VERGE_METERS = 3;
const YARD_METERS = 7;

/**
 * The land at the town's edge once its houses stand: each parcel of an edge block reaches back from its streets as far
 * as its houses and their yards, one without a building goes, and what they leave is given back to the fields.
 */
export function townEdgeLand(
  doc: VectorCityDocument,
  districts: readonly { id: string; outline: Point[]; cells: readonly { id: string }[] }[],
  outskirts: TownOutskirts,
  parcels: readonly VectorBlock[],
  /** A street block kept as it is (a park). */
  keepsCell: (cellId: string) => boolean
): { parcels: VectorBlock[]; vacant: VectorPolygon[] } {
  const fabric = doc.fabric,
    site = doc.site!;
  if (!fabric) return { parcels: [...parcels], vacant: [] };
  const open = new Set(districts.filter(d => outskirts.open(d.id)).flatMap(d => d.cells.map(c => c.id))),
    lines = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => samplePath(p).map(s => s.point)),
    buildings = [
      ...Object.values(fabric.cells)
        .filter(c => open.has(c.id))
        .flatMap(c =>
          c.houses.offsets.map((from, i) =>
            unpackPoints(c.houses.coords, c.origin, from, c.houses.offsets[i + 1] ?? c.houses.coords.length / 2)
          )
        ),
      ...Object.values(doc.placements).flatMap(p => (p.building?.reserved ?? [p.site]).map(r => r.outer))
    ],
    kept = parcels.flatMap((b): VectorBlock[] => {
      const cell = streetBlockOf(b.id);
      if (!open.has(cell) || keepsCell(cell)) return [b];
      const own = buildings.filter(h => pointInPolygon(polygonCentroid(h), b.outer));
      if (!own.length) return [];
      const reach = Math.max(...own.flatMap(h => h.map(p => distanceTo([p], lines)))) + YARD_METERS,
        near = lines.flatMap(l =>
          l.slice(1).flatMap((q, i) => {
            const segment = [l[i], q],
              touches = [...segment, ...b.outer].some(
                (p, k) =>
                  (k < 2 ? nearestOnPolyline(p, [...b.outer, b.outer[0]]) : nearestOnPolyline(p, segment)).dist < reach
              );
            return touches ? wallBerm(segment, reach, false) : [];
          })
        );
      try {
        const outline = regionBoolean([{ outer: b.outer, holes: b.holes }], near, "intersection")
          .filter(p => !p.holes.length && simpleContour(p.outer, true))
          .sort((x, y) => regionArea(y) - regionArea(x))[0];
        return outline && regionArea(outline) >= MIN_PARCEL_M2
          ? [{ ...b, outer: outline.outer, holes: [], areaMeters2: regionArea(outline) }]
          : [];
      } catch {
        return [b];
      }
    });
  const stays: VectorPolygon[] = [
    ...districts.filter(d => !outskirts.open(d.id)).map(d => ({ outer: d.outline, holes: [] })),
    ...kept.filter(b => open.has(streetBlockOf(b.id))).map(b => ({ outer: b.outer, holes: b.holes })),
    ...buildings.map(outer => ({ outer, holes: [] })),
    ...lines.flatMap(l => wallBerm(l, 2 + VERGE_METERS, false))
  ];
  for (const d of Object.values(fabric.districts))
    if (outskirts.open(d.id))
      d.streets.widths.forEach((width, i) => {
        stays.push(...wallBerm(unpackLine(d.streets, i, d.origin), width / 2 + VERGE_METERS / 2, false));
      });
  for (const c of Object.values(fabric.cells))
    if (open.has(c.id))
      c.lanes.widths.forEach((width, i) => {
        stays.push(...wallBerm(unpackLine(c.lanes, i, c.origin), width / 2 + VERGE_METERS / 2, false));
      });
  try {
    const vacant = regionBoolean(site.domain, stays, "difference")
      .flatMap(unpinched)
      .filter(
        r =>
          regionArea(r) >= MIN_VACANT_M2 &&
          [r.outer, ...r.holes].every(ring => simpleContour(ring, true)) &&
          (r.outer.some(outskirts.facesCountry) || !outskirts.inTown(polygonCentroid(r.outer)))
      );
    if (!vacant.length) return { parcels: [...parcels], vacant };
    // A parcel keeps all of its ground the fields did not take.
    return {
      parcels: parcels.flatMap((b): VectorBlock[] => {
        if (!open.has(streetBlockOf(b.id)) || !regionsOverlap([b], vacant, 1e-3)) return [b];
        const outline = regionBoolean([{ outer: b.outer, holes: b.holes }], vacant, "difference")
          .filter(p => !p.holes.length && simpleContour(p.outer, true))
          .sort((x, y) => regionArea(y) - regionArea(x))[0];
        return outline && regionArea(outline) >= MIN_PARCEL_M2
          ? [{ ...b, outer: outline.outer, holes: [], areaMeters2: regionArea(outline) }]
          : [];
      }),
      vacant
    };
  } catch {
    // The clipping kernel can fail on many small sites at once: the edge then keeps its ground as yards.
    return { parcels: [...parcels], vacant: [] };
  }
}
