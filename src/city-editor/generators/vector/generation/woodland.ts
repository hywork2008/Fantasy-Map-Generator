import { contours } from "d3";
import { makeRng } from "@/city-editor/generators/prng";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorFurlong } from "@/city-editor/types/vector/landUse";
import { growthHash } from "@/utils/urbanMorphology";
import { mendedPieces } from "./forest";
import type { ResolvedLandCover } from "./landCover";
import type { LandGrid } from "./landGrid";

/** A wood smaller than this is left to the fields, and a clearing smaller than that to the wood. */
const LEAST_WOOD_M2 = 700;
const LEAST_CLEARING_M2 = 1500;
/** How far a river draws the woods, and how far out of town "far" is. */
const RIVER_METERS = 70;
const FAR_METERS = 420;
/** What the weights, in percent, come to beside the unevenness that gives the woods their shape. */
const UNEVEN = 0.42;
const FULL = { awkward: 1.1, river: 0.75, distance: 0.6, side: 0.8 };
/** The easiest half of the land is kept for the fields, the more the nearer; in the rest the pattern has its way. */
const awkwardness = (rank: number) => 0.8 * Math.min(1, rank / 0.5) + 0.2 * rank;
/** Ground this steep is as good as out of reach of the plough. */
const STEEP = 0.3;
const SLOPE_WEIGHT = 0.7;
/** A field's way round the woods may be this much longer than without them. */
const DETOUR = { times: 1.35, meters: 40 };
const DETOUR_PASSES = 4;

/** Uneven numbers on a grid of `size` metres, blended between its corners, with finer ones over them: 0 to 1. */
function unevenness(seed: string): (x: number, y: number, size: number) => number {
  const salt = Number.parseInt(growthHash(`${seed}:woods`), 16) | 0,
    draw = (x: number, y: number, layer: number) => {
      let n = salt ^ Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ Math.imul(layer + 1, 0x6c8e9cf5);
      n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
      n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
      return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
    },
    ease = (t: number) => t * t * (3 - 2 * t),
    layerAt = (x: number, y: number, size: number, layer: number) => {
      const gx = Math.floor(x / size),
        gy = Math.floor(y / size),
        u = ease(x / size - gx),
        v = ease(y / size - gy);
      return (
        (draw(gx, gy, layer) * (1 - u) + draw(gx + 1, gy, layer) * u) * (1 - v) +
        (draw(gx, gy + 1, layer) * (1 - u) + draw(gx + 1, gy + 1, layer) * u) * v
      );
    };
  return (x, y, size) =>
    0.62 * layerAt(x, y, size, 1) + 0.28 * layerAt(x, y, size / 2.1, 2) + 0.1 * layerAt(x, y, size / 4.3, 3);
}

/**
 * How much each square of the countryside is a wood's (docs/plan/ce-meshless-woods-and-fields.md §3): first by how hard
 * it is to farm from the town, then by the pattern's own leanings.
 */
function woodiness(
  grid: LandGrid,
  toil: Float64Array,
  { weights }: ResolvedLandCover,
  seed: string,
  isRiver: (index: number) => boolean,
  slopeAt?: (p: Point) => number
): Float64Array {
  const { land, at } = grid,
    score = new Float64Array(toil.length),
    uneven = unevenness(seed),
    order = [...land].sort((a, b) => toil[a] - toil[b]),
    river = weights.river ? grid.distanceTo(isRiver) : undefined,
    town = weights.distance ? grid.distanceTo(grid.isTown) : undefined,
    half = (grid.across * grid.cell) / 2,
    bearing = (weights.bearingDegrees * Math.PI) / 180,
    of = (key: keyof typeof FULL) => (weights[key] / 100) * FULL[key];
  order.forEach((index, rank) => {
    const [x, y] = at(index);
    score[index] =
      // No cart comes there at all: the first to go to the trees.
      of("awkward") * (toil[index] === Infinity ? 1.3 : awkwardness(rank / order.length)) +
      UNEVEN * uneven(x, y, weights.sizeMeters) +
      (river ? of("river") * Math.exp(-river[index] / RIVER_METERS) : 0) +
      (town ? of("distance") * Math.min(1, town[index] / FAR_METERS) : 0) +
      (weights.side ? (of("side") * 0.5 * (x * Math.sin(bearing) + y * Math.cos(bearing))) / half : 0) +
      (slopeAt ? SLOPE_WEIGHT * Math.min(1, slopeAt([x, y]) / STEEP) : 0);
  });
  return score;
}

/** The score above which the given share of the squares lies. */
function cutAt(score: Float64Array, land: readonly number[], share: number): number {
  const values = Float64Array.from(land, index => score[index]).sort();
  return values[Math.min(values.length - 1, Math.max(0, Math.round(values.length * (1 - share))))];
}

/** Scores carried out over the squares beside the countryside, so that a wood runs up to a road and not short of it. */
function carriedOut(grid: LandGrid, score: Float64Array): number[] {
  const { across, isLand } = grid,
    known = Uint8Array.from(score, (_, index) => (isLand(index) ? 1 : 0)),
    out = [...score];
  for (let ring = 0; ring < 3; ring++) {
    const fresh: [number, number][] = [];
    for (let index = 0; index < known.length; index++) {
      if (known[index]) continue;
      const x = index % across;
      let sum = 0,
        n = 0;
      for (const next of [
        x ? index - 1 : -1,
        x < across - 1 ? index + 1 : -1,
        index - across,
        index + across < known.length ? index + across : -1
      ])
        if (next >= 0 && known[next]) {
          sum += out[next];
          n++;
        }
      if (n) fresh.push([index, sum / n]);
    }
    for (const [index, value] of fresh) {
      out[index] = value;
      known[index] = 1;
    }
  }
  const least = Math.min(...grid.land.map(index => score[index]).slice(0, 1), 0) - 1;
  return out.map((value, index) => (known[index] ? value : least));
}

export interface WoodsPlan {
  woods: VectorPolygon[];
  /** Whether a cart comes from the town to a square. */
  toil: Float64Array;
}

/**
 * The woods of the land beyond a town: `share` of it, where it is hardest to farm and the pattern leans. Fields that
 * could then be come to only the long way round, or through the trees, go to the wood, and as much easy ground back to
 * the fields.
 */
export function planWoods(
  grid: LandGrid,
  cover: ResolvedLandCover,
  share: number,
  countryside: VectorPolygon[],
  seed: string,
  isRiver: (index: number) => boolean,
  slopeAt?: (p: Point) => number
): WoodsPlan {
  const toil = grid.toil(),
    { land, cell, across } = grid;
  if (!land.length || share <= 0) return { woods: [], toil };
  if (share >= 1) return { woods: countryside, toil };
  const score = woodiness(grid, toil, cover, seed, isRiver, slopeAt);
  for (let pass = 0; cover.weights.awkward > 0 && pass < DETOUR_PASSES; pass++) {
    const cut = cutAt(score, land, share),
      wood = new Uint8Array(score.length);
    for (const index of land) if (score[index] >= cut) wood[index] = 1;
    const round = grid.toil(wood);
    let moved = 0;
    for (const index of land)
      if (
        !wood[index] &&
        toil[index] < Infinity &&
        round[index] > toil[index] * DETOUR.times + DETOUR.meters &&
        score[index] < cut + 0.12
      ) {
        score[index] = cut + 0.12;
        moved++;
      }
    if (!moved) break;
  }
  const heights = carriedOut(grid, score),
    half = (across * cell) / 2,
    place = ([x, y]: number[]): Point => [
      Math.round((x * cell - half) * 100) / 100,
      Math.round((y * cell - half) * 100) / 100
    ],
    ring = (points: number[][]) => points.slice(0, -1).map(place),
    shape = contours().size([across, across]),
    wanted = share * land.length * cell * cell,
    woodsAt = (asked: number): VectorPolygon[] => {
      const [shapes] = shape.thresholds([cutAt(score, land, asked)])(heights),
        blocks = shapes.coordinates.flatMap(([outer, ...holes]): VectorPolygon[] => {
          const wood = { outer: ring(outer), holes: [] as Point[][] };
          return wood.outer.length < 3 || regionArea(wood) < LEAST_WOOD_M2
            ? []
            : [
                {
                  ...wood,
                  holes: holes
                    .map(ring)
                    .filter(h => h.length > 2 && regionArea({ outer: h, holes: [] }) > LEAST_CLEARING_M2)
                }
              ];
        });
      return blocks.length ? regionBoolean(blocks, countryside, "intersection").flatMap(mendedPieces) : [];
    },
    woods = woodsAt(share),
    missing = wanted - woods.reduce((n, r) => n + regionArea(r), 0);
  // The scraps left out are made good once.
  return {
    woods:
      Math.abs(missing) > wanted * 0.04
        ? woodsAt(Math.max(0.001, Math.min(0.999, share + missing / (land.length * cell * cell))))
        : woods,
    toil
  };
}

/** Ground that has one copse, and how far a copse keeps from a road and from the town. */
const COPSE_GROUND_METERS = 255;
const COPSE_ROAD_METERS = 32;
const COPSE_TOWN_METERS = 60;
/** Half a copse's width, and how much longer than wide it is. */
const COPSE_HALF_METERS = [8, 13] as const;
const COPSE_LENGTH = [1.1, 1.9] as const;
/** Every square has its copse at this weight; twice as many squares at a hundred. */
const USUAL_COPSES = 50;

function copse([x, y]: Point, rng: ReturnType<typeof makeRng>): VectorPolygon {
  const width = rng.range(...COPSE_HALF_METERS),
    length = width * rng.range(...COPSE_LENGTH),
    angle = rng() * Math.PI,
    [c, s] = [Math.cos(angle), Math.sin(angle)],
    phase = rng() * Math.PI * 2;
  return {
    outer: Array.from({ length: 12 }, (_, i): Point => {
      const a = (i / 12) * Math.PI * 2,
        r = 1 + 0.14 * Math.sin(3 * a + phase),
        [u, v] = [Math.cos(a) * r * length, Math.sin(a) * r * width];
      return [Math.round((x + u * c - v * s) * 100) / 100, Math.round((y + u * s + v * c) * 100) / 100];
    }),
    holes: []
  };
}

/**
 * Small copses among the fields (§4.2), for shade, shelter and sticks: one to some six hectares, at a corner where
 * furlongs meet rather than in the way of the plough, and there at the corner hardest to come to. Off the roads and away
 * from the town.
 */
export function fieldCopses(
  grid: LandGrid,
  toil: Float64Array,
  furlongs: readonly VectorFurlong[],
  weight: number,
  seed: string
): VectorPolygon[] {
  if (weight <= 0 || !furlongs.length) return [];
  const side = COPSE_GROUND_METERS / Math.sqrt(Math.max(0.2, weight / USUAL_COPSES)),
    chance = Math.min(1, weight / (USUAL_COPSES * 0.2)),
    fromRoad = grid.distanceTo(grid.isRoad),
    fromTown = grid.distanceTo(grid.isTown),
    half = (grid.across * grid.cell) / 2,
    best = new Map<string, { corner: Point; toil: number }>();
  for (const { outline } of furlongs)
    for (const { outer } of outline)
      for (const corner of outer) {
        const i = Math.floor((corner[0] + half) / grid.cell),
          j = Math.floor((corner[1] + half) / grid.cell),
          index = j * grid.across + i;
        if (i < 2 || j < 2 || i >= grid.across - 2 || j >= grid.across - 2 || !grid.isLand(index)) continue;
        if (fromRoad[index] < COPSE_ROAD_METERS || fromTown[index] < COPSE_TOWN_METERS) continue;
        const square = `${Math.floor(corner[0] / side)},${Math.floor(corner[1] / side)}`,
          known = best.get(square);
        if (!known || toil[index] > known.toil) best.set(square, { corner, toil: toil[index] });
      }
  return [...best].flatMap(([square, { corner }]) => {
    const rng = makeRng(`${seed}:copse:${square}`);
    return rng() < chance ? [copse(corner, rng)] : [];
  });
}
