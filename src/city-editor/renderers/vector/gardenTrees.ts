import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { makeRng } from "@/city-editor/generators/prng";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { builtPlots } from "./plotSurfaces";
import { type TownFlora, townTree } from "./townFlora";

/** Shares of the gardens: beds without a tree, then a tree or a few; the rest are small orchards. Hypotheses. */
const BARE_SHARE = 0.42;
const SCATTERED_SHARE = 0.88;
/** The gardens with trees grow to this many times the usual number at most. */
const MOST_PLANTED = 1.6;
/** Ground each tree of a scattered garden and of an orchard takes, and the most trees of one garden. */
const SCATTERED_GROUND_M2 = 230;
const ORCHARD_GROUND_M2 = 60;
const MOST_TREES = 12;
/** A yard with less open ground than this has no room for a tree. */
const LEAST_GROUND_M2 = 32;
const TRIES = 14;
/** How far a trunk keeps from the street and the ways in, from a house, and how far a crown may reach over the plot's edge. */
const WAY_METERS = 3;
const HOUSE_METERS = 2;
const OVERHANG_METERS = 1.1;
/** The eaves of the Japanese models reach this much farther out than a European roof. */
const DEEP_EAVES_METERS = 1.2;
const LEAST_RADIUS_METERS = 1.3;
/** How far a trunk on a shop's plot keeps from its edge. */
const SHOP_EDGE_METERS = 1.2;

/**
 * The trees in the yards of a street block's plots (docs/plan/ce-meshless-town-trees.md §4.1). Each plot is a garden of
 * its own: how many trees it has, if any, of what kinds and where they stand follow from the plot's own draws, so a
 * redraw puts them back where they were.
 */
export function gardenTrees(
  cell: VectorFabricCell,
  blocked: readonly Point[][],
  flora: TownFlora,
  {
    edgeMeters,
    skip,
    deepEaves = false
  }: {
    /** How far a trunk keeps from the edge of a plot of this frontage. */
    edgeMeters: (frontageMeters: number) => number;
    /** Plots whose gardens are laid out elsewhere. */
    skip: (front: readonly Point[]) => boolean;
    /** Whether the houses' roofs are the Japanese models'. */
    deepEaves?: boolean;
  }
): VectorLandscapeTree[] {
  const plots = cell.plots;
  if (!plots || plots.venelles?.widths.length) return [];
  const near = blocked.filter(r => r.some(p => Math.hypot(p[0] - cell.origin[0], p[1] - cell.origin[1]) < 400)),
    rings = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    built = builtPlots(cell, rings);
  return rings.flatMap((ring, i) => {
    // Only a yard is a garden: the open ground between them is planted by `openGroundTrees`.
    if (!built[i]) return [];
    const front = unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2);
    if (skip(front)) return [];
    return gardenOf(ring, near, flora, {
      id: `${cell.id}~tree${i}`,
      ownerId: cell.id,
      seed: `${cell.id}:garden-trees:${i}`,
      edgeMeters: edgeMeters(Math.hypot(front[1][0] - front[0][0], front[1][1] - front[0][1])),
      ways: [front],
      eaves: deepEaves ? DEEP_EAVES_METERS : 0
    });
  });
}

/**
 * The shops and workshops that stand on a plot like the houses round them. The others' yards are working ground, or a
 * precinct laid out with its model.
 */
const hasGarden = (modelId: string): boolean =>
  /^trade-workhome\.|^trade-workshop\.rear-works\.|^ale-brewhouse$/.test(modelId) ||
  GARDENED.has(japaneseFacilityKind(modelId) ?? "");
const GARDENED: ReadonlySet<string> = new Set(["shop", "forge", "brewery", "meeting-hall"]);

/** The trees on the plots of the drawn shops and workshops, laid out as `gardenTrees` lays out the houses'. */
export function shopGardenTrees(
  doc: Pick<VectorCityDocument, "placements">,
  drawn: ReadonlySet<string>,
  flora: TownFlora,
  /** What else stands on their plots. */
  privies: readonly Point[][] = []
): VectorLandscapeTree[] {
  const placements = Object.values(doc.placements).filter(p => p.building?.kind === "facility" && drawn.has(p.id)),
    buildings = [...placements.flatMap(p => p.building!.footprint.map(part => part.outer)), ...privies];
  return placements.flatMap(({ id, modelId, site, building }) =>
    hasGarden(modelId)
      ? gardenOf(site.outer, buildings, flora, {
          id: `${id}~tree`,
          ownerId: id,
          seed: `${id}:garden-trees`,
          edgeMeters: SHOP_EDGE_METERS,
          ways: building!.entrances.map(e => [e.point, ...e.connector]),
          eaves: japaneseFacilityKind(modelId) ? DEEP_EAVES_METERS : 0
        })
      : []
  );
}

/** One garden: bare, with a tree or a few, or an orchard. */
function gardenOf(
  ring: Point[],
  houses: readonly Point[][],
  flora: TownFlora,
  {
    id,
    ownerId,
    seed,
    edgeMeters,
    ways,
    eaves
  }: { id: string; ownerId: string; seed: string; edgeMeters: number; ways: readonly Point[][]; eaves: number }
): VectorLandscapeTree[] {
  const rng = makeRng(seed),
    [style, number] = [rng(), rng()];
  // How many trees the town's settings ask for: first in more or fewer gardens, then more to a garden.
  const many = flora.gardens(ring[0]);
  if (style < 1 - (1 - BARE_SHARE) * Math.min(many, MOST_PLANTED)) return [];
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
    others = houses.filter(
      r => r.some(p => p[0] >= x0) && r.some(p => p[0] <= x1) && r.some(p => p[1] >= y0) && r.some(p => p[1] <= y1)
    ),
    ground =
      Math.abs(polygonArea(ring)) -
      others.reduce((n, r) => n + (pointInPolygon(polygonCentroid(r), ring) ? Math.abs(polygonArea(r)) : 0), 0);
  if (ground < LEAST_GROUND_M2) return [];
  const scattered = style < SCATTERED_SHARE,
    count = Math.min(
      MOST_TREES,
      scattered
        ? 1 + Math.floor((ground / SCATTERED_GROUND_M2) * number * 2)
        : Math.ceil((ground / ORCHARD_GROUND_M2) * (0.5 + number * 0.7))
    ),
    wanted = many > 1 ? Math.min(MOST_TREES, Math.round(count * many)) : count,
    edge = [...ring, ring[0]],
    // The trees of an orchard are much of an age; those of a scattered garden are not.
    age = rng(),
    trees: VectorLandscapeTree[] = [];
  for (let k = 0; k < wanted * TRIES && trees.length < wanted; k++) {
    const point: Point = [x0 + (x1 - x0) * rng(), y0 + (y1 - y0) * rng()],
      [size, kind, turn] = [rng(), rng(), rng()];
    if (!pointInPolygon(point, ring) || ways.some(way => nearestOnPolyline(point, way).dist < WAY_METERS)) continue;
    const inside = nearestOnPolyline(point, edge).dist;
    if (inside < edgeMeters) continue;
    let house = Infinity;
    for (const r of others) {
      house = pointInPolygon(point, r) ? 0 : Math.min(house, nearestOnPolyline(point, [...r, r[0]]).dist);
      if (house < HOUSE_METERS + eaves) break;
    }
    if (house < HOUSE_METERS + eaves) continue;
    const grown = scattered ? size : age * 0.75 + size * 0.25,
      radius = Math.min(1.5 + grown * 1.9, inside + OVERHANG_METERS, house - eaves - 0.2);
    if (
      radius < LEAST_RADIUS_METERS ||
      trees.some(t => Math.hypot(t.point[0] - point[0], t.point[1] - point[1]) < (t.radiusMeters + radius) * 0.85)
    )
      continue;
    const species = flora.garden(point, kind);
    if (species) trees.push(townTree(`${id}.${trees.length}`, ownerId, point, radius, species, turn));
  }
  return trees;
}
