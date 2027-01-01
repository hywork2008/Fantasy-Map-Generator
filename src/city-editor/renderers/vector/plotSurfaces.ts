import { nearestOnPolyline, pointInPolygon, polygonCentroid, segmentSegmentHit } from "@/city-editor/generators/geom";
import { cellHouseCount, cellHouseRing, unpackLine, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import {
  COMPOUND_WALL_METERS,
  HOMESTEAD_DITCH_METERS,
  HOMESTEAD_ENTRANCE_METERS
} from "@/city-editor/generators/vector/generation/homestead";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { growthRandom } from "@/utils/urbanMorphology";
import type { VectorRenderSurface } from "./renderDataTypes";

/** A castle town's plot at least this wide is a compound; its gate and its wall's height are hypotheses. */
export const COMPOUND_LEAST_METERS = 12;
export const COMPOUND_GATE_METERS = 3.5;
const COMPOUND_WALL_HEIGHT_METERS = 1.4;
/** A plot wall this close to a facility's site belongs to the facility's own enclosure, and is left out. */
const FACILITY_WALL_GAP_METERS = 0.3;

/** The ground behind the houses of a burgage street block. */
export const YARD_COLOR = "#b5b27f";
/** Yard ground and boundary walls of a burgage street block are this tall; walls this wide. */
const PLOT_WALL_METERS = { height: 1.1, width: 0.25 };

/**
 * A burgage street block's plots as surfaces (plan §5.4, B4): the yards as one ground (every plot, the vacant ones as
 * gardens; the houses stand on it), the walls between plots and along their backs (never across the fronts, which
 * the houses close), and a binaire block's venelles. Binaire plots are the houses themselves: they have no yard.
 */
export function burgagePlotSurfaces(
  cell: VectorFabricCell,
  warnings: string[] = [],
  /** Facility sites: a facility's model brings its own yard and walls, so no plot wall runs through or along it. */
  facilitySites: Point[][] = [],
  /** What bounds the plots: walls, the ditches of Japanese homesteads, hedges, or the earth walls of a
   * castle town's compounds, whose small plots have none. `none`: the caller lays them. */
  enclosure: "wall" | "ditch" | "hedge" | "earthwork" | "none" = "wall"
): VectorRenderSurface[] {
  const plots = cell.plots;
  if (!plots) return [];
  const out: VectorRenderSurface[] = [];
  const venelles = plots.venelles;
  if (venelles?.widths.length) {
    let strips = venelles.widths.flatMap((w, i) => strip(unpackLine(venelles, i, cell.origin), w));
    try {
      strips = regionBoolean(strips, [], "union", false);
    } catch {
      warnings.push(`burgage-venelles:${cell.id}`);
    }
    out.push({
      id: `${cell.id}~venelles`,
      kind: "feature",
      featureKind: "burgage",
      pieceRole: "venelle",
      polygons: strips,
      color: "#6f6658",
      heightMeters: 0,
      elevationMeters: 0.03
    });
    return out;
  }
  // Only plots a house was built on are yards (a vacant plot, a park's lawn, outskirts the town did not need, are no
  // one's): no ground, walls or trees of their own.
  const all = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    built = builtPlots(cell, all),
    rings = all.filter((_, i) => built[i]);
  if (!rings.length) return out;
  const parts = rings.map(outer => ({ outer, holes: [] as Point[][] }));
  let yards: VectorPolygon[];
  try {
    yards = regionBoolean(parts, [], "union", false);
  } catch {
    warnings.push(`burgage-yards:${cell.id}`);
    yards = parts;
  }
  out.push({
    id: `${cell.id}~yards`,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: "yard",
    polygons: yards,
    color: YARD_COLOR,
    heightMeters: 0,
    elevationMeters: 0.02
  });
  if (enclosure === "none") return out;
  // Each edge once: the sides plots share, their backs, and the corners' sides; never a plot's front.
  const fronts = all
    .map((_, i) => unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2))
    .filter((_, i) => built[i]);
  if (enclosure === "earthwork") {
    try {
      const wide = fronts.flatMap(([a, b], i) =>
          Math.hypot(b[0] - a[0], b[1] - a[1]) >= COMPOUND_LEAST_METERS ? [i] : []
        ),
        compounds = wide.map(i => rings[i]),
        walls = compounds.length
          ? enclosureBands(
              compounds,
              wide.map(i => fronts[i]),
              compounds.map(outer => ({ outer, holes: [] })),
              facilitySites,
              COMPOUND_WALL_METERS,
              COMPOUND_GATE_METERS
            )
          : [];
      if (walls.length)
        out.push({
          id: `${cell.id}~earthworks`,
          kind: "feature",
          featureKind: "burgage",
          pieceRole: "plot-earthwork",
          polygons: walls,
          color: "#8f9365",
          heightMeters: COMPOUND_WALL_HEIGHT_METERS,
          elevationMeters: 0.02
        });
    } catch {
      warnings.push(`compound-walls:${cell.id}`);
    }
    return out;
  }
  if (enclosure === "ditch") {
    try {
      const ditches = enclosureBands(
        rings,
        fronts,
        yards,
        facilitySites,
        HOMESTEAD_DITCH_METERS,
        HOMESTEAD_ENTRANCE_METERS
      );
      if (ditches.length)
        out.push({
          id: `${cell.id}~ditches`,
          kind: "feature",
          featureKind: "burgage",
          pieceRole: "plot-ditch",
          polygons: ditches,
          color: "#7f8a72",
          heightMeters: 0,
          elevationMeters: 0.03
        });
    } catch {
      warnings.push(`homestead-ditches:${cell.id}`);
    }
    return out;
  }
  const seen = new Set<string>(),
    walls: VectorPolygon[] = [];
  const near = (r: Point[]) => r.some(p => Math.hypot(p[0] - cell.origin[0], p[1] - cell.origin[1]) < 400),
    // Each site with its box grown by the gap: a wall's midpoint outside it is neither in the site nor near its edge.
    sites = facilitySites.filter(near).map(site => {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const [x, y] of site) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      const g = FACILITY_WALL_GAP_METERS;
      return { site, minX: minX - g, minY: minY - g, maxX: maxX + g, maxY: maxY + g };
    });
  rings.forEach((ring, i) => {
    const [fa, fb] = fronts[i];
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length];
      const onFront = [a, b].every(p => nearestOnPolyline(p, [fa, fb]).dist < 0.02);
      const id = edgeKey(a, b),
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (onFront || seen.has(id) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3) return;
      if (
        sites.some(
          ({ site, minX, minY, maxX, maxY }) =>
            mid[0] >= minX &&
            mid[0] <= maxX &&
            mid[1] >= minY &&
            mid[1] <= maxY &&
            (pointInPolygon(mid, site) ||
              site.some(
                (p, j) => nearestOnPolyline(mid, [p, site[(j + 1) % site.length]]).dist < FACILITY_WALL_GAP_METERS
              ))
        )
      )
        return;
      seen.add(id);
      // In whole centimetres, like the plots: walls meeting at a corner then share their points exactly.
      walls.push(
        ...strip([a, b], PLOT_WALL_METERS.width).map(w => ({
          outer: w.outer.map((p): Point => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
          holes: []
        }))
      );
    });
  });
  if (!walls.length) return out;
  let merged: VectorPolygon[];
  try {
    merged = regionBoolean(walls, [], "union", false);
    // A wall running into a facility's site stops at its edge: the facility's model brings its own enclosure.
    const all = rings.flat(),
      x0 = Math.min(...all.map(p => p[0])),
      y0 = Math.min(...all.map(p => p[1])),
      x1 = Math.max(...all.map(p => p[0])),
      y1 = Math.max(...all.map(p => p[1])),
      crossed = sites
        .map(s => s.site)
        .filter(
          site =>
            site.some(p => p[0] >= x0) &&
            site.some(p => p[0] <= x1) &&
            site.some(p => p[1] >= y0) &&
            site.some(p => p[1] <= y1)
        );
    if (crossed.length)
      merged = regionBoolean(
        merged,
        crossed.map(outer => ({ outer, holes: [] })),
        "difference",
        false
      );
  } catch {
    // Unjoined, every wall would be its own mesh in 3D; the block keeps its yards without them.
    warnings.push(`burgage-walls:${cell.id}`);
    return out;
  }
  out.push({
    id: `${cell.id}~walls`,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: enclosure === "hedge" ? "plot-hedge" : "plot-wall",
    polygons: merged,
    color: enclosure === "hedge" ? "#6f8450" : "#8f7d63",
    heightMeters: PLOT_WALL_METERS.height,
    elevationMeters: 0.02
  });
  return out;
}

/** The same for an edge drawn either way. */
const edgeKey = (a: Point, b: Point) => {
  const p = `${Math.round(a[0] * 10)},${Math.round(a[1] * 10)}`,
    q = `${Math.round(b[0] * 10)},${Math.round(b[1] * 10)}`;
  return p < q ? `${p}|${q}` : `${q}|${p}`;
};

/**
 * The ditches round ditched homesteads (docs/plan/ce-meshless-japanese-plot-patterns.md §5.1), or the earth walls round
 * compounds: neighbours share one
 * between them, and any other lies within its own homestead, so none reaches a road or lane. Each homestead has a
 * crossing in the middle of its front.
 */
function enclosureBands(
  rings: readonly Point[][],
  fronts: readonly Point[][],
  yards: VectorPolygon[],
  facilitySites: readonly Point[][],
  widthMeters: number,
  entranceMeters: number
): VectorPolygon[] {
  const edges = new Map<string, { edge: Point[]; plots: number }>();
  for (const ring of rings)
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length],
        id = edgeKey(a, b),
        known = edges.get(id);
      if (known) known.plots++;
      else edges.set(id, { edge: [a, b], plots: 1 });
    });
  const cut = [...edges.values()].flatMap(({ edge, plots }) => strip(edge, widthMeters * (plots > 1 ? 1 : 2))),
    crossings = fronts.flatMap(([a, b]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        half = entranceMeters / 2 / length,
        along = (k: number): Point => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      return strip([along(0.5 - half), along(0.5 + half)], widthMeters * 2 + 0.2);
    }),
    sites = facilitySites.map(outer => ({ outer, holes: [] }));
  return regionBoolean(
    regionBoolean(regionBoolean(cut, [], "union"), yards, "intersection"),
    [...crossings, ...sites],
    "difference",
    false
  );
}

/** Which of a street block's plots a house stands on (its front house or a rear one). */
export function builtPlots(cell: VectorFabricCell, rings: Point[][]): boolean[] {
  const detached = new Set(cell.detached),
    houses: Point[] = [];
  for (let i = 0; i < cellHouseCount(cell); i++)
    if (!detached.has(i)) houses.push(polygonCentroid(cellHouseRing(cell, i)));
  return rings.map(ring => houses.some(h => pointInPolygon(h, ring)));
}

/**
 * The door of a house on a burgage plot, from the plot itself (docs/plan/ce-burgage-plot-fabric.md §8.8): on the
 * house's side nearest the plot's front, opening towards the front: a front house onto its street, a house behind it
 * onto its court. Taken from the plot, not the saved entrance, so a city saved before the entrances followed the plots
 * (v64/v65) shows its doors right too. Undefined for a house on no plot.
 */
export function plotDoorOf(cell: VectorFabricCell): (ring: Point[]) => [Point, Point] | undefined {
  const plots = cell.plots;
  if (!plots || plots.venelles?.widths.length) return () => undefined;
  const rings = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    fronts = rings.map((_, i) => unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2));
  return ring => {
    const centre = polygonCentroid(ring),
      k = rings.findIndex(r => pointInPolygon(centre, r));
    if (k < 0) return undefined;
    const [a, b] = fronts[k],
      mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      length = Math.hypot(mid[0] - centre[0], mid[1] - centre[1]);
    if (length < 1e-6) return undefined;
    let door = ring[0],
      gap = Infinity;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length],
        m: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
        d = nearestOnPolyline(m, [a, b]).dist;
      if (d < gap) {
        gap = d;
        door = m;
      }
    });
    const out: Point = [(mid[0] - centre[0]) / length, (mid[1] - centre[1]) / length];
    return [door, [door[0] + out[0] * 3, door[1] + out[1] * 3]];
  };
}

/** A long house this near its plot's front opens onto it, metres. */
const TENEMENT_FRONT_METERS = 1;

/**
 * The homes' side of a long house (docs/plan/ce-meshless-japanese-town-composition.md): the long side on the alley its
 * plot fronts, else the one with more ground before it, where the passage runs. Its middle, and a point out from it.
 */
export function tenementDoorOf(cell: VectorFabricCell): (ring: Point[]) => [Point, Point] | undefined {
  const plots = cell.plots;
  if (!plots) return () => undefined;
  const rings = plots.offsets.map((start, i) =>
    unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
  );
  return ring => {
    const centre = polygonCentroid(ring),
      k = rings.findIndex(r => pointInPolygon(centre, r));
    if (k < 0) return undefined;
    const front = unpackPoints(plots.fronts, cell.origin, k * 2, k * 2 + 2),
      bounds = rings[k],
      sides = ring
        .map((a, i) => {
          const b = ring[(i + 1) % ring.length],
            length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
            middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            normal: Point = [(b[1] - a[1]) / length, (a[0] - b[0]) / length],
            out = (middle[0] - centre[0]) * normal[0] + (middle[1] - centre[1]) * normal[1] < 0 ? -1 : 1,
            far: Point = [middle[0] + normal[0] * out * 50, middle[1] + normal[1] * out * 50],
            clear = Math.min(
              1,
              ...bounds.map((p, n) => segmentSegmentHit(middle, far, p, bounds[(n + 1) % bounds.length])?.t ?? 1)
            );
          return {
            length,
            middle,
            out: [middle[0] + normal[0] * out * 3, middle[1] + normal[1] * out * 3] as Point,
            room: nearestOnPolyline(middle, front).dist <= TENEMENT_FRONT_METERS ? Infinity : clear
          };
        })
        .sort((a, b) => b.length - a.length)
        .slice(0, 2)
        .sort((a, b) => b.room - a.room);
    return sides[0] && [sides[0].middle, sides[0].out];
  };
}

/** Fruit trees of burgage yards (plan §5.4, B5): an apple or a pear in the back half of a deep plot, two in a vacant
 * one. Placed from the plot's own geometry, so a redraw puts them back where they were. */
export function burgageYardTrees(cell: VectorFabricCell, blocked: Point[][]): VectorLandscapeTree[] {
  const plots = cell.plots;
  if (!plots || plots.venelles?.widths.length) return [];
  const trees: VectorLandscapeTree[] = [];
  const near = blocked.filter(r => r.some(p => Math.hypot(p[0] - cell.origin[0], p[1] - cell.origin[1]) < 400));
  const rings = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    built = builtPlots(cell, rings);
  plots.offsets.forEach((_, i) => {
    // Only a yard keeps fruit trees.
    if (!built[i]) return;
    const ring = rings[i],
      [a, b] = unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2),
      frontage = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (frontage < 3) return;
    const u: Point = [(b[0] - a[0]) / frontage, (b[1] - a[1]) / frontage],
      c = ring.reduce((n, p) => [n[0] + p[0] / ring.length, n[1] + p[1] / ring.length] as Point, [0, 0] as Point);
    let v: Point = [-u[1], u[0]];
    if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
    const depth = Math.max(...ring.map(p => (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]));
    if (depth < YARD_TREE_MIN_DEPTH) return;
    const hash = growthRandom(`${cell.id}:yard-tree:${i}`),
      vacant = !near.some(r => pointInPolygon(c, r) || r.some(p => pointInPolygon(p, ring)));
    const at = vacant ? [0.55, 0.85] : hash < 0.6 ? [0.8] : [];
    at.forEach((share, k) => {
      const side = (k % 2 ? -1 : 1) * (hash - 0.5) * frontage * 0.4,
        radius = 2 + hash * 1,
        point: Point = [
          a[0] + u[0] * (frontage / 2 + side) + v[0] * depth * share,
          a[1] + u[1] * (frontage / 2 + side) + v[1] * depth * share
        ];
      // Clear of the plot's own sides and of every building.
      if (!pointInPolygon(point, ring)) return;
      if (ring.some((p, j) => nearestOnPolyline(point, [p, ring[(j + 1) % ring.length]]).dist < radius * 0.7)) return;
      if (
        near.some(r => pointInPolygon(point, r) || r.some(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < radius))
      )
        return;
      trees.push({
        id: `${cell.id}~tree${i}.${k}`,
        ownerId: cell.id,
        point,
        radiusMeters: radius,
        heightMeters: 4.5 + hash * 2.5,
        angleRadians: hash * Math.PI * 2,
        species: (hash + k * 0.37) % 1 < 0.6 ? "domestic_apple" : "european_pear"
      });
    });
  });
  return trees;
}

/** Plots shallower than this keep no tree behind their house. */
const YARD_TREE_MIN_DEPTH = 20;

/** The 2D crowns of trees; 3D draws their species models instead. */
export function treeCrowns(id: string, trees: VectorLandscapeTree[]): VectorRenderSurface {
  return {
    id,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: "landscape-tree",
    polygons: trees.map(t => ({
      outer: Array.from(
        { length: 10 },
        (_, k): Point => [
          t.point[0] + Math.cos((k / 10) * Math.PI * 2) * t.radiusMeters,
          t.point[1] + Math.sin((k / 10) * Math.PI * 2) * t.radiusMeters
        ]
      ),
      holes: []
    })),
    color: "#6f9455",
    heightMeters: 0,
    elevationMeters: 0.06
  };
}

/** A line as quadrilaterals `width` wide, one per segment. */
export function strip(points: Point[], width: number): VectorPolygon[] {
  return points.slice(1).flatMap((b, i) => {
    const a = points[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) return [];
    const n: Point = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)];
    return [
      {
        outer: [
          [a[0] + n[0], a[1] + n[1]],
          [b[0] + n[0], b[1] + n[1]],
          [b[0] - n[0], b[1] - n[1]],
          [a[0] - n[0], a[1] - n[1]]
        ] as Point[],
        holes: []
      }
    ];
  });
}
