import { makeRng } from "@/city-editor/generators/prng";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import { vectorTreesGrow } from "./forest";
import { isNaturalRiverPath } from "./townMoat";

/** Side of the squares that hold one grove at most, in metres. */
const SQUARE_METERS = 92;
/**
 * Share of those squares left to a grove, by how far they lie from the town's land and, beside a river, whatever the
 * distance. Hypotheses, like the sizes: the wood a town kept by it for fuel and poles, and the ground too wet, steep or
 * awkward to till (docs/plan/ce-meshless-town-trees.md §4.3).
 */
const SHARES: readonly (readonly [reachMeters: number, share: number])[] = [
  [70, 0.62],
  [180, 0.46],
  [340, 0.26]
];
const RIVERSIDE = { reachMeters: 55, share: 0.5 };
/** How much of that a land bears: trees are fewer where it is dry or cold. */
const LAND_SHARE: Readonly<Record<VectorLandUseClass, number>> = {
  temperate: 1,
  boreal: 1,
  wetland: 0.8,
  moor: 0.5,
  steppe: 0.3,
  desert: 0,
  cold: 0
};
/** Half the width of a grove, and how much longer than wide it is. */
const HALF_WIDTH_METERS = [24, 46] as const;
const LENGTHENED = [1, 2] as const;
const CORNERS = 18;
/** Points this far apart stand for the town's outlines and the rivers. */
const SAMPLE_METERS = 12;

/** The nearest of many points, by squares of `reach`. */
function nearestWithin(points: readonly Point[], reach: number): (p: Point) => number {
  const squares = new Map<string, Point[]>();
  for (const p of points) {
    const key = `${Math.floor(p[0] / reach)},${Math.floor(p[1] / reach)}`,
      known = squares.get(key);
    if (known) known.push(p);
    else squares.set(key, [p]);
  }
  return ([x, y]) => {
    const [gx, gy] = [Math.floor(x / reach), Math.floor(y / reach)];
    let nearest = Infinity;
    for (let i = gx - 1; i <= gx + 1; i++)
      for (let j = gy - 1; j <= gy + 1; j++)
        for (const q of squares.get(`${i},${j}`) ?? []) nearest = Math.min(nearest, Math.hypot(q[0] - x, q[1] - y));
    return nearest;
  };
}

/** Points along a closed ring, its corners among them. */
const alongRing = (ring: readonly Point[]): Point[] =>
  ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length],
      steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_METERS));
    return Array.from(
      { length: steps },
      (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]
    );
  });

/**
 * The groves near a town: ground nobody tills, mows or builds on, left to dense trees. Uneven patches scattered over the
 * countryside, thickest by the houses and along the rivers. The ring of ground kept open before the walls is no part of
 * the countryside. Each patch follows from the seed and its square alone.
 */
export function vectorGroves(
  doc: VectorCityDocument,
  landClass: VectorLandUseClass,
  countryside: readonly VectorPolygon[],
  townLand: readonly VectorPolygon[]
): VectorPolygon[] {
  const land = LAND_SHARE[landClass];
  if (!land || !vectorTreesGrow(doc)) return [];
  const farthest = SHARES.at(-1)![0],
    townAt = nearestWithin(
      townLand.flatMap(r => alongRing(r.outer)),
      farthest
    ),
    half = doc.frame.extentMeters / 2,
    riverAt = nearestWithin(
      Object.values(doc.paths)
        .filter(isNaturalRiverPath)
        .flatMap(p =>
          samplePath(p).flatMap(({ point }) =>
            Math.abs(point[0]) < half + farthest && Math.abs(point[1]) < half + farthest ? [point] : []
          )
        ),
      farthest
    ),
    patches: VectorPolygon[] = [],
    last = Math.ceil(half / SQUARE_METERS);
  for (let gx = -last; gx < last; gx++)
    for (let gy = -last; gy < last; gy++) {
      const rng = makeRng(`${doc.recipe.seed}:grove:${gx},${gy}`),
        roll = rng() / land,
        centre: Point = [(gx + rng()) * SQUARE_METERS, (gy + rng()) * SQUARE_METERS],
        distance = townAt(centre),
        share = Math.max(
          SHARES.find(([reach]) => distance <= reach)?.[1] ?? 0,
          distance <= farthest && riverAt(centre) <= RIVERSIDE.reachMeters ? RIVERSIDE.share : 0
        );
      if (roll < share) patches.push(patch(centre, rng));
    }
  return patches.length ? regionBoolean(regionBoolean(patches, [], "union"), [...countryside], "intersection") : [];
}

/** An uneven oblong round a point. */
function patch([x, y]: Point, rng: ReturnType<typeof makeRng>): VectorPolygon {
  const width = rng.range(...HALF_WIDTH_METERS),
    length = width * rng.range(...LENGTHENED),
    angle = rng() * Math.PI,
    [c, s] = [Math.cos(angle), Math.sin(angle)],
    // Lobes and bays, two and three and five to the round.
    waves = [
      [2, 0.1],
      [3, 0.16],
      [5, 0.09]
    ].map(([times, depth]) => ({ times, depth, phase: rng() * Math.PI * 2 }));
  return {
    outer: Array.from({ length: CORNERS }, (_, i): Point => {
      const a = (i / CORNERS) * Math.PI * 2,
        r = waves.reduce((n, { times, depth, phase }) => n + depth * Math.sin(a * times + phase), 1),
        [u, v] = [Math.cos(a) * r * length, Math.sin(a) * r * width];
      return [Math.round((x + u * c - v * s) * 100) / 100, Math.round((y + u * s + v * c) * 100) / 100];
    }),
    holes: []
  };
}
