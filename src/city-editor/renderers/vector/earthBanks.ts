import RBush from "rbush";
import { nearestOnPolyline, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import { TOWN_MOAT_ID } from "@/city-editor/generators/vector/generation/townMoatIds";
import { regionContains } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { lineBeside, SOGAMAE_BANK_METERS, sogamaeStretches } from "@/city-editor/generators/vector/sogamaeGround";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { angleTo, type JapaneseModel } from "./japaneseModels";
import type { VectorRenderSurface } from "./renderDataTypes";

/** One unbroken length of an earth bank: the plan of its cross-sections, each from its foot at the moat to its foot on the
 * town's side, and how high each of their points stands over the ground. */
export interface EarthBank {
  id: string;
  sections: { points: Point[]; heights: number[] }[];
}
export interface EarthBanks {
  banks: EarthBank[];
  /** The gates in them, and the fences that close what the banks leave open beside those. */
  gates: JapaneseModel[];
  surfaces: VectorRenderSurface[];
}

/** The bank of a moated village stands between these distances inside the moat's edge, this high: a hypothesis, as the
 * sources give the moats alone (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2). */
const VILLAGE_BANK_METERS = { from: 0.4, to: 3, height: 1.2 };
/** Across the bank from foot to foot: shares of its width and of its height. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, -0.06],
  [0.2, 0.46],
  [0.4, 0.94],
  [0.5, 1],
  [0.6, 0.94],
  [0.8, 0.46],
  [1, -0.06]
];
const STEP_METERS = 1.5;
/** A bank runs down to the ground over this length at an end, and wears unevenly by this share of its height. */
const END_METERS = 1.5;
const WEAR = 0.09;
const WATER_GAP_METERS = 0.3;
/** It comes this near a road, and to a gate's post. */
const ROAD_GAP_METERS = 0.9;
/** A shorter one is left out. */
const LEAST_METERS = 2.5;
/** How far past the moat's end its bank runs on over the causeway, towards the road. */
const ON_METERS = 7;
const BANK_COLORS = { side: "#8f9365", crest: "#a5aa79" };

const GATE = { part: "jp.kido", width: 5.3, fence: "jp.plot-fence.boards" };
/** The gate's opening is this much wider than the road, and no wider or narrower than these shares of its model. */
const GATE_SPARE_METERS = 0.5;
const GATE_SHARES = [0.6, 1.25] as const;
/** The ends of the moat this near a road's edge are those it leaves between. */
const GATE_REACH_METERS = 8;
const FENCE_RUN_METERS = 6;
const LEAST_FENCE_METERS = 0.4;
const FENCE_TO_WATER_METERS = 14;

const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

interface Course {
  id: string;
  /** The moat's middle line, the town on its left; closed if its ends meet. */
  line: Point[];
  from: number;
  to: number;
  height: number;
  /** Where the moat itself ends, in the middle of its bank, and the way into the town from there. */
  ends: { point: Point; inward: Point }[];
}

/** A sampled line has each of its corners twice, and no direction between the two. */
const withoutRepeats = (line: readonly Point[]): Point[] => line.filter((p, i) => !i || length(p, line[i - 1]) > 0.01);

/** The moat's line with its ends carried straight on. */
function carriedOn(line: readonly Point[], meters: number): Point[] {
  const on = (a: Point, b: Point): Point => between(a, b, 1 + meters / (length(a, b) || 1));
  return [on(line[1], line[0]), ...line.slice(1, -1), on(line.at(-2)!, line.at(-1)!)];
}

/** The banks inside a town's sogamae, or a moated village's ring (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2,
 * §5.8). */
function courses(doc: VectorCityDocument): Course[] {
  const moat = doc.paths[TOWN_MOAT_ID];
  if (moat && doc.urban?.settings.plotFabric === "jp-moated-village") {
    const line = withoutRepeats(samplePath(moat).map(s => s.point)),
      half = Math.max(moat.width.leftMeters, moat.width.rightMeters),
      { from, to, height } = VILLAGE_BANK_METERS;
    // `polygonArea` is negative for a ring that runs anticlockwise, its inside on the left.
    if (polygonArea(line.slice(0, -1)) > 0) line.reverse();
    return [{ id: TOWN_MOAT_ID, line, from: half + from, to: half + to, height, ends: [] }];
  }
  const { from, to, height } = SOGAMAE_BANK_METERS,
    out: Course[] = [];
  for (const { id, line, halfWidth, dry } of sogamaeStretches(doc)) {
    const last = out.at(-1);
    // A dry moat is dug in short runs, one after the other.
    if (dry && last && length(last.line.at(-1)!, line[0]) < 0.01) last.line.push(...line.slice(1));
    else out.push({ id, line: [...line], from: halfWidth + from, to: halfWidth + to, height, ends: [] });
  }
  return out.map(c => {
    const line = withoutRepeats(c.line),
      crest = lineBeside(line, (c.from + c.to) / 2),
      ends = [0, line.length - 1].map(i => {
        const l = length(line[i], crest[i]);
        return {
          point: crest[i],
          inward: [(crest[i][0] - line[i][0]) / l, (crest[i][1] - line[i][1]) / l] as Point
        };
      });
    return { ...c, ends, line: carriedOn(line, ON_METERS) };
  });
}

/** A slow swell along a line, -1 to 1. */
const swell = (s: number, seed: number) => (Math.sin(s * 0.31 + seed) + Math.sin(s * 0.83 + seed * 2.7) * 0.6) / 1.6;

function banksAlong({ id, line, from, to, height }: Course, open: (p: Point) => boolean): EarthBank[] {
  const rails = PROFILE.map(([d]) => lineBeside(line, from + (to - from) * d)),
    middle = rails[PROFILE.length >> 1],
    runs: { points: Point[]; at: number }[][] = [[]];
  let at = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const l = length(middle[i], middle[i + 1]),
      n = Math.max(1, Math.ceil(l / STEP_METERS));
    // A corner's own section is the next side's first.
    for (let k = 0; k < n + (i + 2 === line.length ? 1 : 0); k++) {
      const points = rails.map(r => between(r[i], r[i + 1], k / n));
      if (points.every(open)) runs.at(-1)!.push({ points, at: at + (l * k) / n });
      else if (runs.at(-1)!.length) runs.push([]);
    }
    at += l;
  }
  const seed = [...id].reduce((n, c) => n + c.charCodeAt(0), 0),
    ring = length(line[0], line.at(-1)!) < 1e-6 && runs.length === 1;
  return runs.flatMap((run, n) => {
    const [start, end] = [run[0]?.at ?? 0, run.at(-1)?.at ?? 0];
    if (end - start < LEAST_METERS) return [];
    return [
      {
        id: `${id}~bank${n}`,
        sections: run.map(({ points, at: s }) => {
          const down = ring ? 1 : Math.min(1, (Math.min(s - start, end - s) + 0.05) / END_METERS),
            h = height * Math.sin((down * Math.PI) / 2) * (1 + WEAR * swell(s, seed));
          return { points, heights: PROFILE.map(([, share]) => share * (share > 0 ? h : height)) };
        })
      }
    ];
  });
}

interface Road {
  id: string;
  line: Point[];
  half: number;
}
interface Gate {
  id: string;
  model: JapaneseModel;
  posts: [Point, Point];
}

/** A gate square across a road this wide, its front to `out`. */
function gateAcross(id: string, center: Point, out: Point, half: number): Gate {
  const scale = Math.min(GATE_SHARES[1], Math.max(GATE_SHARES[0], (2 * half + GATE_SPARE_METERS) / GATE.width)),
    reach = (GATE.width * scale) / 2,
    post = (side: number): Point => [center[0] - out[1] * reach * side, center[1] + out[0] * reach * side];
  return {
    id,
    model: { part: GATE.part, center, angle: angleTo(out), scale: [scale, 1, 1], shade: 1 },
    posts: [post(-1), post(1)]
  };
}

/** The gates within a village's ring, where its lanes come in over their bridges. */
function ringGates(crest: readonly Point[], roads: readonly Road[]): Gate[] {
  return roads.flatMap(({ id, line, half }) =>
    line.slice(1).flatMap((b, i) =>
      crest.slice(1).flatMap((d, k): Gate[] => {
        const a = line[i],
          c = crest[k];
        if (!segmentsIntersect(a, b, c, d)) return [];
        // The town lies on the left of its ring.
        const l = length(c, d) || 1,
          out: Point = [(d[1] - c[1]) / l, (c[0] - d[0]) / l],
          [ex, ey] = [b[0] - a[0], b[1] - a[1]],
          t =
            ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / (ex * (d[1] - c[1]) - ey * (d[0] - c[0]));
        return [gateAcross(`moat-kido:${id}:${i}:${k}`, [a[0] + ex * t, a[1] + ey * t], out, half)];
      })
    )
  );
}

/** Two ends of the moat this near each other along a road leave one gate between them: a road may run on beside the moat
 * before it turns out through it. */
const ONE_GATE_METERS = 60;
/** A road that leaves the town goes this far out between these two places either side of its gate, and this far beyond. */
const LEAVES = { either: 15, out: 8, beyond: 3 };

/** The place on a line some metres on from the one nearest a point, or back from it. */
function placeAlong(line: readonly Point[], from: Point, meters: number): Point {
  let walked = 0,
    at = 0,
    best = Infinity;
  line.slice(1).forEach((b, i) => {
    const near = nearestOnPolyline(from, [line[i], b]);
    if (near.dist < best) [best, at] = [near.dist, walked + length(line[i], near.point)];
    walked += length(line[i], b);
  });
  let left = Math.max(0, Math.min(walked, at + meters));
  for (let i = 0; i + 1 < line.length; i++) {
    const l = length(line[i], line[i + 1]);
    if (left <= l && l > 0) return between(line[i], line[i + 1], left / l);
    left -= l;
  }
  return line.at(-1)!;
}

/** The gates where roads leave between two ends of the moat, square across the road at the outer of them. */
function gatesOf(ends: readonly { point: Point; inward: Point }[], roads: readonly Road[]): Gate[] {
  return roads.flatMap(({ id, line, half }) => {
    const beside = ends.flatMap(({ point, inward }) => {
        const near = nearestOnPolyline(point, line);
        if (near.dist >= half + GATE_REACH_METERS) return [];
        const [a, b] = [-LEAVES.either, LEAVES.either].map(m => placeAlong(line, near.point, m)),
          l = length(a, b) || 1,
          along: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
          inwards = along[0] * inward[0] + along[1] * inward[1];
        if (Math.abs(inwards) * l < LEAVES.out) return [];
        const out: Point = inwards > 0 ? [-along[0], -along[1]] : along,
          on = inwards > 0 ? a : b;
        // A street that ends at the town's outer one comes this near the moat, and goes no farther.
        if ((on[0] - near.point[0]) * out[0] + (on[1] - near.point[1]) * out[1] < LEAVES.beyond) return [];
        return [{ at: near.point, out }];
      }),
      gates: Gate[] = [];
    while (beside.length) {
      const first = beside.shift()!,
        second = beside.findIndex(o => length(o.at, first.at) < ONE_GATE_METERS),
        other = second < 0 ? first : beside.splice(second, 1)[0],
        further = (other.at[0] - first.at[0]) * first.out[0] + (other.at[1] - first.at[1]) * first.out[1] > 0,
        { at: center, out } = further ? other : first;
      gates.push(gateAcross(`sogamae-kido:${id}:${gates.length}`, center, out, half));
    }
    return gates;
  });
}

function fence(a: Point, b: Point): JapaneseModel[] {
  const l = length(a, b),
    n = Math.max(1, Math.round(l / FENCE_RUN_METERS));
  if (l < LEAST_FENCE_METERS) return [];
  return Array.from({ length: n }, (_, k) => {
    const [from, to] = [between(a, b, k / n), between(a, b, (k + 1) / n)];
    return {
      part: GATE.fence,
      center: between(from, to, 0.5),
      angle: Math.atan2(to[1] - from[1], to[0] - from[0]),
      scale: [l / n / FENCE_RUN_METERS, 1, 1],
      shade: 1,
      along: [from, to]
    };
  });
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
const boxOf = (ring: readonly Point[], grow = 0): Box => {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]);
  return {
    minX: Math.min(...xs) - grow,
    minY: Math.min(...ys) - grow,
    maxX: Math.max(...xs) + grow,
    maxY: Math.max(...ys) + grow
  };
};
/** The stretches of a line, each with the room it is given. */
const segments = (id: string, line: readonly Point[], gap: number) =>
  line.slice(1).map((b, i) => ({ ...boxOf([line[i], b], gap), id, a: line[i], b, gap }));

const square = ([x, y]: Point, half: number): Point[] => [
  [x - half, y - half],
  [x + half, y - half],
  [x + half, y + half],
  [x - half, y + half]
];

/** The earth banks along a Japanese town's or village's moat and the gates (kido) in them. */
export function earthBanks(doc: VectorCityDocument): EarthBanks {
  const lines = courses(doc);
  if (!lines.length) return { banks: [], gates: [], surfaces: [] };
  const roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({
        id: p.id,
        line: samplePath(p).map(s => s.point),
        half: Math.max(p.width.leftMeters, p.width.rightMeters)
      })),
    waters = [...vectorWaterSurfaces(doc)].map(([id, polygon]) => ({
      id,
      polygon,
      contains: regionContains(polygon),
      box: boxOf(polygon.outer)
    })),
    /** Whether a point lies in water, but for one moat's. */
    inWater = ([x, y]: Point, but?: string) =>
      waters.some(
        ({ id, contains, box }) =>
          id !== but && x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY && contains([x, y])
      ),
    edges = new RBush<Box & { a: Point; b: Point; gap: number; id: string }>();
  edges.load([
    ...roads.flatMap(({ id, line, half }) => segments(id, line, half + ROAD_GAP_METERS)),
    ...waters.flatMap(({ id, polygon: { outer, holes } }) =>
      [outer, ...holes].flatMap(ring => segments(id, [...ring, ring[0]], WATER_GAP_METERS))
    )
  ]);
  // The bank keeps its own distance from its own moat.
  const openFor = (moat: string) => (p: Point) =>
      edges
        .search({ minX: p[0], minY: p[1], maxX: p[0], maxY: p[1] })
        .every(({ a, b, gap, id }) => id === moat || nearestOnPolyline(p, [a, b]).dist > gap) && !inWater(p, moat),
    banks = lines.flatMap(course => banksAlong(course, openFor(course.id))),
    crest = PROFILE.length >> 1,
    tips = banks.flatMap(({ sections }) => [sections[0], sections.at(-1)!].map(({ points }) => points[crest])),
    gates = doc.paths[TOWN_MOAT_ID]
      ? lines.flatMap(({ line, from, to }) => ringGates(lineBeside(line, (from + to) / 2), roads))
      : gatesOf(
          lines.flatMap(course => course.ends),
          roads
        ),
    models = gates.flatMap(({ model, posts }) => [
      model,
      ...posts.flatMap(post => {
        const tip = tips
          .filter(t => length(t, post) < GATE_REACH_METERS + 2)
          // Of the bank on its own side of the road.
          .filter(t => posts.every(o => length(t, post) <= length(t, o) + 1e-9))
          .sort((a, b) => length(a, post) - length(b, post))[0];
        if (tip) return fence(post, tip);
        // No bank comes to this side of the road: the fence runs out to the water.
        const [a, b] = post === posts[0] ? [posts[1], posts[0]] : posts,
          l = length(a, b),
          out = (meters: number) => between(a, b, 1 + meters / l);
        for (let m = 1; m <= FENCE_TO_WATER_METERS; m++) if (inWater(out(m))) return fence(post, out(m - 0.5));
        return [];
      })
    ]),
    strip = ({ sections }: EarthBank, from: number, to: number) => ({
      outer: [...sections.map(s => s.points[from]), ...sections.map(s => s.points[to]).reverse()],
      holes: []
    }),
    surface = (id: string, pieceRole: string, color: string, heightMeters: number, rings: Point[][]) => ({
      id,
      kind: "feature" as const,
      featureKind: "burgage" as const,
      pieceRole,
      polygons: rings.map(outer => ({ outer, holes: [] })),
      color,
      heightMeters,
      elevationMeters: 0.02
    });
  return {
    banks,
    gates: models,
    surfaces: [
      ...banks.flatMap(bank => [
        surface(bank.id, BANK_ROLE, BANK_COLORS.side, lines[0].height, [strip(bank, 0, PROFILE.length - 1).outer]),
        surface(`${bank.id}:crest`, BANK_ROLE, BANK_COLORS.crest, lines[0].height, [strip(bank, 2, 4).outer])
      ]),
      ...gates.map(({ id, posts }) =>
        surface(
          id,
          GATE_ROLE,
          "#5c4b3a",
          3.5,
          posts.map(p => square(p, 0.3))
        )
      ),
      // The beam over the road, which the plan alone shows.
      ...gates.map(({ id, posts: [a, b] }) => ({
        ...surface(`${id}:beam`, GATE_ROLE, "#6b5138", 0, [
          [...lineBeside([a, b], 0.2), ...lineBeside([a, b], -0.2).reverse()]
        ]),
        hidden3d: true as const
      }))
    ]
  };
}

/** What the plan shows of a bank, and of a gate. */
export const BANK_ROLE = "moat-bank";
export const GATE_ROLE = "moat-gate";
