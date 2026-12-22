/**
 * The natural ground of a fort, laid before anything is built on it (docs/plan/ce-meshless-natural-fort-terrain.md
 * §4): `fortTerrain` names a kind of country, not the shape of the hill under the castle. Each kind is a set of
 * valleys; the land rises from their floors, so ridges, spurs and passes stand where the valleys leave them. Streams
 * then wear the land down (`landscapeEvolution.ts`), slower through its hard rock, whose edges are left as cliffs.
 */
import { makeRng } from "@/city-editor/generators/prng";
import type { FortReliefClass, FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorReliefLatticePart } from "@/city-editor/types/vector/relief";
import {
  applyHeightmapErosion,
  applyHeightmapOps,
  createHeightmapGrid,
  fbm2d,
  type HeightmapGrid,
  sampleLatticeHeight
} from "./heightmapEngine";
import { evolveLandscape } from "./landscapeEvolution";

/** Points a side of the ground kept (about 4.7 m apart on a 1,200 m frame). */
export const NATURAL_FORT_GRID_SIZE = 257;
/** The land is worn on a coarser grid this much wider than the frame, so no trace of its border is kept. */
const WORN_GRID_SIZE = 193;
const WORN_SPAN = 1.4;
const WORN_STEPS = 12;
const INCISION = 0.06;
const CHANNEL_AREA_M2 = 900;
const CREEP = 0.6;
const SOFT_SLOPE = 0.62;
const HARD_SLOPE = 1.9;
/** Real valley floors run wide: a fifth of the ground around real castles is flatter than 3° (N0). */
const FLOOR_WIDTH = 1.3;
/** A course with a narrower floor is a gully: it only starts the wear, and its bed is free to find its own fall. */
const GULLY_FLOOR_METERS = 8;
const RIVER_BED_METERS = 2.5;
/** The kinds' plans are drawn on a frame this wide. */
const PLAN_METERS = 1200;

/** How high the land stands over its valleys. */
const RISE_METERS: Record<FortReliefClass, number> = { hill: 52, upland: 95, mountain: 178 };
const LOWLAND_RISE_METERS: Record<FortReliefClass, number> = { hill: 8, upland: 13, mountain: 20 };

export interface NaturalFortGroundInput {
  seed: string;
  landform: FortTerrainArchetype;
  reliefClass: FortReliefClass;
  extentMeters: number;
  /** `elevationRelief`: scales every height. */
  reliefScale?: number;
  /** A river runs in the main valley, though the landform needs none. */
  river?: boolean;
  /** The sea lies along one side, though the landform needs none. */
  sea?: boolean;
}

export interface NaturalFortGround {
  grid: HeightmapGrid;
  /** The course of the river, from its source side to its mouth, where one runs. */
  river?: Point[];
  hasSea: boolean;
}

/** A valley floor falling from `from` to `to` (shares of the rise) along its course, in plan metres. */
interface Valley {
  course: Point[];
  from: number;
  to: number;
  /** Half the width of its level floor. */
  floor: number;
  /** How far the land takes to reach its full height, left and right of the course as it runs down. */
  left: number;
  right: number;
}

/** A body of hard rock standing out of the land. */
interface Crag {
  center: Point;
  radii: Point;
  turn: number;
  /** Its height over the land, as a share of the rise. */
  rise: number;
}

interface Country {
  valleys: Valley[];
  crags?: Crag[];
  /** Height of the land away from the valleys, as a share of the rise. */
  land?: (x: number, y: number) => number;
  /** Rock is hard above this share of the rise (a caprock whose edge is a cliff). */
  hardAbove?: number;
  /** The land is cut level at its full height: a plateau under a caprock. */
  level?: boolean;
  /** The coast's course; the sea lies on its right as listed. */
  coast?: Point[];
  /** The valley a river runs in: always, or only where one is asked for. */
  river?: { valley: number; always?: boolean };
  /** Height of the hollows and swells the slopes start with, as a share of the rise. */
  rough?: number;
  /** How much the crests rise and sag along their length. */
  sag?: number;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

const COUNTRIES: Record<FortTerrainArchetype, (rng: () => number) => Country> = {
  // A long crest between two valleys, steep to one and easy to the other.
  "ridge-crest": () => ({
    valleys: [
      {
        course: [
          [-950, -250],
          [-420, -330],
          [40, -255],
          [460, -345],
          [950, -300]
        ],
        from: 0.12,
        to: 0,
        floor: 45,
        left: 260,
        right: 380
      },
      {
        course: [
          [-950, 520],
          [-380, 420],
          [120, 470],
          [520, 390],
          [950, 430]
        ],
        from: 0.1,
        to: 0,
        floor: 75,
        left: 400,
        right: 370
      }
    ],
    sag: 0.4,
    river: { valley: 0 }
  }),
  // Two valleys meet below the point of the high ground between them, and two gullies pinch its root.
  "spur-fort": () => ({
    valleys: [
      {
        course: [
          [950, 380],
          [380, 330],
          [60, 215],
          [-250, 130],
          [-430, -10],
          [-950, -80]
        ],
        from: 0.14,
        to: 0,
        floor: 60,
        left: 210,
        right: 330
      },
      {
        course: [
          [950, -470],
          [420, -330],
          [120, -215],
          [-180, -160],
          [-430, -10]
        ],
        from: 0.2,
        to: 0.05,
        floor: 30,
        left: 360,
        right: 200
      },
      {
        course: [
          [235, 95],
          [190, 180],
          [150, 250]
        ],
        from: 0.62,
        to: 0.12,
        floor: 3,
        left: 190,
        right: 190
      },
      {
        course: [
          [250, -30],
          [235, -130],
          [210, -255]
        ],
        from: 0.66,
        to: 0.14,
        floor: 3,
        left: 190,
        right: 190
      }
    ],
    land: x => 0.78 + 0.35 * ease((x + 150) / 700),
    river: { valley: 0 }
  }),
  // A river turns round the end of a plateau; its outer side slopes, the inner one is a cliff.
  "river-bend": () => ({
    valleys: [
      {
        course: [
          [950, -420],
          [520, -360],
          [200, -330],
          [-90, -290],
          [-280, -130],
          [-290, 70],
          [-150, 230],
          [110, 270],
          [420, 215],
          [950, 330]
        ],
        from: 0.06,
        to: 0,
        floor: 42,
        left: 340,
        right: 150
      }
    ],
    hardAbove: 0.45,
    land: x => 0.86 + 0.2 * ease((x + 100) / 800),
    river: { valley: 0, always: true }
  }),
  // A plateau's edge over a vale: the cliff on one side, level land behind it.
  "escarpment-edge": () => ({
    valleys: [
      {
        course: [
          [-330, 950],
          [-370, 380],
          [-300, 40],
          [-350, -390],
          [-310, -950]
        ],
        from: 0.12,
        to: 0,
        floor: 90,
        left: 200,
        right: 620
      },
      {
        course: [
          [640, 950],
          [560, 260],
          [660, -300],
          [600, -950]
        ],
        from: 0.42,
        to: 0.25,
        floor: 20,
        left: 420,
        right: 420
      },
      {
        course: [
          [70, 300],
          [-80, 262],
          [-300, 235]
        ],
        from: 0.78,
        to: 0.07,
        floor: 3,
        left: 130,
        right: 130
      }
    ],
    land: x => (x < -330 ? 0.55 : 1),
    hardAbove: 0.62,
    river: { valley: 0 }
  }),
  // The scarp of a tilted bed: a cliff to one side, a long even slope down the other.
  "cuesta-crest": () => ({
    valleys: [
      {
        course: [
          [-360, 950],
          [-310, 420],
          [-370, 20],
          [-300, -420],
          [-340, -950]
        ],
        from: 0.1,
        to: 0,
        floor: 75,
        left: 230,
        right: 560
      },
      {
        course: [
          [520, 950],
          [590, 330],
          [500, -220],
          [560, -950]
        ],
        from: 0.16,
        to: 0.04,
        floor: 26,
        left: 420,
        right: 260
      },
      {
        course: [
          [20, -150],
          [240, -195],
          [520, -240]
        ],
        from: 0.72,
        to: 0.1,
        floor: 4,
        left: 260,
        right: 260
      }
    ],
    land: x => (x < -330 ? 0.5 : 1.05 - 0.62 * ease((x + 160) / 760)),
    hardAbove: 0.6,
    sag: 0.22,
    river: { valley: 0 }
  }),
  // A gap between two mountains, half barred by a rock.
  "mountain-pass": () => ({
    valleys: [
      {
        course: [
          [-95, 15],
          [-130, 260],
          [-40, 520],
          [-90, 950]
        ],
        from: 0.15,
        to: 0,
        floor: 60,
        left: 300,
        right: 370
      },
      {
        course: [
          [-95, 15],
          [-60, -240],
          [-150, -520],
          [-70, -950]
        ],
        from: 0.15,
        to: 0.02,
        floor: 60,
        left: 370,
        right: 300
      },
      {
        course: [
          [620, 70],
          [330, 120],
          [90, 200],
          [-110, 330]
        ],
        from: 0.62,
        to: 0.06,
        floor: 6,
        left: 280,
        right: 280
      }
    ],
    crags: [{ center: [25, -15], radii: [115, 70], turn: 0.3, rise: 0.24 }],
    land: x => 1.05 + 0.2 * ease(Math.abs(x) / 600),
    river: { valley: 1 }
  }),
  // High ground runs out into the sea.
  "coastal-headland": () => ({
    valleys: [
      {
        course: [
          [950, 470],
          [420, 400],
          [60, 350],
          [-240, 330]
        ],
        from: 0.36,
        to: 0.02,
        floor: 40,
        left: 300,
        right: 300
      },
      {
        course: [
          [950, -560],
          [380, -430],
          [20, -330],
          [-260, -300]
        ],
        from: 0.4,
        to: 0.02,
        floor: 24,
        left: 300,
        right: 300
      }
    ],
    coast: [
      [-150, 950],
      [-200, 560],
      [-130, 330],
      [-215, 170],
      [-400, 85],
      [-455, -10],
      [-385, -110],
      [-190, -170],
      [-120, -310],
      [-210, -560],
      [-140, -950]
    ],
    land: x => 0.62 + 0.42 * ease((x - 20) / 640) - 0.16 * Math.exp(-(((x + 90) / 70) ** 2)),
    hardAbove: 0.1,
    river: { valley: 0 }
  }),
  // A rock the ice could not move, and the long slope left in its lee.
  "crag-and-tail": () => ({
    valleys: [
      {
        course: [
          [950, -390],
          [420, -300],
          [60, -245],
          [-250, -205],
          [-385, 10],
          [-430, 420],
          [-520, 950]
        ],
        from: 0.12,
        to: 0,
        floor: 95,
        left: 520,
        right: 200
      },
      {
        course: [
          [950, 330],
          [460, 300],
          [100, 235],
          [-190, 215],
          [-400, 120]
        ],
        from: 0.14,
        to: 0.02,
        floor: 75,
        left: 190,
        right: 560
      }
    ],
    crags: [{ center: [-95, 5], radii: [135, 95], turn: 0.15, rise: 0.34 }],
    land: (x, y) => (Math.abs(y) < 270 && x > -400 ? 0.82 - 0.42 * ease((x + 40) / 620) : 0.5),
    sag: 0.2,
    river: { valley: 0 }
  }),
  // The highest of several peaks, each on its own block of land.
  "summit-crag": () => ({
    valleys: [
      {
        course: [
          [-950, -330],
          [-420, -420],
          [-40, -365],
          [380, -430],
          [950, -350]
        ],
        from: 0.12,
        to: 0,
        floor: 55,
        left: 310,
        right: 300
      },
      {
        course: [
          [950, 340],
          [420, 420],
          [330, 180],
          [420, -120],
          [370, -420]
        ],
        from: 0.34,
        to: 0.05,
        floor: 9,
        left: 300,
        right: 300
      },
      {
        course: [
          [380, 500],
          [40, 330],
          [-330, 380],
          [-950, 300]
        ],
        from: 0.34,
        to: 0.08,
        floor: 35,
        left: 280,
        right: 280
      }
    ],
    crags: [
      { center: [20, -10], radii: [150, 78], turn: 0.6, rise: 0.24 },
      { center: [-430, 60], radii: [120, 60], turn: 1.2, rise: 0.12 }
    ],
    land: x => 1 + 0.08 * Math.sin(x / 170),
    river: { valley: 0 }
  }),
  // A neck of hard rock on the shoulder of a ridge.
  pinnacle: () => ({
    valleys: [
      {
        course: [
          [-950, -340],
          [-400, -280],
          [20, -330],
          [440, -260],
          [950, -330]
        ],
        from: 0.12,
        to: 0,
        floor: 60,
        left: 400,
        right: 360
      },
      {
        course: [
          [-950, 330],
          [-420, 400],
          [-20, 340],
          [380, 420],
          [950, 360]
        ],
        from: 0.2,
        to: 0.04,
        floor: 40,
        left: 370,
        right: 340
      }
    ],
    crags: [
      { center: [15, -25], radii: [88, 46], turn: 0.2, rise: 0.62 },
      { center: [330, 60], radii: [70, 38], turn: 0.9, rise: 0.32 }
    ],
    land: x => 0.62 + 0.12 * Math.sin(x / 210),
    river: { valley: 0 }
  }),
  // What is left of a plateau: flat tops of one height under a caprock, wide valleys between them.
  mesa: () => ({
    valleys: [
      {
        course: [
          [-950, -300],
          [-380, -350],
          [60, -300],
          [430, -390],
          [950, -330]
        ],
        from: 0.1,
        to: 0,
        floor: 50,
        left: 150,
        right: 190
      },
      {
        course: [
          [950, 420],
          [400, 370],
          [330, 90],
          [390, -180],
          [330, -370]
        ],
        from: 0.2,
        to: 0.03,
        floor: 40,
        left: 170,
        right: 150
      },
      {
        course: [
          [430, 390],
          [20, 300],
          [-330, 360],
          [-950, 280]
        ],
        from: 0.18,
        to: 0.02,
        floor: 45,
        left: 150,
        right: 180
      },
      {
        course: [
          [-300, 360],
          [-390, 60],
          [-330, -350]
        ],
        from: 0.2,
        to: 0.04,
        floor: 25,
        left: 140,
        right: 140
      }
    ],
    hardAbove: 0.66,
    level: true,
    sag: 0.05,
    river: { valley: 0 }
  }),
  // Low swells beside a river in its meadows.
  "lowland-moated": () => ({
    valleys: [
      {
        course: [
          [-950, -210],
          [-520, -330],
          [-160, -200],
          [170, -330],
          [520, -230],
          [950, -330]
        ],
        from: 0.3,
        to: 0,
        floor: 95,
        left: 520,
        right: 480
      },
      {
        course: [
          [260, 950],
          [330, 420],
          [210, 60],
          [300, -270]
        ],
        from: 0.6,
        to: 0.12,
        floor: 45,
        left: 420,
        right: 420
      }
    ],
    sag: 0.5,
    river: { valley: 0, always: true }
  })
};

/** The nearest point of a course: its distance, the side it lies on and how far down the course it is. */
function nearestOnCourse(x: number, y: number, course: readonly Point[], lengths: readonly number[], total: number) {
  let best = Infinity,
    left = true,
    along = 0;
  for (let i = 0; i < course.length - 1; i++) {
    const ax = course[i][0],
      ay = course[i][1],
      dx = course[i + 1][0] - ax,
      dy = course[i + 1][1] - ay,
      t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)),
      ex = x - ax - dx * t,
      ey = y - ay - dy * t,
      d = ex * ex + ey * ey;
    if (d >= best) continue;
    best = d;
    left = dx * ey - dy * ex > 0;
    along = (lengths[i] + (lengths[i + 1] - lengths[i]) * t) / total;
  }
  return { distance: Math.sqrt(best), left, along };
}

const courseLengths = (course: readonly Point[]) => {
  const out = [0];
  for (let i = 1; i < course.length; i++)
    out.push(out[i - 1] + Math.hypot(course[i][0] - course[i - 1][0], course[i][1] - course[i - 1][1]));
  return out;
};

/** A course's corners rounded: a cubic through its points, about 40 plan metres a step. */
function roundCourse(course: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < course.length - 1; i++) {
    const p0 = course[Math.max(0, i - 1)],
      p1 = course[i],
      p2 = course[i + 1],
      p3 = course[Math.min(course.length - 1, i + 2)],
      steps = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 45));
    for (let k = 0; k < steps; k++) {
      const t = k / steps,
        at = (j: 0 | 1) =>
          p1[j] +
          0.5 *
            t *
            (p2[j] -
              p0[j] +
              t * (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j] + t * (3 * (p1[j] - p2[j]) + p3[j] - p0[j])));
      out.push([at(0), at(1)]);
    }
  }
  out.push(course[course.length - 1]);
  return out;
}

/** Where the sea is asked for beside a landform without one: along the side its main valley runs out to. */
const SIDE_COAST_METERS = 390;

export function buildNaturalFortGround(input: NaturalFortGroundInput): NaturalFortGround {
  const { landform, reliefClass, extentMeters } = input,
    rng = makeRng(`${input.seed}:fort-ground:${landform}`),
    country = COUNTRIES[landform](rng),
    scale = Math.max(0.2, input.reliefScale ?? 1),
    rise =
      (landform === "lowland-moated" ? LOWLAND_RISE_METERS : RISE_METERS)[reliefClass] * scale * rng.range(0.88, 1.12),
    unit = extentMeters / PLAN_METERS,
    turn = rng.range(0, Math.PI * 2),
    cos = Math.cos(turn),
    sin = Math.sin(turn),
    mirror = rng() < 0.5 ? -1 : 1,
    shift: Point = [rng.range(-55, 55), rng.range(-55, 55)],
    noiseSeed = rng.int(1, 0x7fffffff),
    bend = rng.range(45, 80);

  // Plan metres to the ground's, and back. The plan is bent as well as turned, so no two are alike.
  const toGround = ([x, y]: Point): Point => {
      const px = (x + shift[0]) * unit,
        py = (y + shift[1]) * mirror * unit;
      return [px * cos - py * sin, px * sin + py * cos];
    },
    toPlan = (gx: number, gy: number): Point => [
      (gx * cos + gy * sin) / unit - shift[0],
      ((-gx * sin + gy * cos) / unit) * mirror - shift[1]
    ],
    // Long bends, and short ones on them, as streams wind in their valleys.
    bendAt = (x: number, y: number): Point => [
      x + bend * fbm2d(x, y, 420, noiseSeed) + 26 * fbm2d(x, y, 105, noiseSeed ^ 0x19d3),
      y +
        bend * fbm2d(x + 911, y - 377, 420, noiseSeed ^ 0x51ed27) +
        26 * fbm2d(x - 71, y + 57, 105, noiseSeed ^ 0x2a7f)
    ];

  const valleys = country.valleys.map(valley => {
      const course = roundCourse(valley.course),
        lengths = courseLengths(course);
      return { ...valley, course, lengths, total: lengths[lengths.length - 1] || 1 };
    }),
    riverValley = country.river && (country.river.always || input.river) ? country.river.valley : -1,
    coast = country.coast
      ? roundCourse(country.coast)
      : input.sea
        ? ([
            [-SIDE_COAST_METERS, 950],
            [-SIDE_COAST_METERS, -950]
          ] as Point[])
        : undefined,
    coastLengths = coast && courseLengths(coast);

  const worn = createHeightmapGrid([0, 0], extentMeters * WORN_SPAN, WORN_GRID_SIZE),
    n = worn.columns,
    base = new Uint8Array(n * n),
    rock = new Float32Array(n * n);
  for (let r = 0; r < n; r++)
    for (let q = 0; q < n; q++) {
      const i = r * n + q,
        plan = toPlan(worn.origin[0] + q * worn.spacingMeters, worn.origin[1] + r * worn.spacingMeters),
        [x, y] = bendAt(plan[0], plan[1]),
        swell = fbm2d(x, y, 330, noiseSeed ^ 0x2f6e2b1),
        land = (country.land?.(x, y) ?? 1) * (1 + (country.sag ?? 0.28) * swell);
      const wide = 0.75 + 0.75 * fbm2d(x - 400, y, 210, noiseSeed ^ 0x9e11),
        // Bays and noses along the foot of every slope.
        ragged = 1 + 0.45 * fbm2d(x + 700, y - 200, 240, noiseSeed ^ 0x4c1f),
        // Side valleys start where the slope is weak: broad hollows in it, sharper towards the crest.
        hollow = 1 - 2 * Math.abs(fbm2d(x + 53, y + 131, 185, noiseSeed ^ 0x6b43a9)),
        rough = 0.65 * hollow + 0.5 * fbm2d(x, y, 85, noiseSeed ^ 0x77aa1);
      let height = Infinity,
        above = 0;
      for (const valley of valleys) {
        const hit = nearestOnCourse(x, y, valley.course, valley.lengths, valley.total),
          floor = valley.from + (valley.to - valley.from) * hit.along,
          level = valley.floor * FLOOR_WIDTH * wide,
          t = clamp01((hit.distance - level) / ((hit.left ? valley.left : valley.right) * ragged)),
          up = floor + Math.max(0.05, land - floor) * (1 - (1 - t) ** 1.7);
        if (valley.floor >= GULLY_FLOOR_METERS && hit.distance * unit <= worn.spacingMeters && up <= height + 0.02)
          base[i] = 1;
        if (up < height) {
          height = up;
          above = up - floor;
        }
      }
      // The streams' beds stay even: a bump there would be a hole or a dam in the finished valley.
      height += (country.rough ?? 0.2) * rough * clamp01(above * 3);
      if (country.level) height = Math.min(height, 0.9 + 0.06 * swell + 0.025 * rough + x * 0.00012);
      for (const crag of country.crags ?? []) {
        const dx = x - crag.center[0],
          dy = y - crag.center[1],
          c = Math.cos(crag.turn),
          s = Math.sin(crag.turn),
          size = Math.min(...crag.radii),
          // Broken outlines, and tops in blocks rather than domes.
          d =
            Math.hypot((dx * c + dy * s) / crag.radii[0], (-dx * s + dy * c) / crag.radii[1]) +
            0.55 * fbm2d(x - 90, y + 40, size * 1.1, noiseSeed ^ 0x3e29) +
            0.2 * fbm2d(x, y, size * 0.4, noiseSeed ^ 0x5d03),
          inside = 1 - ease((d - 0.5) / 0.6);
        if (inside <= 0) continue;
        height += crag.rise * inside * (0.85 + 0.35 * fbm2d(x + 17, y, size * 0.8, noiseSeed ^ 0x6677));
        rock[i] = Math.max(rock[i], inside);
        if (inside > 0.3) base[i] = 0;
      }
      let meters = height * rise + (coast ? 3 : 0);
      if (coast && coastLengths) {
        const hit = nearestOnCourse(x, y, coast, coastLengths, coastLengths[coastLengths.length - 1]),
          away = hit.distance * unit;
        if (!hit.left) {
          // Shallow at the water's edge on both sides, so the shoreline runs between the lattice's points.
          meters = -14 * ease(away / 240) - Math.min(1.5, away / 8);
          base[i] = 1;
        } else meters = Math.min(meters, Math.min(1.5, away / 8) + rise * 1.4 * (1 - (1 - clamp01(away / 210)) ** 1.6));
      }
      worn.elevations[i] = meters;
    }

  const hardFrom = (country.hardAbove ?? 9) * rise,
    bedsSeed = noiseSeed ^ 0x3c6ef3;
  evolveLandscape(worn, {
    steps: WORN_STEPS,
    seed: noiseSeed,
    incision: INCISION,
    base,
    softSlope: SOFT_SLOPE,
    hardSlope: HARD_SLOPE,
    channelArea: CHANNEL_AREA_M2,
    creep: CREEP,
    hardnessAt: (i, height) => {
      const x = (i % n) * worn.spacingMeters,
        y = Math.floor(i / n) * worn.spacingMeters,
        beds = 0.18 * (1 + fbm2d(x, height * 7 + y * 0.35, 190, bedsSeed));
      return Math.max(rock[i], 0.85 * ease((height - hardFrom) / (0.2 * rise) + 0.5), beds);
    }
  });

  // The frame's own part of it, on a finer grid, with the small roughness the coarse one cannot carry.
  const grid = createHeightmapGrid([0, 0], extentMeters, NATURAL_FORT_GRID_SIZE),
    part = { ...worn, kind: "lattice", elevationsMeters: worn.elevations } as unknown as VectorReliefLatticePart;
  for (let r = 0; r < grid.rows; r++)
    for (let q = 0; q < grid.columns; q++) {
      const x = grid.origin[0] + q * grid.spacingMeters,
        y = grid.origin[1] + r * grid.spacingMeters;
      grid.elevations[r * grid.columns + q] = sampleLatticeHeight(part, [x, y]);
    }
  roughen(grid, rise, noiseSeed);
  applyHeightmapErosion(grid, {
    hydroIterations: 2,
    hydroStrength: 0.35,
    maxIncisionPerIterMeters: 0.9,
    thermalIterations: 1,
    talusSlope: 1.5,
    useMfdFlow: true
  });

  if (riverValley < 0) return { grid, hasSea: !!coast };
  // The floor lies where the bent plan has it: undo the bend, then follow the course to the frame's edge or the shore.
  const course = valleys[riverValley].course.map(([cx, cy]) => {
      let p: Point = [cx, cy];
      for (let k = 0; k < 6; k++) {
        const [bx, by] = bendAt(p[0], p[1]);
        p = [p[0] + cx - bx, p[1] + cy - by];
      }
      return toGround(p);
    }),
    river = withinFrame(course, extentMeters / 2, coast ? p => sampleLatticeHeight(part, p) > 0.5 : () => true);
  if (river.length < 2) return { grid, hasSea: !!coast };
  applyHeightmapOps(
    grid,
    [
      {
        kind: "trough",
        from: river[0],
        to: river[river.length - 1],
        points: river,
        depthMeters: RIVER_BED_METERS,
        widthMeters: 20,
        monotonicDownstream: true
      }
    ],
    `${input.seed}:fort-river`
  );
  return { grid, river, hasSea: !!coast };
}

/** The longest run of a course inside the frame and on dry land, cut at the frame's edge. */
function withinFrame(course: readonly Point[], half: number, dry: (p: Point) => boolean): Point[] {
  let best: Point[] = [],
    run: Point[] = [];
  const inside = (p: Point) => Math.max(Math.abs(p[0]), Math.abs(p[1])) <= half,
    keep = () => {
      if (run.length > best.length) best = run;
      run = [];
    };
  for (let i = 1; i < course.length; i++) {
    const a = course[i - 1],
      b = course[i],
      steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
    for (let k = 0; k < steps; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps];
      if (inside(p) && dry(p)) run.push(p);
      else keep();
    }
  }
  keep();
  return best.filter((_, i) => i % 3 === 0 || i === best.length - 1);
}

/** Gullies and outcrops on the slopes; level ground is left smooth. */
function roughen(grid: HeightmapGrid, rise: number, seed: number): void {
  const { elevations, columns, rows, spacingMeters, origin } = grid,
    smooth = Float32Array.from(elevations),
    most = Math.min(5, 0.8 + rise * 0.022);
  for (let r = 1; r < rows - 1; r++)
    for (let q = 1; q < columns - 1; q++) {
      const i = r * columns + q,
        slope =
          Math.hypot(smooth[i + 1] - smooth[i - 1], smooth[i + columns] - smooth[i - columns]) / (2 * spacingMeters),
        x = origin[0] + q * spacingMeters,
        y = origin[1] + r * spacingMeters;
      // Bare rock breaks into ribs and ledges where the slope is too steep for soil.
      elevations[i] +=
        most *
          clamp01(slope * 1.8 + 0.06) *
          (0.7 * fbm2d(x, y, 62, seed ^ 0x77f1) + 0.3 * fbm2d(x, y, 24, seed ^ 0x1b2d)) +
        3.2 * clamp01((slope - 0.62) * 2) * (1 - 2 * Math.abs(fbm2d(x, y, 34, seed ^ 0x40c7)));
    }
}
