import RBush from "rbush";
import { type DomesticWaterSite, layoutDomesticWater } from "@/city-editor/generators/domesticWater";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { fabricLinesNear } from "@/city-editor/generators/vector/fabric/lines";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorWaterPoint } from "@/city-editor/types/vector/urban";
import { CIVIC_PLAZA_ID } from "./market";
import { streetBlockOf } from "./wards";

/** The mesh editor's blocks that hold wells: these wards, and the blocks with none. */
const WELL_WARDS = new Set(["market", "merchant", "craftsmen", "patriciate"]);

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const boxOf = (points: Point[], pad = 0): Box => ({
  minX: Math.min(...points.map(p => p[0])) - pad,
  minY: Math.min(...points.map(p => p[1])) - pad,
  maxX: Math.max(...points.map(p => p[0])) + pad,
  maxY: Math.max(...points.map(p => p[1])) + pad
});

/** True when the polygon comes within `reach` of the line, or the line runs through it. */
function nearLine(polygon: Point[], line: Point[], reach: number): boolean {
  for (let i = 1; i < line.length; i++) {
    if (pointInPolygon(line[i], polygon) || pointInPolygon(line[i - 1], polygon)) return true;
    for (const p of polygon) if (pointSegmentDistance(p, line[i - 1], line[i]) < reach) return true;
  }
  return false;
}

/** The burgage plots a house stands on: private yards behind their walls, which no community well may take. */
function builtYards(doc: VectorCityDocument): VectorPolygon[] {
  const yards: VectorPolygon[] = [];
  for (const cell of Object.values(doc.fabric?.cells ?? {})) {
    const plots = cell.plots;
    if (!plots || plots.venelles?.widths.length) continue;
    const detached = new Set(cell.detached),
      houses: Point[] = [];
    for (let i = 0; i < cellHouseCount(cell); i++)
      if (!detached.has(i)) houses.push(polygonCentroid(cellHouseRing(cell, i)));
    if (!houses.length) continue;
    plots.offsets.forEach((start, i) => {
      const ring = unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2);
      if (houses.some(h => pointInPolygon(h, ring))) yards.push({ outer: ring, holes: [] });
    });
  }
  return yards;
}

/**
 * The town's water points by the mesh editor's rules (P7d, `placeDomesticWater` through the cell-free
 * `layoutDomesticWater`): a public basin on the civic plaza, a community well (every fourth a rainwater cistern) per
 * 80 buildings at least 55 m apart on vacant ground of the market, merchant, craftsman, patrician and unassigned
 * street blocks with a walk of at most 12 m to a street, and a service pond on the outskirts of a town of 80
 * buildings or more. They stand after the houses: no water point takes a dwelling, a street, a lane or a built
 * burgage plot's yard, nor reaches its street across one. A Japanese town has wells alone
 * (docs/city-editor/domestic-water.md).
 */
export function layoutVectorWells(
  doc: VectorCityDocument,
  districts: readonly { id: string; inside: boolean; ward?: string }[]
): VectorWaterPoint[] {
  const fabric = doc.fabric;
  if (!fabric || !Object.keys(fabric.cells).length) return [];
  const half = doc.frame.extentMeters / 2,
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ points: samplePath(p).map(s => s.point), widthMeters: p.width.leftMeters + p.width.rightMeters })),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => ({ points: samplePath(p).map(s => s.point), widthMeters: p.width.leftMeters + p.width.rightMeters })),
    plaza = doc.environment?.features[CIVIC_PLAZA_ID],
    water = allVectorWater(doc),
    solids = new RBush<Box & { polygon: VectorPolygon }>(),
    claimed: Point[][] = [];
  // Each water outline's edges, indexed: a gentle river's outline has many hundreds of them.
  const shores = water.map(w => {
    const edges = new RBush<Box & { a: Point; b: Point }>();
    edges.load(
      w.outer.map((a, i) => {
        const b = w.outer[(i + 1) % w.outer.length];
        return {
          a,
          b,
          minX: Math.min(a[0], b[0]),
          minY: Math.min(a[1], b[1]),
          maxX: Math.max(a[0], b[0]),
          maxY: Math.max(a[1], b[1])
        };
      })
    );
    return { w, bounds: boxOf(w.outer), edges };
  });
  const houses = vectorOccupiedSites(doc, "reserved");
  solids.load(
    [...featureReservations(doc).filter(r => r !== plaza?.boundary), ...houses, ...builtYards(doc)].map(polygon => ({
      ...boxOf(polygon.outer),
      polygon
    }))
  );
  const overlaps = (polygon: Point[], pad = 0) => {
    const candidates = solids.search(boxOf(polygon, pad)).map(s => s.polygon);
    return candidates.length > 0 && regionsOverlap([{ outer: polygon, holes: [] }], candidates, 1e-3);
  };
  // Each road's and wall's pieces, indexed: `nearLine` holds for a line when it holds for one of its pieces, and a
  // piece outside the polygon's box padded by its reach can neither end inside it nor come within that reach.
  const indexed = (list: { points: Point[]; widthMeters: number }[]) => {
      const tree = new RBush<Box & { a: Point; b: Point; half: number }>();
      tree.load(
        list.flatMap(l =>
          l.points.slice(1).map((b, i) => ({ ...boxOf([l.points[i], b]), a: l.points[i], b, half: l.widthMeters / 2 }))
        )
      );
      return { tree, half: Math.max(0, ...list.map(l => l.widthMeters / 2)) };
    },
    roadPieces = indexed(roads),
    wallPieces = indexed(walls);
  const lines = (pieces: ReturnType<typeof indexed>, polygon: Point[], clearance: number) =>
    pieces.tree
      .search(boxOf(polygon, pieces.half + clearance))
      .some(e => nearLine(polygon, [e.a, e.b], e.half + clearance));
  const lanes = (polygon: Point[]) =>
    fabricLinesNear(fabric, boxOf(polygon), 8).some(l => nearLine(polygon, l.points, l.widthMeters / 2));
  const site: DomesticWaterSite = {
    inFrame: polygon => polygon.every(p => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half),
    hitsWater: (polygon, clearance = 0) => {
      const box = boxOf(polygon, clearance);
      return shores.some(
        ({ w, bounds, edges }) =>
          // Nothing of a water outline outside the padded box can be inside the polygon or within the clearance.
          bounds.minX <= box.maxX &&
          bounds.maxX >= box.minX &&
          bounds.minY <= box.maxY &&
          bounds.maxY >= box.minY &&
          (edges
            .search(box)
            .some(e => e.a[0] >= box.minX && e.a[0] <= box.maxX && e.a[1] >= box.minY && e.a[1] <= box.maxY) ||
            polygon.some(p => pointInPolygon(p, w.outer)) ||
            edges.search(box).some(e => polygon.some(p => pointSegmentDistance(p, e.a, e.b) < clearance)))
      );
    },
    hitsRoutes: (polygon, clearance, kinds) =>
      (!kinds || kinds.includes("road")) && lines(roadPieces, polygon, clearance)
        ? true
        : (!kinds || kinds.includes("wall")) && lines(wallPieces, polygon, clearance),
    hitsBlocked: polygon =>
      overlaps(polygon) ||
      claimed.some(
        c => regionBoolean([{ outer: polygon, holes: [] }], [{ outer: c, holes: [] }], "intersection").length > 0
      ),
    buildingsIn: (polygon, clearance = 0) => (overlaps(polygon, clearance) ? [true] : []),
    hitsLanes: lanes,
    farmsIn: () => [],
    claim: polygon => claimed.push(polygon),
    hitsMoat: () => false,
    hitsFixedRoads: () => false
  };
  const wardOf = new Map<string, { ward?: string; inside: boolean }>();
  for (const d of districts) {
    const key = streetBlockOf(d.id);
    if (!wardOf.has(key) || d.ward) wardOf.set(key, { ward: d.ward, inside: d.inside });
  }
  const blocks = Object.values(fabric.cells)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .flatMap(cell => {
      const w = wardOf.get(cell.id);
      if (w?.ward && !WELL_WARDS.has(w.ward)) return [];
      return [{ polygon: unpackPoints(cell.ring, cell.origin), farm: false, outskirts: !(w?.inside ?? cell.inside) }];
    });
  const streets = fabricLinesNear(fabric, { minX: -half, minY: -half, maxX: half, maxY: half }, half);
  const land = {
    blocks,
    // A market cross stands in the middle of a Christian square in place of the public basin (B6b); a village green
    // with only the stocks keeps its basin there.
    plazas:
      plaza && !doc.placements["civic:plaza-furniture"]?.modelId.startsWith("market-cross-")
        ? [{ center: polygonCentroid(plaza.boundary.outer), sizeMeters: Math.sqrt(regionArea(plaza.boundary)) }]
        : [],
    springs: vectorSprings(doc)
  };
  return layoutDomesticWater(site, [...roads, ...streets], houses.length, land, {
    wellsOnly: plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan"
  });
}

/**
 * Where a river rises inside the map (P9g-4): the end of its course that lies on land well inside the frame, as the
 * mesh editor's river source of kind `spring`. A well this near it is a spring basin. A river that enters from the
 * frame's edge, or from other water, rises elsewhere.
 */
export function vectorSprings(doc: VectorCityDocument): Point[] {
  const half = doc.frame.extentMeters / 2,
    water = allVectorWater(doc);
  return Object.values(doc.paths)
    .filter(p => p.role === "river" && !p.id.includes("moat"))
    .flatMap(p => {
      const line = samplePath(p).map(s => s.point);
      if (line.length < 2) return [];
      return (
        [
          [line[0], line[1]],
          [line.at(-1)!, line.at(-2)!]
        ] as [Point, Point][]
      ).flatMap(([end, next]) => {
        const l = Math.hypot(end[0] - next[0], end[1] - next[1]) || 1,
          // Beyond the end: dry ground where it rises, water where it runs into the sea or another river.
          beyond: Point = [
            end[0] + ((end[0] - next[0]) / l) * SPRING_BEYOND_METERS,
            end[1] + ((end[1] - next[1]) / l) * SPRING_BEYOND_METERS
          ];
        return Math.max(Math.abs(end[0]), Math.abs(end[1])) < half - SPRING_FRAME_MARGIN_METERS &&
          !water.some(w => containsRegion([w], beyond))
          ? [end]
          : [];
      });
    });
}

/** A river end this near the frame's edge comes from beyond the map. */
const SPRING_FRAME_MARGIN_METERS = 20;
/** How far past a river's end the ground is looked at. */
const SPRING_BEYOND_METERS = 10;
