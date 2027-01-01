import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { PARISH_CHURCH_PREFIX } from "@/city-editor/generators/vector/generation/parishChurches";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { type TownFlora, townTree } from "./townFlora";

/** Ground each tree of a churchyard takes. A hypothesis, as is how many of them are the churchyard's own kind. */
const CHURCHYARD_GROUND_M2 = 95;
const OWN_KIND_SHARE = 0.18;
const TRIES = 30;
/** How far a trunk keeps from the yard's edge, from the church, and from the way to it. */
const EDGE_METERS = 1.6;
const CHURCH_METERS = 2.8;
const WAY_METERS = 2.4;
const OVERHANG_METERS = 0.8;
const LEAST_RADIUS_METERS = 1.5;

/**
 * The trees in the yards of the town's lesser parish churches (docs/plan/ce-meshless-town-trees.md §4.3): the first is
 * the churchyard's own kind, a yew where yews grow, and the others mix it with the biome's.
 */
export function churchyardTrees(
  doc: Pick<VectorCityDocument, "environment" | "placements" | "recipe">,
  flora: TownFlora
): VectorLandscapeTree[] {
  return Object.values(doc.environment?.features ?? {}).flatMap(({ id, boundary, entrance, placementIds }) => {
    if (!id.startsWith(PARISH_CHURCH_PREFIX)) return [];
    const ring = boundary.outer,
      edge = [...ring, ring[0]],
      churches = placementIds.flatMap(p => (doc.placements[p] ? [doc.placements[p].site.outer] : [])),
      ways = entrance ? churches.map((c): Point[] => [entrance, polygonCentroid(c)]) : [],
      rng = makeRng(`${doc.recipe.seed}:${id}:trees`),
      xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]),
      [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
      ground = Math.abs(polygonArea(ring)) - churches.reduce((n, c) => n + Math.abs(polygonArea(c)), 0),
      count = Math.round((ground / CHURCHYARD_GROUND_M2) * rng.range(0.75, 1.25)),
      trees: VectorLandscapeTree[] = [];
    for (let k = 0; k < count * TRIES && trees.length < count; k++) {
      const point: Point = [rng.range(x0, x1), rng.range(y0, y1)],
        [size, kind, turn] = [rng(), rng(), rng()];
      if (!pointInPolygon(point, ring) || ways.some(way => nearestOnPolyline(point, way).dist < WAY_METERS)) continue;
      const inside = nearestOnPolyline(point, edge).dist,
        church = Math.min(
          ...churches.map(c => (pointInPolygon(point, c) ? 0 : nearestOnPolyline(point, [...c, c[0]]).dist))
        );
      if (inside < EDGE_METERS || church < CHURCH_METERS) continue;
      // The first tree is an old one.
      const radius = Math.min(trees.length ? 1.9 + size * 1.5 : 3.4, inside + OVERHANG_METERS, church - 0.3);
      if (
        radius < LEAST_RADIUS_METERS ||
        trees.some(t => Math.hypot(t.point[0] - point[0], t.point[1] - point[1]) < (t.radiusMeters + radius) * 0.9)
      )
        continue;
      const species = !trees.length || kind < OWN_KIND_SHARE ? flora.churchyard(point) : flora.open(point);
      if (species) trees.push(townTree(`${id}~tree${trees.length}`, id, point, radius, species, turn));
    }
    return trees;
  });
}

/** The orchards of the religious houses, where their plans set them (docs/plan/ce-meshless-town-trees.md §4.4). */
export function monasteryTrees(
  doc: Pick<VectorCityDocument, "environment" | "recipe">,
  flora: TownFlora
): VectorLandscapeTree[] {
  return Object.values(doc.environment?.monasteries ?? {}).flatMap(({ id, trees }) => {
    const rng = makeRng(`${doc.recipe.seed}:${id}:trees`);
    return trees.flatMap(({ at, radius }, i) => {
      const [kind, turn] = [rng(), rng()],
        species = flora.orchard(at, kind);
      return species ? [townTree(`${id}~tree${i}`, id, at, radius, species, turn)] : [];
    });
  });
}
